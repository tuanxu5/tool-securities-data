/**
 * Client lấy dữ liệu tài chính tóm tắt (BCTQ) từ finance.vietstock.vn
 *
 * Luồng giống trình duyệt:
 *  1) GET  https://finance.vietstock.vn/{CODE}/tai-chinh.htm  -> cookie + __RequestVerificationToken (+ tên công ty)
 *  2) POST https://finance.vietstock.vn/data/financeinfo       -> JSON [periods[], {nhóm: chỉ tiêu[]}]
 *
 * LƯU Ý QUAN TRỌNG (đã kiểm chứng): mảng `periods` trả về theo thứ tự CŨ -> MỚI nhưng
 * `Value1..Value5` lại theo thứ tự MỚI -> CŨ. Ánh xạ đúng là: Value{period.ID} <-> period.
 * File Excel cũ ghép theo vị trí nên bị đảo ngược thứ tự quý trong từng trang 5 kỳ.
 */
import type { PeriodInfo, Quote, RawMetric, SeriesBlock, TermType } from '../shared/types.ts';
import { periodLabel } from '../shared/metrics.ts';
import { HttpError } from './errors.ts';

const BASE = 'https://finance.vietstock.vn';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
/** Vietstock luôn trả 5 kỳ mỗi trang bất kể PageSize */
const PAGE_SIZE = 5;
/** Huỷ request nếu Vietstock không phản hồi (tránh treo job hàng loạt) */
const TIMEOUT_MS = 20_000;

interface Session {
  cookies: string;
  token: string;
  createdAt: number;
}

interface VsPeriod {
  ID: number;
  YearPeriod: number;
  TermCode: string; // Q1..Q4 | N
  United?: string;
  AuditedStatus?: string;
  TotalRow?: number;
  BusinessType?: number;
}

interface VsItem {
  Name: string;
  NameEn?: string;
  Unit?: string;
  ReportComponentName?: string;
  [k: string]: unknown;
}

