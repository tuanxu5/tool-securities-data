/** Đồng bộ dữ liệu từ Vietstock vào kho lưu trữ + quản lý job chạy nền */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Quote, StockRecord, SyncJob } from '../shared/types.ts';
import { isTradingHours, periodLabel } from '../shared/metrics.ts';
import { mergeInto, VietstockClient, type RequestPriority } from './vietstock.ts';
import { SEED_MAP, store, VN30_SET } from './store.ts';
import { ensureLogo } from './logos.ts';
import { HttpError, normalizeCode } from './errors.ts';

export const client = new VietstockClient();
/** phát sự kiện 'changed' (code) khi số liệu 1 mã thay đổi -> scheduler ghi lại file Excel */
export const events = new EventEmitter();

const FULL_RESYNC_DAYS = 90;
/** Mỗi lần vào trang: nếu lần đồng bộ gần nhất cũ hơn ngưỡng này thì lấy mới từ Vietstock */
export const FRESH_TTL_MS = 60_000;

export interface SyncResult {
  record: StockRecord;
  addedQuarters: string[];
  addedYears: string[];
  full: boolean;
  changed: boolean;
}

const inflight = new Map<string, Promise<SyncResult>>();

/**
 * Đồng bộ 1 mã.
 * - Lần đầu (hoặc định kỳ 90 ngày): lấy toàn bộ lịch sử.
 * - Các lần sau: chỉ lấy 5 kỳ gần nhất -> kỳ mới được THÊM CỘT, kỳ cũ được cập nhật lại giá trị.
 */
export function syncStock(code: string, opts: { full?: boolean; priority?: RequestPriority } = {}): Promise<SyncResult> {
  try {
    code = normalizeCode(code);
  } catch (e) {
    return Promise.reject(e);
  }
  const running = inflight.get(code);
  if (running) return running;
  const p = doSync(code, opts).finally(() => inflight.delete(code));
  inflight.set(code, p);
  return p;
}

async function doSync(code: string, opts: { full?: boolean; priority?: RequestPriority }): Promise<SyncResult> {
  const priority: RequestPriority = opts.priority ?? 'high';
  const existing = await store.getStock(code);
  const stale =
    !existing?.lastFullSyncAt || Date.now() - Date.parse(existing.lastFullSyncAt) > FULL_RESYNC_DAYS * 86400_000;
  // Khi người dùng mở trực tiếp 1 mã chưa từng có dữ liệu: chỉ lấy nhanh 25 quý + 20 năm đầu tiên (~1s) để hiện biểu đồ ngay,
  // sau đó tự động tải nốt các quý cổ (2006–2019) ở chế độ nền ('low').
  const quickInit = !existing && !opts.full && priority === 'high';
  const full = opts.full || stale;
  const qMaxPages = quickInit ? 5 : 40;
  const yMaxPages = quickInit ? 4 : 40;

  const rec: StockRecord = existing
    ? structuredClone(existing)
    : { code, quarter: { periods: [], metrics: {} }, year: { periods: [], metrics: {} } };

  // Tận dụng tên công ty có sẵn trong danh mục 1.521 mã để khỏi tải 1.25 MB HTML tai-chinh.htm mỗi mã
  if (!rec.name) rec.name = SEED_MAP.get(code)?.name;
  if (!rec.name) {
    const { companyName } = await client.openPage(code, priority);
    if (companyName) rec.name = companyName;
  }

  const [q, y] =
    priority === 'high'
      ? await Promise.all([
          client.fetchSeries(code, 'quarter', full, qMaxPages, priority),
          client.fetchSeries(code, 'year', full, yMaxPages, priority),
        ])
      : [
          await client.fetchSeries(code, 'quarter', full, qMaxPages, priority),
          await client.fetchSeries(code, 'year', full, yMaxPages, priority),
        ];
  if (q.periods.length === 0 && y.periods.length === 0 && !existing) {
    throw new HttpError(404, `Không có dữ liệu tài chính cho mã ${code} trên Vietstock`);
  }
  const addedQuarters = mergeInto(rec.quarter, q);
  const addedYears = mergeInto(rec.year, y);
  rec.quarter.totalRows = q.totalRows ?? rec.quarter.totalRows;
  rec.year.totalRows = y.totalRows ?? rec.year.totalRows;
  if (q.businessType) rec.businessType = q.businessType;

  const now = new Date().toISOString();
  rec.lastSyncAt = now;
  const completedFull = full && (!quickInit || (q.totalRows ?? 0) <= 25);
  if (completedFull) rec.lastFullSyncAt = now;
  // Chỉ gắn nhãn "quý mới" khi mã đã từng hoàn tất đồng bộ lịch sử trước đó
  if (existing?.lastFullSyncAt && existing.quarter.periods.length > 0) {
    if (addedQuarters.length) {
      rec.newPeriods = addedQuarters;
      rec.newPeriodsAt = now;
    }
  } else {
    rec.newPeriods = [];
    rec.newPeriodsAt = undefined;
  }
  await store.saveStock(rec);
  void ensureLogo(code);
  if (quickInit && !completedFull) {
    setTimeout(() => void syncStock(code, { full: true, priority: 'low' }).catch(() => undefined), 200);
  }
  const fingerprint = (r?: StockRecord) => (r ? JSON.stringify([r.quarter.periods, r.quarter.metrics, r.year.periods, r.year.metrics]) : '');
  const changed = fingerprint(existing) !== fingerprint(rec);
  if (changed) events.emit('changed', code);
  return { record: rec, addedQuarters: existing?.lastFullSyncAt ? addedQuarters : [], addedYears, full: completedFull, changed };
}

