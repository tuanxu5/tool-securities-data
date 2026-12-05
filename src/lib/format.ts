import type { MetricDef } from '@shared/types.ts';

const nf0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Giá trị gốc (triệu đồng / VNĐ / % / lần) -> giá trị hiển thị theo đơn vị của chỉ tiêu */
export function toDisplay(def: MetricDef, raw: number | null | undefined): number | null {
  if (raw == null || !Number.isFinite(raw)) return null;
  return raw / def.divisor;
}

export function fmtValue(def: MetricDef, v: number | null | undefined): string {
  if (v == null) return '–';
  if (def.unit === '%' || def.unit === 'lần') return nf2.format(v);
  if (Math.abs(v) >= 100) return nf0.format(v);
  return nf1.format(v);
}

/** Rút gọn cho trục: 12.500 -> 12,5N ; 1.250.000 -> 1,25Tr (đơn vị tỷ thì hiển thị "nghìn tỷ") */
export function fmtAxis(def: MetricDef, v: number): string {
  const a = Math.abs(v);
  if (def.unit === 'tỷ đồng') {
    if (a >= 1000) return `${nf1.format(v / 1000)}K`;
    return nf0.format(v);
  }
  if (a >= 1_000_000) return `${nf1.format(v / 1_000_000)}M`;
  if (a >= 10_000) return `${nf1.format(v / 1000)}K`;
  return def.unit === '%' || def.unit === 'lần' ? nf1.format(v) : nf0.format(v);
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return '–';
  const s = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(
    Math.abs(v * 100),
  );
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}%`;
}

export function growth(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

export function fmtDateTime(iso?: string): string {
  if (!iso) return 'chưa đồng bộ';
  const d = new Date(iso);
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Chuẩn hoá chuỗi bỏ dấu tiếng Việt, viết hoa để tìm kiếm / lọc nhanh */
export const stripDiacritics = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();

/** Bố cục lưới thẻ KPI theo số lượng chỉ tiêu đang chọn */
export function kpiGridCols(count: number): string {
  if (count === 1) return 'grid-cols-1';
  if (count === 2) return 'grid-cols-1 sm:grid-cols-2';
  if (count === 3) return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';
  return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';
}

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
