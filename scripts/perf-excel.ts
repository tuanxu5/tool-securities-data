// Đo hiệu năng xuất Excel với ~260 mã (nhân bản dữ liệu thật đang có)
import fs from 'node:fs/promises';
import { buildWorkbook } from '../server/excel.ts';
import { store, ALL_SEED_CODES } from '../server/store.ts';

await store.init();
const have = (await Promise.all((await store.listStockCodes()).map((c) => store.getStock(c)))).filter((r) => !!r);
const recs = ALL_SEED_CODES.map((code, i) => ({ ...structuredClone(have[i % have.length]), code }));
const t = Date.now();
const buf = await buildWorkbook(recs, { perTickerSheets: false, defaultCode: 'ACB' });
await fs.writeFile('/tmp/perf.xlsx', buf);
console.log(recs.length, 'mã ->', (buf.length / 1e6).toFixed(1), 'MB', `${Date.now() - t}ms`);
