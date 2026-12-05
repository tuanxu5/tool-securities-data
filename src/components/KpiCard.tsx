import { memo } from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import type { MetricDef, TermType } from '@shared/types.ts';
import { fmtValue } from '../lib/format.ts';
import type { ChartPoint } from '../lib/series.ts';
import { GrowthChip } from './MetricChart.tsx';
import { MetricIcon } from './MetricIcon.tsx';

export const KpiCard = memo(function KpiCard({
  def,
  points,
  term,
  label,
}: {
  def: MetricDef;
  points: ChartPoint[];
  term: TermType;
  label?: string;
}) {
  const valid = points.filter((p) => p.value != null);
  const latest = valid.at(-1);
  const spark = points.slice(-12);
  const gid = `k-${def.key}`;
  return (
    <button
      onClick={() => document.getElementById(`chart-${def.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
      className="card group relative overflow-hidden p-4 text-left transition hover:border-slate-300"
    >
      <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: def.color }} />
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
          <MetricIcon metric={def.key} className="size-4" style={{ color: def.color }} />
          {label ?? def.label}
        </span>
        <span className="text-[11px] font-medium text-slate-400">{latest?.label ?? '–'}</span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xl font-bold tracking-tight text-slate-900 tabular sm:text-2xl">{fmtValue(def, latest?.value)}</div>
          <div className="text-[11px] text-slate-400">{def.unit}</div>
        </div>
        <div className="h-10 w-20 shrink-0 xl:h-11 xl:w-28">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={def.color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={def.color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="value"
                stroke={def.color}
                strokeWidth={2}
                fill={`url(#${gid})`}
                connectNulls
                isAnimationActive={false}
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {term === 'quarter' && <GrowthChip v={latest?.qoq ?? null} label="QoQ" size="xs" />}
        <GrowthChip v={latest?.yoy ?? null} label="YoY" size="xs" />
      </div>
    </button>
  );
});
