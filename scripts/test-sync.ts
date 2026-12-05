import { syncStock } from '../server/sync.ts';
import { buildView } from '../shared/metrics.ts';
import { store } from '../server/store.ts';

await store.init();
const code = process.argv[2] ?? 'ACB';
const t = Date.now();
const r = await syncStock(code, { full: true });
console.log(code, r.record.name, 'BT', r.record.businessType, 'quarters', r.record.quarter.periods.length, 'years', r.record.year.periods.length, `${Date.now() - t}ms`);
const v = buildView(r.record, 'quarter');
for (const [k, s] of Object.entries(v.series)) {
  console.log(k.padEnd(16), (s!.sourceName).padEnd(28), s!.points.slice(-6).map((p) => `${p.label}=${p.value}`).join(' '));
}
const y = buildView(r.record, 'year');
console.log('YEAR eps', y.series.eps?.points.slice(-5).map((p) => `${p.label}=${p.value}`).join(' '));