export interface FetchedPage {
  periods: PeriodInfo[];
  metrics: Record<string, RawMetric>;
  totalRows: number;
  businessType?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class VietstockClient {
  private session?: Session;
  private sessionPromise?: Promise<Session>;
  delayMs: number;
  private lastRequestAt = 0;

  constructor(delayMs = 350) {
    this.delayMs = delayMs;
  }

  private queue: Promise<void> = Promise.resolve();

  /** Hàng đợi tuần tự: mọi request tới Vietstock cách nhau tối thiểu `delayMs` (an toàn khi gọi đồng thời) */
  private throttle(): Promise<void> {
    const turn = this.queue.then(async () => {
      const wait = this.lastRequestAt + this.delayMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
    });
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  /** Tải trang tài chính của mã -> lấy cookie, token, tên công ty */
  async openPage(code: string): Promise<{ session: Session; companyName?: string }> {
    await this.throttle();
    const res = await fetch(`${BASE}/${encodeURIComponent(code)}/tai-chinh.htm`, {
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'vi-VN,vi;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) throw new HttpError(404, `Không tìm thấy mã ${code} trên Vietstock`);
    if (!res.ok) throw new HttpError(502, `Không mở được trang Vietstock (${res.status})`);
    const html = await res.text();
    const token = html.match(/__RequestVerificationToken"?\s+type="?hidden"?\s+value="?([^"\s>]+)/)?.[1];
    if (!token) throw new HttpError(502, 'Không tìm thấy token xác thực trên trang Vietstock');
    const cookies = res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    // "ACB: Ngân hàng TMCP Á Châu - ACB - Tài chính | VietstockFinance"
    // "FPT: CTCP FPT - FPT Corp - Tài chính | VietstockFinance"
    const body = decodeHtml(title)
      .replace(/^[^:]+:\s*/, '')
      .replace(/\s*-\s*Tài chính.*$/i, '')
      .trim();
    const cut = body.lastIndexOf(' - ');
    const companyName = (cut > 0 ? body.slice(0, cut) : body).trim() || undefined;
    const session = { cookies, token, createdAt: Date.now() };
    this.session = session;
    return { session, companyName };
  }

  private async getSession(code: string): Promise<Session> {
    // token Vietstock sống khá lâu; làm mới sau 20 phút cho chắc
    if (this.session && Date.now() - this.session.createdAt < 20 * 60_000) return this.session;
    if (!this.sessionPromise) {
      this.sessionPromise = this.openPage(code)
        .then((r) => r.session)
        .finally(() => (this.sessionPromise = undefined));
    }
    return this.sessionPromise;
  }

  async fetchPage(code: string, term: TermType, page: number, retry = true): Promise<FetchedPage> {
    const session = await this.getSession(code);
    await this.throttle();
    const body = new URLSearchParams({
      Code: code,
      Page: String(page),
      PageSize: String(PAGE_SIZE),
      ReportTermType: term === 'quarter' ? '2' : '1',
      ReportType: 'BCTQ',
      Unit: '1000000',
      __RequestVerificationToken: session.token,
    });
    const res = await fetch(`${BASE}/data/financeinfo`, {
      method: 'POST',
      body,
      headers: {
        'User-Agent': UA,
        Cookie: session.cookies,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: `${BASE}/${code}/tai-chinh.htm`,
        Origin: BASE,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      if (retry) {
        this.session = undefined; // token hết hạn -> lấy lại
        return this.fetchPage(code, term, page, false);
      }
      throw new HttpError(502, `Vietstock trả dữ liệu không hợp lệ (HTTP ${res.status})`);
    }
    return parseFinanceInfo(json, term);
  }

  /** Giá giao dịch hiện tại + P/E, P/B, vốn hoá (endpoint mà trang Vietstock dùng để hiển thị bảng giá) */
  async fetchQuote(code: string, retry = true): Promise<Quote> {
    const session = await this.getSession(code);
    await this.throttle();
    const res = await fetch(`${BASE}/company/tradinginfo`, {
      method: 'POST',
      body: new URLSearchParams({ code, s: '0', t: '', __RequestVerificationToken: session.token }),
      headers: {
        'User-Agent': UA,
        Cookie: session.cookies,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: `${BASE}/${code}/tai-chinh.htm`,
        Origin: BASE,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(text);
    } catch {
      if (retry) {
        this.session = undefined;
        return this.fetchQuote(code, false);
      }
      throw new HttpError(502, `Không lấy được giá ${code} (HTTP ${res.status})`);
    }
    if (!j || !j.StockCode) throw new HttpError(404, `Không có dữ liệu giá cho mã ${code}`);
    const n = (k: string) => (typeof j[k] === 'number' && Number.isFinite(j[k]) ? (j[k] as number) : null);
    const ms = /\/Date\((\d+)\)\//.exec(String(j.TradingDate ?? ''))?.[1];
    return {
      code,
      price: n('LastPrice'),
      change: n('Change'),
      pctChange: n('PerChange'),
      refPrice: n('PriorClosePrice'),
      ceiling: n('CeilingPrice'),
      floor: n('FloorPrice'),
      open: n('OpenPrice'),
      high: n('HighestPrice'),
      low: n('LowestPrice'),
      volume: n('TotalVol'),
      value: n('TotalVal'),
      marketCap: n('MarketCapital'),
      eps: n('EPS'),
      pe: n('PE'),
      pb: n('PB'),
      bvps: n('BVPS'),
      high52w: n('Max52W'),
      low52w: n('Min52W'),
      statusName: String(j.StatusName ?? ''),
      marketStatus: n('MarketStatus') ?? 0,
      tradingTime: ms ? new Date(Number(ms)).toISOString() : undefined,
      fetchedAt: new Date().toISOString(),
    };
  }

  /**
   * Lấy dữ liệu một mã.
   * - full=true: lấy toàn bộ lịch sử (duyệt hết các trang)
   * - full=false: chỉ trang 1 (5 kỳ gần nhất) – đủ để phát hiện quý mới & cập nhật số liệu soát xét/kiểm toán
   */
  async fetchSeries(code: string, term: TermType, full: boolean, maxPages = 40): Promise<SeriesBlock & { businessType?: number }> {
    const merged: SeriesBlock & { businessType?: number } = { periods: [], metrics: {} };
    const first = await this.fetchPage(code, term, 1);
    mergeInto(merged, first);
    merged.totalRows = first.totalRows;
    merged.businessType = first.businessType;
    if (full && first.periods.length > 0) {
      const pages = Math.min(maxPages, Math.ceil((first.totalRows || 0) / PAGE_SIZE));
      for (let p = 2; p <= pages; p++) {
        const pg = await this.fetchPage(code, term, p);
        if (pg.periods.length === 0) break;
        mergeInto(merged, pg);
      }
    }
    return merged;
  }
}

function decodeHtml(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

function periodKey(p: VsPeriod, term: TermType): string | undefined {
  if (term === 'year') return String(p.YearPeriod);
  const q = /^Q([1-4])$/.exec(p.TermCode ?? '');
  return q ? `${p.YearPeriod}-Q${q[1]}` : undefined;
}

export function parseFinanceInfo(json: unknown, term: TermType): FetchedPage {
  if (!Array.isArray(json) || json.length < 2) return { periods: [], metrics: {}, totalRows: 0 };
  const rawPeriods = (json[0] ?? []) as VsPeriod[];
  const groups = (json[1] ?? {}) as Record<string, VsItem[]>;
  const periods: (PeriodInfo & { id: number })[] = [];
  for (const p of rawPeriods) {
    const key = periodKey(p, term);
    if (!key) continue;
    periods.push({ id: p.ID, key, label: periodLabel(key), audited: p.AuditedStatus, united: p.United });
  }
  const metrics: Record<string, RawMetric> = {};
  let order = 0;
  for (const [group, items] of Object.entries(groups)) {
    for (const it of items ?? []) {
      const name = String(it.Name ?? '').replace(/\s+/g, ' ').trim();
      if (!name) continue;
      const values: Record<string, number | null> = {};
      for (const p of periods) {
        const v = it[`Value${p.id}`];
        values[p.key] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      }
      metrics[name] = {
        name,
        nameEn: String(it.NameEn ?? '').trim(),
        group: normalizeGroup(group),
        unit: String(it.Unit ?? '').trim(),
        order: order++,
        values,
      };
    }
  }
  return {
    periods: periods.map((p) => ({ key: p.key, label: p.label, audited: p.audited, united: p.united })).sort((a, b) => a.key.localeCompare(b.key)),
    metrics,
    totalRows: rawPeriods[0]?.TotalRow ?? 0,
    businessType: rawPeriods[0]?.BusinessType,
  };
}

function normalizeGroup(g: string) {
  if (/tình hình tài chính|cân đối/i.test(g)) return 'Cân đối kế toán';
  return g;
}

/** Gộp trang mới vào khối dữ liệu: kỳ mới -> thêm cột; kỳ cũ -> cập nhật giá trị (số liệu có thể được điều chỉnh) */
export function mergeInto(target: SeriesBlock, page: { periods: PeriodInfo[]; metrics: Record<string, RawMetric> }): string[] {
  const existing = new Set(target.periods.map((p) => p.key));
  const added: string[] = [];
  for (const p of page.periods) {
    if (!existing.has(p.key)) {
      target.periods.push(p);
      added.push(p.key);
    } else {
      const idx = target.periods.findIndex((x) => x.key === p.key);
      target.periods[idx] = { ...target.periods[idx], ...p };
    }
  }
  target.periods.sort((a, b) => a.key.localeCompare(b.key));
  for (const [name, m] of Object.entries(page.metrics)) {
    const cur = target.metrics[name];
    if (!cur) {
      target.metrics[name] = { ...m, values: { ...m.values } };
    } else {
      for (const [k, v] of Object.entries(m.values)) {
        if (v != null || !(k in cur.values)) cur.values[k] = v;
      }
      if (m.order < cur.order) cur.order = m.order;
    }
  }
  return added;
}
