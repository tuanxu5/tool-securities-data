import { memo, useId, useState } from 'react';
import {
  Area,
  Bar,
  Brush,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, BarChart3, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import type { MetricDef, TermType } from '@shared/types.ts';
import { cx, fmtAxis, fmtPct, fmtValue } from '../lib/format.ts';
import { summary, type ChartPoint } from '../lib/series.ts';
import { MetricIcon } from './MetricIcon.tsx';

interface Props {
  def: MetricDef;
  sourceName?: string;
  points: ChartPoint[];
  term: TermType;
}

export function GrowthChip({ v, label, size = 'sm' }: { v: number | null; label?: string; size?: 'sm' | 'xs' }) {
  const up = v != null && v > 0;
  const down = v != null && v < 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-0.5 rounded-full font-semibold tabular',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-px text-[11px]',
        up && 'bg-emerald-50 text-emerald-600',
        down && 'bg-rose-50 text-rose-600',
        !up && !down && 'bg-slate-100 text-slate-500',
      )}
    >
      {(up || down) && <Icon className="size-3.5" />}
      {fmtPct(v)}
      {label && <span className="ml-0.5 font-medium opacity-70">{label}</span>}
    </span>
  );
}

function ChartTooltip({ active, payload, def, term }: TooltipContentProps<number, string> & { def: MetricDef; term: TermType }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as ChartPoint;
  return (
    <div className="min-w-44 rounded-lg border border-slate-300 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-slate-500">{p.label}</span>
        {p.isNew && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-700">MỚI</span>}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-lg font-bold text-slate-900 tabular">{fmtValue(def, p.value)}</span>
        <span className="text-xs text-slate-400">{def.unit}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {term === 'quarter' && <GrowthChip v={p.qoq} label="QoQ" size="xs" />}
        <GrowthChip v={p.yoy} label="YoY" size="xs" />
      </div>
    </div>
  );
}

export const MetricChart = memo(function MetricChart({ def, sourceName, points, term }: Props) {
  const gid = useId().replace(/:/g, '');
  const [showYoY, setShowYoY] = useState(false);
  const [tall, setTall] = useState(false);
  const { latest, max, min } = summary(points);
  const hasNeg = points.some((p) => (p.value ?? 0) < 0);
  const yoyAvailable = points.some((p) => p.yoy != null);

  if (!points.length) {
    return (
      <div className="card flex h-72 flex-col items-center justify-center gap-2 text-slate-400">
        <MetricIcon metric={def.key} className="size-8" />
        <p className="text-sm">Không có dữ liệu “{def.label}” cho mã này</p>
      </div>
    );
  }

  const lastIdx = points.length - 1;

  return (
    <div className="card overflow-hidden" id={`chart-${def.key}`}>
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 pt-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${def.color}14`, color: def.color }}>
            <MetricIcon metric={def.key} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold text-slate-800">
              {def.label}
              <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 align-middle text-[11px] font-medium text-slate-500">
                {def.unit}
              </span>
            </h3>
            <p className="truncate text-xs text-slate-400">
              {sourceName && sourceName !== def.label ? `Chỉ tiêu gốc: ${sourceName} · ` : ''}
              {points.length} {term === 'quarter' ? 'quý' : 'năm'} · {points[0].label} → {points[lastIdx].label}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end sm:gap-4">
          <div className="sm:text-right">
            <div className="text-lg font-bold text-slate-900 tabular sm:text-xl">
              {fmtValue(def, latest?.value)} <span className="text-xs font-medium text-slate-400">{def.unit}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap gap-1 sm:justify-end">
              {term === 'quarter' && <GrowthChip v={latest?.qoq ?? null} label="QoQ" size="xs" />}
              <GrowthChip v={latest?.yoy ?? null} label="YoY" size="xs" />
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            <button
              className={cx('btn-icon', showYoY && 'border-brand-200 bg-brand-50 text-brand-600')}
              onClick={() => setShowYoY((s) => !s)}
              disabled={!yoyAvailable}
              title="Hiện cột tăng trưởng cùng kỳ (YoY)"
            >
              <BarChart3 className="size-4" />
            </button>
            <button className="btn-icon" onClick={() => setTall((t) => !t)} title={tall ? 'Thu nhỏ' : 'Phóng to'}>
              {tall ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </div>
        </div>
      </div>

      <div className={cx('px-1.5 pt-3 pb-2 transition-[height] sm:px-2 sm:pt-4', tall ? 'h-[380px] sm:h-[520px]' : 'h-[260px] sm:h-[340px]')}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            key={`${points.length}-${points[0]?.period}`}
            data={points}
            margin={{ top: 22, right: 18, left: 0, bottom: 0 }}
          >
            <defs>
              <linearGradient id={`g-${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={def.color} stopOpacity={0.18} />
                <stop offset="100%" stopColor={def.color} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: '#cbd5e1' }}
              tick={{ fontSize: 11, fill: '#64748b' }}
              minTickGap={12}
              tickMargin={8}
              interval="preserveStartEnd"
            />
            <YAxis
              yAxisId="v"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickFormatter={(v: number) => fmtAxis(def, v)}
              width={48}
              domain={hasNeg ? ['auto', 'auto'] : [0, 'auto']}
            />
            {showYoY && (
              <YAxis
                yAxisId="g"
                orientation="right"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                width={44}
              />
            )}
            {hasNeg && <ReferenceLine yAxisId="v" y={0} stroke="#94a3b8" />}
            <Tooltip
              content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} def={def} term={term} />}
              cursor={{ stroke: def.color, strokeOpacity: 0.3, strokeDasharray: '4 4' }}
            />
            {showYoY && (
              <Bar yAxisId="g" dataKey="yoy" barSize={10} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {points.map((p) => (
                  <Cell key={p.period} fill={(p.yoy ?? 0) >= 0 ? '#10b981' : '#f43f5e'} fillOpacity={0.35} />
                ))}
              </Bar>
            )}
            <Area
              yAxisId="v"
              type="monotone"
              dataKey="value"
              stroke="none"
              fill={`url(#g-${gid})`}
              connectNulls
              isAnimationActive={false}
              tooltipType="none"
              activeDot={false}
            />
            <Line
              yAxisId="v"
              type="monotone"
              dataKey="value"
              stroke={def.color}
              strokeWidth={2.25}
              connectNulls
              isAnimationActive={false}
              dot={(props) => {
                const { cx: x, cy: y, index, payload } = props as { cx: number; cy: number; index: number; payload: ChartPoint };
                if (x == null || y == null || payload.value == null) return <g key={index} />;
                const isLast = index === lastIdx;
                const isExt = payload.period === max?.period || payload.period === min?.period;
                return (
                  <g key={index}>
                    {isLast && <circle cx={x} cy={y} r={9} fill={def.color} fillOpacity={0.15} />}
                    <circle
                      cx={x}
                      cy={y}
                      r={isLast ? 5 : points.length > 40 ? 0 : 3.2}
                      fill={isLast ? def.color : '#fff'}
                      stroke={def.color}
                      strokeWidth={2}
                    />
                    {isLast && (
                      <text x={x} y={y - 14} textAnchor="middle" fontSize={11} fontWeight={700} fill={def.color}>
                        {fmtValue(def, payload.value)}
                      </text>
                    )}
                    {!isLast && isExt && points.length <= 40 && (
                      <text
                        x={x}
                        y={payload.period === max?.period ? y - 10 : y + 18}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#94a3b8"
                      >
                        {fmtValue(def, payload.value)}
                      </text>
                    )}
                  </g>
                );
              }}
              activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2, fill: def.color }}
            />
            {points.length > 24 && (
              <Brush
                dataKey="label"
                height={22}
                travellerWidth={8}
                stroke={def.color}
                fill="#f8fafc"
                tickFormatter={() => ''}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {points.some((p) => p.isNew) && (
        <div className="flex items-center gap-2 border-t border-amber-100 bg-amber-50/60 px-5 py-2 text-xs text-amber-700">
          <Sparkles className="size-3.5" /> Có số liệu quý mới vừa được cập nhật:{' '}
          {points
            .filter((p) => p.isNew)
            .map((p) => p.label)
            .join(', ')}
        </div>
      )}
    </div>
  );
});
