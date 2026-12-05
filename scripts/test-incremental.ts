// Kiểm thử logic "thêm cột": xoá quý mới nhất khỏi dữ liệu rồi đồng bộ lại -> phải được thêm lại & gắn nhãn mới
// Chạy: DATA_DIR=/tmp/bctc-test npx tsx scripts/test-incremental.ts HPG
import { store } from '../server/store.ts';
import { syncStock } from '../server/sync.ts';

await store.init();
const code = process.argv[2] ?? 'HPG';
const rec = (await store.getStock(code)) ?? (await syncStock(code, { full: true })).record;
const last = rec.quarter.periods.at(-1)!.key;
const before = rec.quarter.periods.length;
rec.quarter.periods.pop();
for (const m of Object.values(rec.quarter.metrics)) delete m.values[last];
rec.lastFullSyncAt = new Date().toISOString(); // buộc incremental
await store.saveStock(rec);
console.log(`Đã xoá ${last}: còn ${rec.quarter.periods.length} quý`);

const r = await syncStock(code);
const lastCols = r.record.quarter.periods.slice(-3).map((p) => p.key);
console.log('full?', r.full, '| addedQuarters', r.addedQuarters, '| newPeriods', r.record.newPeriods, '| quarters', r.record.quarter.periods.length, '/', before, '| 3 cột cuối', lastCols);
if (!r.addedQuarters.includes(last) || r.record.quarter.periods.length !== before) process.exit(1);
console.log('PASS');
