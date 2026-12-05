import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Table2 } from 'lucide-react';
import type { MetricKey, StockView } from '@shared/types.ts';
import { METRIC_MAP } from '@shared/metrics.ts';
import { cx, fmtValue, toDisplay } from '../lib/format.ts';
import type { RangeOpt } from '../lib/series.ts';
import { Segmented } from './Controls.tsx';

const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

/** Bảng số liệu: mỗi CỘT là 1 kỳ (cũ → mới), kỳ mới được thêm cột bên phải */
export const DataTable = memo(function DataTable({
  view,
  selected,
  range,
}: {
  view: StockView;
  selected: MetricKey[];
  range: RangeOpt;
}) {
  const [mode, setMode] = useState<'selected' | 'raw'>('selected');
  const scrollRef = useRef<HTMLDivElement>(null);

  // cắt cửa sổ theo số kỳ, bỏ các kỳ trống ở đầu
  const firstWithData = view.periods.findIndex((_, i) => view.raw.some((r) => r.values[i] != null));
  const start = Math.max(firstWithData < 0 ? 0 : firstWithData, range > 0 ? view.periods.length - range : 0);
  const periods = view.periods.slice(start);
  const newSet = new Set(view.newPeriods);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [view, range, mode]);

  const rows = useMemo(
    () =>
      mode === 'selected'
        ? selected
            .filter((k) => view.series[k])
            .map((k) => {
              const def = METRIC_MAP[k];
              const s = view.series[k]!;
              return {
                key: k,
                name: def.label,
                sub: s.sourceName !== def.label ? s.sourceName : undefined,
                unit: def.unit,
                color: def.color,
                group: '',
                cells: s.points.slice(start).map((p) => fmtValue(def, toDisplay(def, p.value))),
              };
            })
        : view.raw.map((r, i) => ({
            key: `${r.group}-${r.name}-${i}`,
            name: r.name,
            sub: undefined,
            unit: r.unit || 'tr.đ',
            color: undefined,
            group: r.group,
            cells: r.values.slice(start).map((v) => (v == null ? '–' : nf.format(v))),
          })),
    [mode, selected, view, start],
  );

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <Table2 className="size-4 shrink-0 text-slate-400" />
          <h3 className="font-semibold whitespace-nowrap text-slate-800">Bảng số liệu</h3>
          <span className="hidden text-xs text-slate-400 md:inline">
            · mỗi cột là 1 {view.term === 'quarter' ? 'quý' : 'năm'}, kỳ mới nhất ở bên phải
          </span>
        </div>
        <Segmented<'selected' | 'raw'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'selected', label: 'Chỉ tiêu đã chọn' },
            { value: 'raw', label: 'Toàn bộ BCTC tóm tắt' },
          ]}
        />
      </div>
      <div ref={scrollRef} className="scrollbar-thin max-h-[560px] overflow-auto">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 w-44 max-w-44 min-w-44 border-r border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold text-slate-500 sm:w-64 sm:max-w-64 sm:min-w-64 sm:px-4">
                Chỉ tiêu
              </th>
              <th className="hidden border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-left text-xs font-semibold text-slate-500 sm:table-cell">
                Đơn vị
              </th>
              {periods.map((p, i) => {
                const isLast = i === periods.length - 1;
                return (
                  <th
                    key={p.key}
                    className={cx(
                      'min-w-20 border-b border-slate-200 px-2.5 py-2.5 text-right text-xs font-semibold whitespace-nowrap sm:min-w-24 sm:px-3',
                      isLast ? 'bg-brand-600 text-white' : 'bg-slate-50 text-slate-600',
                    )}
                  >
                    {newSet.has(p.key) && (
                      <span className="mr-1 rounded bg-amber-400 px-1 text-[9px] font-bold text-amber-950">MỚI</span>
                    )}
                    {p.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => {
              const header = mode === 'raw' && (idx === 0 || r.group !== rows[idx - 1].group);
              return (
                <FragmentRows key={r.key} header={header ? r.group : undefined} colSpan={periods.length + 2}>
                  <tr className="group">
                    <td className="sticky left-0 z-10 w-44 max-w-44 min-w-44 border-r border-b border-slate-100 bg-white px-3 py-2 group-hover:bg-slate-50 sm:w-64 sm:max-w-64 sm:min-w-64 sm:px-4">
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        {r.color && <span className="size-2 shrink-0 rounded-full sm:size-2.5" style={{ background: r.color }} />}
                        <span className="truncate text-xs font-medium text-slate-700 sm:text-sm">{r.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="sm:hidden">{r.unit}</span>
                        {r.sub && <span className="truncate">{r.sub}</span>}
                      </div>
                    </td>
                    <td className="hidden border-b border-slate-100 px-2 py-2 text-xs text-slate-400 group-hover:bg-slate-50 sm:table-cell">
                      {r.unit}
                    </td>
                    {r.cells.map((c, i) => (
                      <td
                        key={i}
                        className={cx(
                          'border-b border-slate-100 px-2.5 py-2 text-right text-xs whitespace-nowrap tabular group-hover:bg-slate-50 sm:px-3 sm:text-sm',
                          i === r.cells.length - 1 ? 'bg-brand-50/60 font-semibold text-slate-900' : 'text-slate-600',
                          c.startsWith('-') && 'text-rose-600',
                        )}
                      >
                        {c}
                      </td>
                    ))}
                  </tr>
                </FragmentRows>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});

function FragmentRows({ header, colSpan, children }: { header?: string; colSpan: number; children: React.ReactNode }) {
  return (
    <>
      {header && (
        <tr>
          <td colSpan={colSpan} className="border-b border-slate-100 bg-slate-50/80 px-4 py-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase">
            <span className="sticky left-4">{header}</span>
          </td>
        </tr>
      )}
      {children}
    </>
  );
}
