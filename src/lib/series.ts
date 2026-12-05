import type { MetricDef, NormalizedSeries, TermType } from '@shared/types.ts';
import { growth, toDisplay } from './format.ts';

export interface ChartPoint {
  period: string;
  label: string;
  value: number | null;
  qoq: number | null;
  yoy: number | null;
  isNew: boolean;
}

export type RangeOpt = 8 | 12 | 20 | 40 | 0; // 0 = tất cả

/** Chuẩn bị dữ liệu cho chart: bỏ các kỳ rỗng ở đầu/cuối, tính QoQ/YoY, cắt N kỳ gần nhất */
export function preparePoints(
  def: MetricDef,
  s: NormalizedSeries | undefined,
  term: TermType,
  range: RangeOpt,
  newPeriods: string[],
): ChartPoint[] {
  if (!s) return [];
  const pts = s.points;
  let first = pts.findIndex((p) => p.value != null);
  let last = pts.length - 1;
  while (last >= 0 && pts[last].value == null) last--;
  if (first < 0) return [];
  const lag = term === 'quarter' ? 4 : 1;
  const all: ChartPoint[] = pts.map((p, i) => {
    const v = toDisplay(def, p.value);
    return {
      period: p.period,
      label: p.label,
      value: v,
      qoq: i > 0 ? growth(v, toDisplay(def, pts[i - 1].value)) : null,
      yoy: i >= lag ? growth(v, toDisplay(def, pts[i - lag].value)) : null,
      isNew: newPeriods.includes(p.period),
    };
  });
  if (range > 0) first = Math.max(first, last - range + 1);
  return all.slice(first, last + 1);
}

export function summary(points: ChartPoint[]) {
  const withVal = points.filter((p) => p.value != null);
  const latest = withVal.at(-1);
  return {
    latest,
    max: withVal.reduce<ChartPoint | undefined>((m, p) => (!m || p.value! > m.value! ? p : m), undefined),
    min: withVal.reduce<ChartPoint | undefined>((m, p) => (!m || p.value! < m.value! ? p : m), undefined),
  };
}
