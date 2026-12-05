import type {
  MetricDef,
  MetricKey,
  NormalizedSeries,
  PeriodInfo,
  SeriesBlock,
  StockRecord,
  StockView,
  TermType,
} from './types.ts';

/**
 * Danh mục chỉ tiêu chuẩn hoá. Dữ liệu gốc Vietstock (BCTQ) có đơn vị triệu đồng
 * cho các chỉ tiêu tiền tệ => chia 1000 để hiển thị "tỷ đồng".
 */
export const METRICS: MetricDef[] = [
  { key: 'eps', label: 'EPS 4 quý', short: 'EPS', unit: 'VNĐ', divisor: 1, kind: 'ratio', color: '#6366f1' },
  { key: 'revenue', label: 'Doanh thu thuần', short: 'Doanh thu', unit: 'tỷ đồng', divisor: 1000, kind: 'flow', color: '#0ea5e9' },
  { key: 'profit', label: 'Lợi nhuận sau thuế', short: 'LNST', unit: 'tỷ đồng', divisor: 1000, kind: 'flow', color: '#10b981' },
  { key: 'parentProfit', label: 'LNST cổ đông công ty mẹ', short: 'LNST CĐ mẹ', unit: 'tỷ đồng', divisor: 1000, kind: 'flow', color: '#14b8a6' },
  { key: 'grossProfit', label: 'Lợi nhuận gộp', short: 'LN gộp', unit: 'tỷ đồng', divisor: 1000, kind: 'flow', color: '#22c55e' },
  { key: 'totalAssets', label: 'Tổng tài sản', short: 'Tổng TS', unit: 'tỷ đồng', divisor: 1000, kind: 'stock', color: '#f59e0b' },
  { key: 'liabilities', label: 'Nợ phải trả', short: 'Nợ phải trả', unit: 'tỷ đồng', divisor: 1000, kind: 'stock', color: '#f43f5e' },
  { key: 'shortLiabilities', label: 'Nợ ngắn hạn', short: 'Nợ NH', unit: 'tỷ đồng', divisor: 1000, kind: 'stock', color: '#fb7185' },
  { key: 'equity', label: 'Vốn chủ sở hữu', short: 'VCSH', unit: 'tỷ đồng', divisor: 1000, kind: 'stock', color: '#8b5cf6' },
  { key: 'bvps', label: 'BVPS (giá trị sổ sách/CP)', short: 'BVPS', unit: 'VNĐ', divisor: 1, kind: 'ratio', color: '#a855f7' },
  { key: 'pe', label: 'P/E', short: 'P/E', unit: 'lần', divisor: 1, kind: 'ratio', color: '#ec4899' },
  { key: 'ros', label: 'ROS', short: 'ROS', unit: '%', divisor: 1, kind: 'ratio', color: '#06b6d4' },
  { key: 'roe', label: 'ROE (bình quân)', short: 'ROE', unit: '%', divisor: 1, kind: 'ratio', color: '#84cc16' },
  { key: 'roa', label: 'ROA (bình quân)', short: 'ROA', unit: '%', divisor: 1, kind: 'ratio', color: '#eab308' },
];

export const METRIC_MAP = Object.fromEntries(METRICS.map((m) => [m.key, m])) as Record<MetricKey, MetricDef>;

/** 3 chỉ tiêu chính người dùng yêu cầu */
export const PRIMARY_METRICS: MetricKey[] = ['eps', 'revenue', 'profit'];

export const BUSINESS_TYPES: Record<number, string> = {
  1: 'Doanh nghiệp',
  2: 'Chứng khoán',
  3: 'Ngân hàng',
  4: 'Quỹ',
  5: 'Bảo hiểm',
};

const norm = (s: string) =>
  s
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Quy tắc map tên chỉ tiêu gốc (khác nhau giữa DN thường / ngân hàng / CTCK / bảo hiểm)
 * sang khoá chuẩn. Thứ tự trong mảng = độ ưu tiên.
 */
