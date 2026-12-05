/**
 * Cập nhật dữ liệu không cần mở giao diện (có thể đặt trong crontab / Task Scheduler):
 *   npm run update                 -> đồng bộ toàn bộ mã 3 sàn + ghi file Excel
 *   npm run update -- ACB FPT HPG  -> đồng bộ các mã chỉ định + ghi file Excel cho các mã đó
 *   npm run update -- --full ACB   -> tải lại toàn bộ lịch sử
 */
import { periodLabel } from '../shared/metrics.ts';
import { ALL_SEED_CODES, store } from '../server/store.ts';
import { client, syncStock } from '../server/sync.ts';
import { exportExcelToDisk } from '../server/scheduler.ts';

await store.init();
const args = process.argv.slice(2);
const full = args.includes('--full');
const settings = await store.getSettings();
client.delayMs = settings.requestDelayMs;
const codes = args.filter((a) => !a.startsWith('--')).map((c) => c.toUpperCase());
const list = codes.length ? codes : ALL_SEED_CODES;

const added: { code: string; periods: string[] }[] = [];
let i = 0;
for (const code of list) {
  i++;
  try {
    const r = await syncStock(code, { full });
    const q = r.addedQuarters.map(periodLabel);
    if (q.length) added.push({ code, periods: q });
    console.log(`[${i}/${list.length}] ${code.padEnd(5)} ✓ ${r.record.quarter.periods.length} quý${q.length ? `  + MỚI: ${q.join(', ')}` : ''}`);
  } catch (e) {
    console.log(`[${i}/${list.length}] ${code.padEnd(5)} ✗ ${(e as Error).message}`);
  }
}
const out = await exportExcelToDisk(codes.length ? codes : undefined);
const msg = added.length
  ? `Thêm kỳ mới: ${added.map((a) => `${a.code} (${a.periods.join(', ')})`).join('; ')}`
  : `Đã kiểm tra ${list.length} mã – chưa có quý mới`;
await store.appendLog({ at: new Date().toISOString(), source: 'manual', message: `${msg} · Excel: ${out.path}`, added });
console.log(`\n${msg}\nĐã ghi Excel: ${out.path}`);
