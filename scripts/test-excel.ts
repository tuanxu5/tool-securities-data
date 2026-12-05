import fs from 'node:fs/promises';
import { buildWorkbook } from '../server/excel.ts';
import { store } from '../server/store.ts';

await store.init();
const codes = (process.argv[2] ?? (await store.listStockCodes()).join(',')).split(',');
const recs = (await Promise.all(codes.map((c) => store.getStock(c)))).filter((r) => !!r);
const t = Date.now();
const buf = await buildWorkbook(recs, { perTickerSheets: true, defaultCode: codes[0] });
const out = process.argv[3] ?? 'data/exports/test.xlsx';
await fs.writeFile(out, buf);
console.log('wrote', out, buf.length, 'bytes', `${Date.now() - t}ms`);