const RULES: Record<MetricKey, { group?: RegExp; name: RegExp }[]> = {
  eps: [{ name: /^eps/ }],
  revenue: [
    { name: /^doanh thu thuần/ },
    { name: /^dt từ kd chứng khoán/ },
    { name: /^doanh thu hoạt động/ },
    { name: /^thu nhập lãi thuần/ },
    { name: /^(tổng )?doanh thu/ },
    { name: /^thu nhập từ hđđt/ }, // quỹ đóng / REIT
  ],
  grossProfit: [{ name: /^(lợi nhuận gộp|ln gộp)/ }],
  profit: [
    { name: /^lnst thu nhập dn/ },
    { name: /^tổng lnst/ },
    { name: /^lợi nhuận sau thuế/ },
    { name: /^kqhđ ròng được pp/ }, // quỹ: kết quả hoạt động ròng được phân phối
  ],
  parentProfit: [{ name: /^lnst của cđ/ }, { name: /^lnst công ty mẹ/ }],
  totalAssets: [{ name: /^tổng (cộng )?tài sản/ }],
  liabilities: [{ name: /^nợ phải trả/ }],
  shortLiabilities: [{ name: /^nợ ngắn hạn/ }],
  equity: [{ name: /^vốn chủ sở hữu/ }, { name: /^vốn và các quỹ/ }, { name: /^tài sản ròng của quỹ/ }],
  bvps: [{ name: /^bvps/ }, { name: /^giá trị tài sản ròng\/đơn vị quỹ/ }],
  pe: [{ name: /^p\/e/ }],
  ros: [{ name: /^ros$/ }],
  roe: [{ name: /^roe/ }],
  roa: [{ name: /^roa/ }],
};

export function resolveMetricName(block: SeriesBlock, key: MetricKey): string | undefined {
  const names = Object.keys(block.metrics);
  for (const rule of RULES[key]) {
    const hit = names.find((n) => rule.name.test(norm(n)));
    if (hit) return hit;
  }
  return undefined;
}

export function periodLabel(key: string): string {
  const m = key.match(/^(\d{4})-Q(\d)$/);
  return m ? `Q${m[2]}/${m[1]}` : key;
}

export function shiftPeriod(key: string, delta: number): string {
  const m = key.match(/^(\d{4})-Q(\d)$/);
  if (m) {
    const idx = Number(m[1]) * 4 + (Number(m[2]) - 1) + delta;
    return `${Math.floor(idx / 4)}-Q${(idx % 4) + 1}`;
  }
  return String(Number(key) + delta);
}

/** Dãy kỳ liên tục từ first..last (lấp các quý bị thiếu để trục thời gian đúng) */
export function continuousPeriods(first: string, last: string): string[] {
  const out: string[] = [];
  let cur = first;
  for (let i = 0; i < 400 && cur <= last; i++) {
    out.push(cur);
    cur = shiftPeriod(cur, 1);
  }
  return out;
}

/** Giờ giao dịch HOSE/HNX (giờ Việt Nam): thứ 2–6, 9:00–15:00 */
export function isTradingHours(now = new Date()): boolean {
  const vn = new Date(now.getTime() + (now.getTimezoneOffset() + 7 * 60) * 60_000);
  const day = vn.getDay();
  if (day === 0 || day === 6) return false;
  const m = vn.getHours() * 60 + vn.getMinutes();
  return m >= 9 * 60 && m <= 15 * 60;
}

/** Số ngày giữ nhãn "MỚI" cho kỳ vừa được thêm */
export const NEW_BADGE_DAYS = 7;

export function buildView(rec: StockRecord, term: TermType): StockView {
  const block = term === 'quarter' ? rec.quarter : rec.year;
  // Trục thời gian liên tục: quý/năm bị thiếu vẫn có cột (giá trị trống) để QoQ/YoY so đúng kỳ
  const byKey = new Map(block.periods.map((p) => [p.key, p]));
  const periods: PeriodInfo[] = block.periods.length
    ? continuousPeriods(block.periods[0].key, block.periods[block.periods.length - 1].key).map(
        (k) => byKey.get(k) ?? { key: k, label: periodLabel(k) },
      )
    : [];
  const series: StockView['series'] = {};
  for (const m of METRICS) {
    const src = resolveMetricName(block, m.key);
    if (!src) continue;
    const metric = block.metrics[src];
    const s: NormalizedSeries = {
      key: m.key,
      sourceName: src,
      points: periods.map((p) => ({ period: p.key, label: p.label, value: metric.values[p.key] ?? null })),
    };
    if (s.points.some((p) => p.value != null)) series[m.key] = s;
  }
  const raw = Object.values(block.metrics)
    .sort((a, b) => a.order - b.order)
    .map((m) => ({ name: m.name, group: m.group, unit: m.unit, values: periods.map((p) => m.values[p.key] ?? null) }));
  return {
    code: rec.code,
    name: rec.name,
    businessType: rec.businessType,
    businessTypeLabel: BUSINESS_TYPES[rec.businessType ?? 1] ?? 'Doanh nghiệp',
    lastSyncAt: rec.lastSyncAt,
    newPeriods:
      rec.newPeriodsAt && Date.now() - Date.parse(rec.newPeriodsAt) < NEW_BADGE_DAYS * 86400_000 ? (rec.newPeriods ?? []) : [],
    term,
    periods,
    series,
    raw,
  };
}
