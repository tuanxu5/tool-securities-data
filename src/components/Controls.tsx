import { memo, useState, useRef, useEffect } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { MetricKey, StockView, TermType } from '@shared/types.ts';
import { METRICS, METRIC_MAP, PRIMARY_METRICS } from '@shared/metrics.ts';
import { cx } from '../lib/format.ts';
import type { RangeOpt } from '../lib/series.ts';
import { MetricIcon } from './MetricIcon.tsx';

export function Segmented<const T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: NoInfer<T>) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition sm:px-3',
            o.value === value ? 'bg-white text-slate-900' : 'text-slate-500 hover:text-slate-700',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface Props {
  view?: StockView;
  selected: MetricKey[];
  onToggle: (k: MetricKey) => void;
  term: TermType;
  onTerm: (t: TermType) => void;
  range: RangeOpt;
  onRange: (r: RangeOpt) => void;
}

export const Controls = memo(function Controls({ view, selected, onToggle, term, onTerm, range, onRange }: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, []);

  const available = (k: MetricKey) => !view || !!view.series[k];
  const extra = METRICS.filter((m) => !PRIMARY_METRICS.includes(m.key));
  const extraSelected = selected.filter((k) => !PRIMARY_METRICS.includes(k));

  const chip = (k: MetricKey) => {
    const m = METRIC_MAP[k];
    const on = selected.includes(k);
    const label = k === 'revenue' && view?.series.revenue?.sourceName ? view.series.revenue.sourceName : m.short;
    return (
      <button
        key={k}
        onClick={() => onToggle(k)}
        disabled={!available(k)}
        className={cx(
          'group inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition disabled:opacity-40',
          on ? 'border-transparent text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
        )}
        style={on ? { background: m.color, borderColor: m.color } : undefined}
        aria-pressed={on}
      >
        <span
          className={cx(
            'flex size-4 items-center justify-center rounded-[5px] border transition',
            on ? 'border-white/60 bg-white/25' : 'border-slate-300 bg-white group-hover:border-slate-400',
          )}
        >
          {on && <Check className="size-3" strokeWidth={3} />}
        </span>
        <MetricIcon metric={k} className="size-4" />
        {label}
      </button>
    );
  };

  return (
    <div className="card relative z-30 flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 hidden text-xs font-semibold tracking-wide text-slate-400 uppercase md:inline">Chỉ tiêu</span>
        {PRIMARY_METRICS.map(chip)}
        {extraSelected.map(chip)}
        <div ref={moreRef} className="static sm:relative">
          <button className="btn-ghost py-1.5" onClick={() => setMoreOpen((o) => !o)}>
            <Plus className="size-4" /> Thêm chỉ tiêu <ChevronDown className="size-3.5" />
          </button>
          {moreOpen && (
            <div className="scrollbar-thin absolute inset-x-3 top-full z-50 mt-1.5 max-h-80 animate-fade-in overflow-y-auto rounded-xl border border-slate-300 bg-white p-1.5 sm:inset-x-auto sm:left-0 sm:w-72">
              {extra.map((m) => {
                const on = selected.includes(m.key);
                return (
                  <button
                    key={m.key}
                    disabled={!available(m.key)}
                    onClick={() => onToggle(m.key)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-40"
                  >
                    <span
                      className={cx(
                        'flex size-4 items-center justify-center rounded-[5px] border',
                        on ? 'border-transparent text-white' : 'border-slate-300',
                      )}
                      style={on ? { background: m.color } : undefined}
                    >
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                    <MetricIcon metric={m.key} className="size-4" style={{ color: m.color }} />
                    <span className="flex-1 text-slate-700">{m.label}</span>
                    <span className="text-[11px] text-slate-400">{m.unit}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={term}
          onChange={onTerm}
          options={[
            { value: 'quarter', label: 'Theo quý' },
            { value: 'year', label: 'Theo năm' },
          ]}
        />
        <Segmented
          value={range}
          onChange={onRange}
          options={[
            { value: 8, label: '8' },
            { value: 12, label: '12' },
            { value: 20, label: '20' },
            { value: 40, label: '40' },
            { value: 0, label: 'Tất cả' },
          ]}
        />
      </div>
    </div>
  );
});
