/**
 * Cào toàn bộ logo doanh nghiệp từ Vietstock và lưu vào public/assets/logos/{CODE}.png
 *   npx tsx scripts/fetch-logos.ts           -> tải các mã chưa có logo
 *   npx tsx scripts/fetch-logos.ts --force   -> tải lại tất cả
 */
import fs from 'node:fs/promises';
import { ensureLogo, LOGOS_DIR } from '../server/logos.ts';
import { ALL_SEED_CODES, store } from '../server/store.ts';

await store.init();
const force = process.argv.includes('--force');
const extra = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase());
const stored = await store.listStockCodes();
const codes = extra.length ? extra : [...new Set([...ALL_SEED_CODES, ...stored])].sort();

console.log(`Đang tải logo cho ${codes.length} mã vào ${LOGOS_DIR} ...`);
const CONCURRENCY = 10;
let idx = 0;
let ok = 0;
const missing: string[] = [];

async function worker() {
  while (true) {
    const i = idx++;
    if (i >= codes.length) break;
    const code = codes[i];
    const p = await ensureLogo(code, force);
    if (p) ok++;
    else missing.push(code);
    if ((ok + missing.length) % 200 === 0 || ok + missing.length === codes.length) {
      console.log(`  [${ok + missing.length}/${codes.length}] có logo: ${ok} · thiếu: ${missing.length}`);
    }
    await new Promise((r) => setTimeout(r, 35));
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
const files = (await fs.readdir(LOGOS_DIR).catch(() => [])).filter((f) => f.endsWith('.png'));
let totalBytes = 0;
for (const f of files) {
  const st = await fs.stat(`${LOGOS_DIR}/${f}`);
  totalBytes += st.size;
}
console.log(
  `\nHoàn tất: ${ok}/${codes.length} mã có logo (${(totalBytes / 1024 / 1024).toFixed(2)} MB trong public/assets/logos/)`,
);
if (missing.length) console.log(`Không có logo (${missing.length}): ${missing.join(', ')}`);
