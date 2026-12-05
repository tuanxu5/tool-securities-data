/**
 * Tự động cập nhật:
 *  - Theo lịch (mặc định 30 phút/lần từ 7h–22h): đồng bộ danh mục, có quý mới thì thêm cột, rồi ghi lại Excel.
 *  - Bất cứ khi nào số liệu 1 mã trong danh mục thay đổi (do người dùng mở trang, bấm cập nhật...) -> ghi lại
 *    file Excel trên đĩa sau vài giây, để file lúc nào mở ra cũng là mới nhất.
 */
import cron, { type ScheduledTask } from 'node-cron';
import type { Quote, SyncJob } from '../shared/types.ts';
import { store, writeFileAtomic } from './store.ts';
import { startBulkSync, client, events, getJob, getQuote, cachedQuote } from './sync.ts';
import { buildWorkbook } from './excel.ts';

/** quá nhiều mã thì bỏ sheet số liệu gốc từng mã cho file nhẹ (dữ liệu vẫn đủ trong Data_Quy/Data_Nam) */
export const MAX_TICKER_SHEETS = 60;

let task: ScheduledTask | undefined;
let nextRunHint: string | undefined;
let lastDiskExport: { at: string; path: string; count: number } | undefined;

/** Lấy giá hiện tại cho danh sách mã (bỏ qua mã lỗi) */
export async function getQuotes(codes: string[], opts: { network?: boolean } = {}): Promise<Record<string, Quote>> {
  const out: Record<string, Quote> = {};
  // network=false: chỉ dùng giá đã có trong cache (không gửi request), dùng cho xuất file tức thì
  const ttl = codes.length > 5 ? 10 * 60_000 : undefined;
  for (const c of codes) {
    if (!opts.network) {
      const q = cachedQuote(c);
      if (q) out[c] = q;
      continue;
    }
    try {
      out[c] = await getQuote(c, ttl);
    } catch {
      /* bỏ qua mã không có giá (quỹ, mã huỷ niêm yết...) */
    }
  }
  return out;
}

export async function exportExcelToDisk(codes?: string[], opts: { liveQuotes?: boolean } = {}): Promise<{ path: string; count: number }> {
  const settings = await store.getSettings();
  const list = codes ?? settings.watchlist;
  const recs = (await Promise.all(list.map((c) => store.getStock(c)))).filter((r) => !!r);
  if (!recs.length) throw new Error('Chưa có dữ liệu mã nào để xuất Excel');
  const quotes = await getQuotes(
    recs.map((r) => r.code),
    { network: opts.liveQuotes },
  );
  const buf = await buildWorkbook(recs, {
    perTickerSheets: settings.excelPerTickerSheets && recs.length <= MAX_TICKER_SHEETS,
    defaultCode: list[0],
    quotes,
  });
  await writeFileAtomic(settings.excelPath, buf);
  lastDiskExport = { at: new Date().toISOString(), path: settings.excelPath, count: recs.length };
  return { path: settings.excelPath, count: recs.length };
}

export function lastExportInfo() {
  return lastDiskExport;
}

/* ---- ghi lại Excel khi dữ liệu thay đổi (debounce) ---- */
let exportTimer: NodeJS.Timeout | undefined;
events.on('changed', async (code: string) => {
  const s = await store.getSettings();
  if (!s.watchlist.includes(code)) return;
  if (getJob()?.status === 'running') return; // job hàng loạt sẽ tự ghi Excel khi xong
  clearTimeout(exportTimer);
  exportTimer = setTimeout(() => {
    exportExcelToDisk()
      .then((r) => console.log(`[excel] ${code} thay đổi -> đã ghi lại ${r.path}`))
      .catch((e) => console.warn('[excel] lỗi ghi file:', (e as Error).message));
  }, 30_000);
});

export async function runWatchlistUpdate(source: 'auto' | 'manual'): Promise<SyncJob> {
  const settings = await store.getSettings();
  client.delayMs = settings.requestDelayMs;
  return startBulkSync(settings.watchlist, 'watchlist', async (job) => {
    const addedCount = job.added.reduce((s, a) => s + a.periods.length, 0);
    let message =
      addedCount > 0
        ? `Thêm ${addedCount} kỳ mới cho ${job.added.length} mã: ${job.added.map((a) => `${a.code} (${a.periods.join(', ')})`).join('; ')}`
        : `Đã kiểm tra ${job.done} mã – chưa có quý mới`;
    if (job.errors.length) message += ` · ${job.errors.length} lỗi`;
    // luôn xuất lại Excel: cập nhật giá hiện tại + số liệu điều chỉnh (soát xét/kiểm toán)
    // Chỉ lấy giá mạng trực tiếp khi danh mục nhỏ (<= 60 mã), còn 1.500 mã dùng giá cache sẵn để không tốn 5 phút sau mỗi job
    try {
      const r = await exportExcelToDisk(settings.watchlist, { liveQuotes: settings.watchlist.length <= 60 });
      message += ` · Excel: ${r.path}`;
    } catch (e) {
      message += ` · Lỗi xuất Excel: ${(e as Error).message}`;
    }
    // lịch tự động chạy dày -> chỉ ghi nhật ký khi có kỳ mới / lỗi / chạy tay
    if (source === 'manual' || addedCount > 0 || job.errors.length) {
      await store.appendLog({ at: new Date().toISOString(), source, message, added: job.added });
    }
    console.log(`[update] ${message}`);
  });
}

export async function applySchedule() {
  task?.stop();
  task = undefined;
  const s = await store.getSettings();
  if (!s.autoUpdate) {
    nextRunHint = undefined;
    return;
  }
  if (!cron.validate(s.cron)) {
    console.warn(`[scheduler] cron không hợp lệ: ${s.cron}`);
    return;
  }
  task = cron.schedule(s.cron, () => void runWatchlistUpdate('auto'), { timezone: 'Asia/Ho_Chi_Minh' });
  nextRunHint = s.cron;
  console.log(`[scheduler] Tự động cập nhật theo lịch "${s.cron}" (giờ Việt Nam)`);
}

export function scheduleInfo() {
  return { active: !!task, cron: nextRunHint, lastExport: lastDiskExport };
}
