/** Kiểu dữ liệu dùng chung giữa server và client (client import qua `@shared`). */

export type TermType = 'quarter' | 'year';

/** Khoá kỳ báo cáo: quý = "2026-Q3", năm = "2025". Luôn sắp xếp được theo chuỗi. */
export type PeriodKey = string;

export interface RawMetric {
  /** Tên chỉ tiêu gốc trên Vietstock (đã trim), ví dụ "LNST thu nhập DN" */
  name: string;
  nameEn: string;
  /** Nhóm: "Kết quả kinh doanh" | "Cân đối kế toán" | "Chỉ số tài chính" ... */
  group: string;
  /** Đơn vị gốc: "" (triệu đồng) | "VNĐ" | "%" | "Lần" */
  unit: string;
  order: number;
  values: Record<PeriodKey, number | null>;
}

export interface PeriodInfo {
  key: PeriodKey;
  label: string; // "Q3/2026" | "2025"
  audited?: string; // CKT, KT, SX ...
  united?: string; // HN (hợp nhất) / CTM / ĐL
}

export interface SeriesBlock {
  periods: PeriodInfo[]; // sắp xếp tăng dần theo thời gian (cũ -> mới)
  metrics: Record<string, RawMetric>; // key = tên chỉ tiêu gốc
  totalRows?: number;
}

export interface StockRecord {
  code: string;
  name?: string;
  businessType?: number; // 1 DN thường, 2 CTCK, 3 Ngân hàng, 5 Bảo hiểm
  quarter: SeriesBlock;
  year: SeriesBlock;
  lastSyncAt?: string;
  lastFullSyncAt?: string;
  /** Các kỳ vừa được thêm ở lần đồng bộ gần nhất (để UI gắn nhãn "Mới") */
  newPeriods?: PeriodKey[];
  /** thời điểm phát hiện các kỳ mới (nhãn "MỚI" chỉ hiện trong 7 ngày) */
  newPeriodsAt?: string;
}

/** Bộ chỉ tiêu chuẩn hoá – dùng cho chart và Excel */
export type MetricKey =
  | 'eps'
  | 'revenue'
  | 'grossProfit'
  | 'profit'
  | 'parentProfit'
  | 'totalAssets'
  | 'liabilities'
  | 'shortLiabilities'
  | 'equity'
  | 'bvps'
  | 'pe'
  | 'ros'
  | 'roe'
  | 'roa';

export interface MetricDef {
  key: MetricKey;
  label: string;
  short: string;
  /** đơn vị hiển thị */
  unit: string;
  /** chia giá trị gốc cho divisor để ra đơn vị hiển thị (gốc: triệu đồng) */
  divisor: number;
  /** cộng dồn được theo năm (dòng tiền) hay là số dư/tỷ lệ */
  kind: 'flow' | 'stock' | 'ratio';
  color: string;
}

export interface NormalizedSeries {
  key: MetricKey;
  /** tên chỉ tiêu gốc thực tế (vd ngân hàng: "Thu nhập lãi thuần") */
  sourceName: string;
  points: { period: PeriodKey; label: string; value: number | null }[];
}

export interface StockView {
  code: string;
  name?: string;
  businessType?: number;
  businessTypeLabel: string;
  lastSyncAt?: string;
  newPeriods: PeriodKey[];
  term: TermType;
  periods: PeriodInfo[];
  series: Partial<Record<MetricKey, NormalizedSeries>>;
  raw: { name: string; group: string; unit: string; values: (number | null)[] }[];
  /** các quý vừa được thêm ở lần lấy mới này (chỉ có khi gọi fresh=1) */
  justAdded?: PeriodKey[];
}

export interface TickerInfo {
  code: string;
  name?: string;
  groups: string[];
  synced: boolean;
  logo?: boolean;
  lastSyncAt?: string;
  latestPeriod?: string;
}

export interface SyncJob {
  id: string;
  kind: 'watchlist' | 'single' | 'all';
  status: 'running' | 'done' | 'error' | 'cancelled';
  total: number;
  done: number;
  current?: string;
  startedAt: string;
  finishedAt?: string;
  added: { code: string; periods: string[] }[];
  errors: { code: string; message: string }[];
}

export interface Settings {
  autoUpdate: boolean;
  /** cron expression, mặc định 18:30 hằng ngày */
  cron: string;
  /** đường dẫn file Excel tự động ghi đè sau mỗi lần cập nhật */
  excelPath: string;
  /** ghi kèm sheet dữ liệu thô từng mã */
  excelPerTickerSheets: boolean;
  watchlist: string[];
  requestDelayMs: number;
}

/** Giá giao dịch (Vietstock /company/tradinginfo) */
export interface Quote {
  code: string;
  price: number | null; // VNĐ
  change: number | null;
  pctChange: number | null; // %
  refPrice: number | null;
  ceiling: number | null;
  floor: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  value: number | null; // VNĐ
  marketCap: number | null; // VNĐ
  eps: number | null;
  pe: number | null;
  pb: number | null;
  bvps: number | null;
  high52w: number | null;
  low52w: number | null;
  statusName: string;
  marketStatus: number;
  tradingTime?: string; // ISO
  fetchedAt: string; // ISO
}

export interface UpdateLogEntry {
  at: string;
  source: 'auto' | 'manual';
  message: string;
  added: { code: string; periods: string[] }[];
}
