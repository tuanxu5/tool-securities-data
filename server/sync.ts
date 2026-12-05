/** Đồng bộ dữ liệu từ Vietstock vào kho lưu trữ + quản lý job chạy nền */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Quote, StockRecord, SyncJob } from '../shared/types.ts';
import { isTradingHours, periodLabel } from '../shared/metrics.ts';
import { mergeInto, VietstockClient } from './vietstock.ts';
import { SEED_MAP, store } from './store.ts';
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
export function syncStock(code: string, opts: { full?: boolean } = {}): Promise<SyncResult> {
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

async function doSync(code: string, opts: { full?: boolean }): Promise<SyncResult> {
  const existing = await store.getStock(code);
  const stale =
    !existing?.lastFullSyncAt || Date.now() - Date.parse(existing.lastFullSyncAt) > FULL_RESYNC_DAYS * 86400_000;
  const full = opts.full || stale;

  const rec: StockRecord = existing
    ? structuredClone(existing)
    : { code, quarter: { periods: [], metrics: {} }, year: { periods: [], metrics: {} } };

  if (full || !rec.name) {
    const { companyName } = await client.openPage(code);
    if (companyName) rec.name = companyName;
    else if (!rec.name) rec.name = SEED_MAP.get(code)?.name;
  }

  const q = await client.fetchSeries(code, 'quarter', full);
  const y = await client.fetchSeries(code, 'year', full);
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
  if (full) rec.lastFullSyncAt = now;
  // Lần đầu tải lịch sử thì không coi là "quý mới"
  if (existing && existing.quarter.periods.length > 0) {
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
  const fingerprint = (r?: StockRecord) => (r ? JSON.stringify([r.quarter.periods, r.quarter.metrics, r.year.periods, r.year.metrics]) : '');
  const changed = fingerprint(existing) !== fingerprint(rec);
  if (changed) events.emit('changed', code);
  return { record: rec, addedQuarters: existing ? addedQuarters : [], addedYears, full, changed };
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

export function getQuote(code: string, ttlMs = quoteTtlMs()): Promise<Quote> {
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
    .fetchQuote(code)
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
const jobs = new Map<string, SyncJob>();
let activeJob: SyncJob | undefined;
const cancelFlags = new Set<string>();

export function getJob(id?: string): SyncJob | undefined {
  if (!id) return activeJob ?? [...jobs.values()].at(-1);
  return jobs.get(id);
}

export function cancelJob(id: string) {
  cancelFlags.add(id);
}

export function startBulkSync(
  codes: string[],
  kind: SyncJob['kind'],
  onDone?: (job: SyncJob) => Promise<void> | void,
): SyncJob {
  if (activeJob?.status === 'running') return activeJob;
  const job: SyncJob = {
    id: randomUUID(),
    kind,
    status: 'running',
    total: codes.length,
    done: 0,
    startedAt: new Date().toISOString(),
    added: [],
    errors: [],
  };
  jobs.set(job.id, job);
  activeJob = job;
  void (async () => {
    for (const code of codes) {
      if (cancelFlags.has(job.id)) {
        job.status = 'cancelled';
        break;
      }
      job.current = code;
      try {
        const r = await syncStock(code);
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
  })();
  return job;
}