/** Đảm bảo dữ liệu mới nhất: nếu đã đồng bộ trong vòng `ttlMs` thì dùng luôn, ngược lại lấy mới từ Vietstock */
export async function ensureFresh(code: string, ttlMs = FRESH_TTL_MS): Promise<SyncResult> {
  code = normalizeCode(code);
  const rec = await store.getStock(code);
  if (rec?.lastSyncAt && Date.now() - Date.parse(rec.lastSyncAt) < ttlMs) {
    return { record: rec, addedQuarters: [], addedYears: [], full: false, changed: false };
  }
  return syncStock(code);
}

/** ---------------- Giá realtime (cache ngắn) ---------------- */
const quoteCache = new Map<string, Quote>();
const quoteInflight = new Map<string, Promise<Quote>>();

export function quoteTtlMs() {
  return isTradingHours() ? 15_000 : 10 * 60_000;
}

export function getQuote(code: string, ttlMs = quoteTtlMs(), priority: RequestPriority = 'high'): Promise<Quote> {
  try {
    code = normalizeCode(code);
  } catch (e) {
    return Promise.reject(e);
  }
  const cached = quoteCache.get(code);
  if (cached && Date.now() - Date.parse(cached.fetchedAt) < ttlMs) return Promise.resolve(cached);
  const running = quoteInflight.get(code);
  if (running) return running;
  const p = client
    .fetchQuote(code, true, priority)
    .then((q) => {
      quoteCache.set(code, q);
      return q;
    })
    .finally(() => quoteInflight.delete(code));
  quoteInflight.set(code, p);
  return p;
}

export function cachedQuote(code: string): Quote | undefined {
  return quoteCache.get(code.toUpperCase());
}

/** ---------------- Job chạy nền cho nhiều mã ---------------- */
const MAX_FINISHED_JOBS = 20;
const jobs = new Map<string, SyncJob>();
let activeJob: SyncJob | undefined;
const cancelFlags = new Set<string>();

export function getJob(id?: string): SyncJob | undefined {
  if (!id) return activeJob ?? [...jobs.values()].at(-1);
  return jobs.get(id);
}

export function cancelJob(id: string) {
  if (jobs.has(id)) cancelFlags.add(id);
}

export function startBulkSync(
  codes: string[],
  onDone?: (job: SyncJob) => Promise<void> | void,
): SyncJob {
  if (activeJob?.status === 'running') return activeJob;
  // Ưu tiên đồng bộ các mã đã có sẵn dữ liệu và theo thứ tự VN30 -> HOSE -> HNX -> UPCoM
  const summaries = store.getSummaries();
  const ordered = [...new Set(codes)].sort((a, b) => {
    const rank = (c: string) => {
      if (VN30_SET.has(c)) return 0;
      const g = SEED_MAP.get(c)?.groups ?? [];
      if (g.includes('HOSE')) return 1;
      if (g.includes('HNX')) return 2;
      return 3;
    };
    const sa = summaries.has(a) ? 0 : 1;
    const sb = summaries.has(b) ? 0 : 1;
    return sa - sb || rank(a) - rank(b) || a.localeCompare(b);
  });

  const job: SyncJob = {
    id: randomUUID(),
    status: 'running',
    total: ordered.length,
    done: 0,
    startedAt: new Date().toISOString(),
    added: [],
    errors: [],
  };
  jobs.set(job.id, job);
  if (jobs.size > MAX_FINISHED_JOBS) {
    const oldest = jobs.keys().next().value;
    if (oldest && oldest !== job.id) jobs.delete(oldest);
  }
  activeJob = job;
  void (async () => {
    try {
      for (const code of ordered) {
        if (cancelFlags.has(job.id)) {
          job.status = 'cancelled';
          break;
        }
        job.current = code;
        try {
          const r = await syncStock(code, { priority: 'low' });
          if (r.addedQuarters.length) job.added.push({ code, periods: r.addedQuarters.map(periodLabel) });
        } catch (e) {
          job.errors.push({ code, message: (e as Error).message });
        }
        job.done++;
      }
      if (job.status === 'running') job.status = 'done';
      job.current = undefined;
      job.finishedAt = new Date().toISOString();
      try {
        await onDone?.(job);
      } catch (e) {
        job.errors.push({ code: '*', message: `Hậu xử lý lỗi: ${(e as Error).message}` });
      }
    } finally {
      cancelFlags.delete(job.id);
    }
  })();
  return job;
}
