// Kiểm tra chất lượng dữ liệu cho toàn bộ mã đã đồng bộ
// npx tsx scripts/audit-data.ts
import { store } from '../server/store.ts';
import { buildView, continuousPeriods, METRICS, resolveMetricName, PRIMARY_METRICS } from '../shared/metrics.ts';
import type { StockRecord } from '../shared/types.ts';

await store.init();
const codes = await store.listStockCodes();
const issues: Record<string, string[]> = {};
const add = (code: string, msg: string) => (issues[code] ??= []).push(msg);
const byType: Record<string, number> = {};
const metricCoverage: Record<string, number> = {};
const unknownNames = new Map<string, Set<string>>();

for (const code of codes) {
  const rec = (await store.getStock(code)) as StockRecord;
  byType[rec.businessType ?? '?'] = (byType[rec.businessType ?? '?'] ?? 0) + 1;
  if (!rec.name) add(code, 'thiếu tên công ty');
  for (const term of ['quarter', 'year'] as const) {
    const b = rec[term];
    if (!b.periods.length) {
      add(code, `${term}: không có kỳ nào`);
      continue;
    }
    // trùng kỳ / không sắp xếp
    const keys = b.periods.map((p) => p.key);
    if (new Set(keys).size !== keys.length) add(code, `${term}: trùng kỳ`);
    if ([...keys].sort().join() !== keys.join()) add(code, `${term}: kỳ chưa sắp xếp`);
    if (term === 'quarter' && keys.some((k) => !/^\d{4}-Q[1-4]$/.test(k))) add(code, 'quarter: key sai định dạng');
    if (term === 'year' && keys.some((k) => !/^\d{4}$/.test(k))) add(code, 'year: key sai định dạng');
    // khoảng trống trong chuỗi quý
    if (term === 'quarter') {
      const cont = continuousPeriods(keys[0], keys.at(-1)!);
      const missing = cont.filter((k) => !keys.includes(k));
      if (missing.length) add(code, `quarter: thiếu ${missing.length} quý giữa chuỗi (${missing.slice(0, 4).join(',')}${missing.length > 4 ? '…' : ''})`);
    }
    // kỳ mới nhất
    if (term === 'quarter' && keys.at(-1)! < '2026-Q2') add(code, `quarter: kỳ mới nhất chỉ ${keys.at(-1)}`);
    // totalRows so với số kỳ thực có
    if (b.totalRows && Math.abs(b.totalRows - keys.length) > 0) add(code, `${term}: totalRows=${b.totalRows} nhưng có ${keys.length} kỳ`);
    // chỉ tiêu chuẩn hoá
    for (const m of METRICS) {
      const src = resolveMetricName(b, m.key);
      if (src && term === 'quarter') metricCoverage[m.key] = (metricCoverage[m.key] ?? 0) + 1;
      if (!src && PRIMARY_METRICS.includes(m.key)) add(code, `${term}: không map được ${m.key}`);
    }
    // giá trị toàn null cho kỳ mới nhất
    const last = keys.at(-1)!;
    const allNull = Object.values(b.metrics).every((m) => m.values[last] == null);
    if (allNull) add(code, `${term}: kỳ ${last} toàn giá trị trống`);
    for (const name of Object.keys(b.metrics)) {
      const matched = METRICS.some((m) => resolveMetricName({ periods: [], metrics: { [name]: b.metrics[name] } }, m.key) === name);
      if (!matched) {
        const set = unknownNames.get(name) ?? new Set();
        set.add(code);
        unknownNames.set(name, set);
      }
    }
  }
  // view hoạt động
  try {
    const v = buildView(rec, 'quarter');
    if (!v.series.eps) add(code, 'view: thiếu EPS');
  } catch (e) {
    add(code, `buildView lỗi: ${(e as Error).message}`);
  }
}

console.log(`Số mã đã có dữ liệu: ${codes.length}`);
console.log('Theo loại hình (BusinessType):', byType);
console.log('Độ phủ chỉ tiêu (theo quý):', metricCoverage);
console.log(`\nMã có vấn đề: ${Object.keys(issues).length}`);
const counts: Record<string, string[]> = {};
for (const [code, list] of Object.entries(issues)) for (const m of list) (counts[m.replace(/\d{4}-Q\d|\d+/g, '#')] ??= []).push(code);
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  [${v.length}] ${k}: ${v.slice(0, 15).join(', ')}${v.length > 15 ? '…' : ''}`);
}
console.log('\nTên chỉ tiêu gốc chưa được chuẩn hoá (có thể bỏ sót):');
for (const [name, set] of [...unknownNames.entries()].sort((a, b) => b[1].size - a[1].size)) {
  console.log(`  ${name} (${set.size} mã)`);
}
