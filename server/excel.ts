/**
 * Sinh file Excel có biểu đồ ĐỘNG:
 *  - Sheet "Dashboard": gõ mã CK (ô vàng), chọn chỉ tiêu (EPS / Doanh thu / Lợi nhuận ...), kỳ Quý/Năm, số kỳ
 *    -> biểu đồ đường tự vẽ lại bằng công thức (không cần macro).
 *  - Sheet "Data_Quy"/"Data_Nam": mỗi dòng = 1 mã × 1 chỉ tiêu, mỗi CỘT = 1 kỳ (cũ -> mới).
 *    Quý mới được THÊM CỘT ở bên phải, không ghi đè cột cũ.
 *  - Sheet theo từng mã (tuỳ chọn): bảng số liệu gốc giống file cũ nhưng đúng thứ tự thời gian.
 *
 * ExcelJS không hỗ trợ chart nên phần chart (DrawingML) được chèn trực tiếp vào gói .xlsx bằng JSZip.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { MetricKey, Quote, StockRecord, TermType } from '../shared/types.ts';
import { BUSINESS_TYPES, METRICS, METRIC_MAP, continuousPeriods, periodLabel, resolveMetricName } from '../shared/metrics.ts';
import { SEED_MAP, VN30_SET } from './store.ts';

const MAXK = 120; // số ô tối đa cho 1 chuỗi biểu đồ (30 năm theo quý)
const FIRST_DATA_COL = 7; // cột G
const SERIES_COL = 11; // cột K trong sheet Calc
const DEFAULT_N = '20';

const C = {
  ink: 'FF0F172A',
  sub: 'FF64748B',
  line: 'FFE2E8F0',
  brand: 'FF4F46E5',
  brandSoft: 'FFEEF2FF',
  input: 'FFFEF9C3',
  inputBorder: 'FFEAB308',
  head: 'FF1E293B',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  green: 'FF059669',
  red: 'FFDC2626',
};

const VALUE_FMT = '[>=1000]#,##0;[<=-1000]-#,##0;#,##0.00';

export interface ExcelOptions {
  perTickerSheets?: boolean;
  defaultCode?: string;
  defaultMetric?: MetricKey;
  generatedAt?: Date;
  /** giá hiện tại theo mã (ảnh chụp tại thời điểm xuất file) */
  quotes?: Record<string, Quote>;
}

interface DataRow {
  key: string;
  code: string;
  metric: MetricKey;
  sourceName: string;
  unit: string;
  values: (number | null)[]; // theo trục kỳ toàn cục
  first: number; // 1-based
  last: number;
}

interface DataTable {
  axis: string[]; // period keys
  labels: string[];
  rows: DataRow[];
  index: Map<string, DataRow>;
}

function round(v: number, d: number) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

function buildTable(records: StockRecord[], term: TermType): DataTable {
  const all = records.flatMap((r) => (term === 'quarter' ? r.quarter : r.year).periods.map((p) => p.key)).sort();
  const axis = all.length ? continuousPeriods(all[0], all[all.length - 1]) : [];
  const pos = new Map(axis.map((k, i) => [k, i]));
  const rows: DataRow[] = [];
  for (const rec of records) {
    const block = term === 'quarter' ? rec.quarter : rec.year;
    for (const m of METRICS) {
      const src = resolveMetricName(block, m.key);
      if (!src) continue;
      const metric = block.metrics[src];
      const values: (number | null)[] = axis.map(() => null);
      for (const [k, v] of Object.entries(metric.values)) {
        const i = pos.get(k);
        if (i == null || v == null) continue;
        values[i] = m.divisor === 1 ? v : round(v / m.divisor, 2);
      }
      const idx = values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
      if (!idx.length) continue;
      rows.push({
        key: `${rec.code}|${m.key}`,
        code: rec.code,
        metric: m.key,
        sourceName: src,
        unit: m.unit,
        values,
        first: idx[0] + 1,
        last: idx[idx.length - 1] + 1,
      });
    }
  }
  return { axis, labels: axis.map(periodLabel), rows, index: new Map(rows.map((r) => [r.key, r])) };
}

function colLetter(n: number): string {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const xmlEsc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ------------------------------------------------------------------ */
/* Tính sẵn kết quả công thức cho lựa chọn mặc định (để file hiển thị   */
/* đúng ngay cả với trình xem không tự tính lại như Quick Look)         */
/* ------------------------------------------------------------------ */
interface BlockState {
  row: DataRow | undefined;
  count: number;
  start: number;
  labels: string[];
  values: (number | null)[];
  title: string;
}

function computeBlock(table: DataTable, code: string, metric: MetricKey, n: number, isYear: boolean): BlockState {
  const row = table.index.get(`${code}|${metric}`);
  const def = METRIC_MAP[metric];
  if (!row) return { row, count: 0, start: 0, labels: [], values: [], title: `${code} · ${def.label}: chưa có dữ liệu` };
  const count = Math.min(n, row.last - row.first + 1, MAXK);
  const start = row.last - count + 1;
  const labels: string[] = [];
  const values: (number | null)[] = [];
  for (let k = 1; k <= count; k++) {
    labels.push(table.labels[start + k - 2]);
    values.push(row.values[start + k - 2]);
  }
  return {
    row,
    count,
    start,
    labels,
    values,
    title: `${code} · ${row.sourceName} (${row.unit}) · ${isYear ? 'theo năm' : 'theo quý'}`,
  };
}

/* ------------------------------------------------------------------ */
/*                              Workbook                               */
/* ------------------------------------------------------------------ */
export async function buildWorkbook(records: StockRecord[], opts: ExcelOptions = {}): Promise<Buffer> {
  records = [...records].sort((a, b) => a.code.localeCompare(b.code));
  const generatedAt = opts.generatedAt ?? new Date();
  const qTable = buildTable(records, 'quarter');
  const yTable = buildTable(records, 'year');
  const defaultCode =
    (opts.defaultCode && records.find((r) => r.code === opts.defaultCode)?.code) ?? records[0]?.code ?? 'ACB';
  const defaultMetric: MetricKey = opts.defaultMetric ?? 'eps';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tool chứng khoán – dữ liệu Vietstock';
  wb.created = generatedAt;
  wb.calcProperties.fullCalcOnLoad = true;

  const dash = wb.addWorksheet('Dashboard', {
    views: [{ showGridLines: false, zoomScale: 100 }],
    properties: { tabColor: { argb: C.brand } },
  });
  const dq = wb.addWorksheet('Data_Quy', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }], properties: { tabColor: { argb: 'FF0EA5E9' } } });
  const dy = wb.addWorksheet('Data_Nam', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }], properties: { tabColor: { argb: 'FF10B981' } } });
  const dm = wb.addWorksheet('DanhMuc', { properties: { tabColor: { argb: 'FFF59E0B' } } });
  const calc = wb.addWorksheet('Calc');
  calc.state = 'hidden';
  const CALC_SHEET_INDEX = 4; // vị trí 0-based của Calc trong workbook

  /* ---------------- Data sheets ---------------- */
  writeDataSheet(dq, qTable, 'Quý');
  writeDataSheet(dy, yTable, 'Năm');

  /* ---------------- DanhMuc ---------------- */
  dm.columns = [
    { header: 'Mã CK', key: 'code', width: 10 },
    { header: 'Tên công ty', key: 'name', width: 46 },
    { header: 'Loại hình', key: 'type', width: 14 },
    { header: 'Nhóm', key: 'group', width: 10 },
    { header: 'Quý mới nhất', key: 'latest', width: 14 },
    { header: '', key: 'sp', width: 3 },
    { header: 'Chỉ tiêu', key: 'mlabel', width: 30 },
    { header: 'Mã chỉ tiêu', key: 'mkey', width: 16 },
    { header: 'Đơn vị', key: 'munit', width: 10 },
    { header: '', key: 'sp2', width: 3 },
    { header: 'Kỳ', key: 'mode', width: 8 },
    { header: 'Số kỳ', key: 'n', width: 8 },
    { header: '', key: 'sp3', width: 3 },
    { header: 'Giá (VNĐ)', key: 'price', width: 11 },
    { header: '+/- %', key: 'pct', width: 9 },
    { header: 'P/E', key: 'pe', width: 8 },
    { header: 'P/B', key: 'pb', width: 8 },
    { header: 'Vốn hoá (tỷ)', key: 'cap', width: 13 },
    { header: 'Giá lúc', key: 'qtime', width: 17 },
    { header: 'Trạng thái', key: 'qstatus', width: 16 },
  ];
  records.forEach((r, i) => {
    const row = dm.getRow(i + 2);
    const q = opts.quotes?.[r.code];
    if (q) {
      row.getCell(14).value = q.price;
      row.getCell(14).numFmt = '#,##0';
      row.getCell(15).value = q.pctChange == null ? null : q.pctChange / 100;
      row.getCell(15).numFmt = '+0.00%;-0.00%;0.00%';
      row.getCell(16).value = q.pe;
      row.getCell(17).value = q.pb;
      row.getCell(18).value = q.marketCap == null ? null : Math.round(q.marketCap / 1e9);
      row.getCell(18).numFmt = '#,##0';
      row.getCell(19).value = fmtDate(new Date(q.fetchedAt));
      row.getCell(20).value = q.statusName;
    }
    row.getCell(1).value = r.code;
    row.getCell(2).value = r.name ?? '';
    row.getCell(3).value = BUSINESS_TYPES[r.businessType ?? 1] ?? '';
    row.getCell(4).value = SEED_MAP.get(r.code)?.groups.join(', ') ?? (VN30_SET.has(r.code) ? 'VN30' : '');
    row.getCell(5).value = r.quarter.periods.length ? periodLabel(r.quarter.periods[r.quarter.periods.length - 1].key) : '';
  });
  METRICS.forEach((m, i) => {
    const row = dm.getRow(i + 2);
    row.getCell(7).value = m.label;
    row.getCell(8).value = m.key;
    row.getCell(9).value = m.unit;
  });
  ['Quý', 'Năm'].forEach((v, i) => (dm.getRow(i + 2).getCell(11).value = v));
  ['8', '12', '20', '40', 'Tất cả'].forEach((v, i) => (dm.getRow(i + 2).getCell(12).value = v));
  styleHeaderRow(dm.getRow(1), 20);
  dm.views = [{ state: 'frozen', ySplit: 1 }];
  const tickerCount = Math.max(records.length, 1);
  const metricCount = METRICS.length;

  /* ---------------- Dashboard ---------------- */
  DASH_WIDTHS.forEach((w, i) => (dash.getColumn(i + 1).width = w));
  dash.getRow(2).height = 34;
  dash.mergeCells('B2:N2');
  const title = dash.getCell('B2');
  title.value = '📈  BIỂU ĐỒ TÀI CHÍNH DOANH NGHIỆP – EPS · DOANH THU · LỢI NHUẬN';
  title.font = { name: 'Calibri', size: 18, bold: true, color: { argb: C.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brand } };
  dash.mergeCells('B3:N3');
  const sub = dash.getCell('B3');
  sub.value = `Nguồn: finance.vietstock.vn  ·  Cập nhật: ${fmtDate(generatedAt)}  ·  Gõ mã CK và chọn chỉ tiêu ở các ô màu vàng – biểu đồ tự vẽ lại`;
  sub.font = { size: 10, italic: true, color: { argb: C.sub } };
  sub.alignment = { indent: 1 };

  /* ---- Dải giá hiện tại (row 4) ---- */
  {
    const q = opts.quotes?.[defaultCode];
    const look = (col: number) => `IFERROR(VLOOKUP(Calc!$C$1,DanhMuc!$A:$T,${col},FALSE),"")`;
    dash.getRow(4).height = 24;
    const strip: { addr: string; label?: string; formula?: string; result?: unknown; fmt?: string; merge?: string; big?: boolean }[] = [
      { addr: 'B4', label: 'Giá hiện tại' },
      { addr: 'C4', formula: look(14), result: q?.price ?? '', fmt: '#,##0', big: true },
      { addr: 'D4', formula: look(15), result: q?.pctChange != null ? q.pctChange / 100 : '', fmt: '+0.00%;-0.00%;0.00%', big: true },
      { addr: 'E4', label: 'P/E · P/B' },
      { addr: 'F4', formula: look(16), result: q?.pe ?? '', fmt: '0.00' },
      { addr: 'G4', formula: look(17), result: q?.pb ?? '', fmt: '0.00' },
      { addr: 'H4', label: 'Vốn hoá (tỷ)' },
      { addr: 'I4', formula: look(18), result: q?.marketCap != null ? Math.round(q.marketCap / 1e9) : '', fmt: '#,##0', merge: 'I4:J4' },
      {
        addr: 'K4',
        formula: `IF(${look(19)}="","Chưa có giá","Giá lúc "&${look(19)}&" · "&${look(20)})`,
        result: q ? `Giá lúc ${fmtDate(new Date(q.fetchedAt))} · ${q.statusName}` : 'Chưa có giá',
        merge: 'K4:N4',
      },
    ];
    for (const s of strip) {
      if (s.merge) dash.mergeCells(s.merge);
      const c = dash.getCell(s.addr);
      if (s.label) {
        c.value = s.label;
        c.font = { size: 9, bold: true, color: { argb: C.sub } };
      } else {
        c.value = { formula: s.formula!, result: s.result } as ExcelJS.CellFormulaValue;
        c.font = { size: s.big ? 12 : 10, bold: !!s.big, color: { argb: C.ink } };
        if (s.fmt) c.numFmt = s.fmt;
      }
      c.alignment = { vertical: 'middle', horizontal: s.label ? 'left' : s.addr === 'K4' ? 'right' : 'center' };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
    }
    dash.getCell('K4').font = { size: 9, italic: true, color: { argb: C.sub } };
    dash.addConditionalFormatting({
      ref: 'D4',
      rules: [
        { type: 'cellIs', operator: 'greaterThan', formulae: ['0'], priority: 3, style: { font: { color: { argb: C.green }, bold: true } } },
        { type: 'cellIs', operator: 'lessThan', formulae: ['0'], priority: 4, style: { font: { color: { argb: C.red }, bold: true } } },
      ],
    });
  }

  const labelCells: [string, string][] = [
    ['B5', 'Mã chứng khoán'],
    ['B6', 'Chỉ tiêu'],
    ['B7', 'Kỳ báo cáo'],
    ['B8', 'Số kỳ hiển thị'],
    ['E5', 'Tên công ty'],
    ['E6', 'Loại hình'],
    ['E7', 'Kỳ mới nhất'],
    ['E8', 'Chỉ tiêu gốc'],
  ];
  for (const [addr, text] of labelCells) {
    const c = dash.getCell(addr);
    c.value = text;
    c.font = { size: 10, bold: true, color: { argb: C.sub } };
    c.alignment = { vertical: 'middle' };
  }
  const inputs: [string, string | number][] = [
    ['C5', defaultCode],
    ['C6', METRIC_MAP[defaultMetric].label],
    ['C7', 'Quý'],
    ['C8', DEFAULT_N],
  ];
  for (const [addr, v] of inputs) {
    const c = dash.getCell(addr);
    c.value = v;
    c.font = { size: addr === 'C5' ? 14 : 11, bold: true, color: { argb: C.ink } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.input } };
    const b = { style: 'thin' as const, color: { argb: C.inputBorder } };
    c.border = { top: b, left: b, bottom: b, right: b };
  }
  for (let r = 5; r <= 8; r++) {
    dash.getRow(r).height = 22;
    dash.mergeCells(`C${r}:D${r}`);
  }
  dash.getCell('C6').alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
  dash.getCell('C5').dataValidation = {
    type: 'list',
    allowBlank: false,
    formulae: [`DanhMuc!$A$2:$A$${tickerCount + 1}`],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Mã chưa có trong file',
    error: 'Mã này chưa có dữ liệu trong file. Hãy thêm mã trong ứng dụng web rồi xuất lại Excel.',
    showInputMessage: true,
    promptTitle: 'Mã chứng khoán',
    prompt: 'Gõ mã (VD: ACB, FPT) hoặc chọn từ danh sách',
  };
  dash.getCell('C6').dataValidation = {
    type: 'list',
    allowBlank: false,
    formulae: [`DanhMuc!$G$2:$G$${metricCount + 1}`],
    showErrorMessage: true,
    errorTitle: 'Chỉ tiêu',
    error: 'Hãy chọn chỉ tiêu trong danh sách',
  };
  dash.getCell('C7').dataValidation = { type: 'list', allowBlank: false, formulae: ['DanhMuc!$K$2:$K$3'] };
  dash.getCell('C8').dataValidation = { type: 'list', allowBlank: false, formulae: ['DanhMuc!$L$2:$L$6'] };

  // Thông tin mã (công thức)
  const defRec = records.find((r) => r.code === defaultCode);
  dash.mergeCells('F5:H5');
  dash.mergeCells('F6:H6');
  dash.mergeCells('F7:H7');
  dash.mergeCells('F8:H8');

  /* ---------------- Calc blocks ---------------- */
  // block 0: biểu đồ chính (chỉ tiêu theo lựa chọn); 1..3: EPS, Doanh thu, LNST
  const blocks: { metricFormula: string | null; metric: MetricKey; color: string }[] = [
    { metricFormula: `INDEX(DanhMuc!$H$2:$H$${metricCount + 1},MATCH(Dashboard!$C$6,DanhMuc!$G$2:$G$${metricCount + 1},0))`, metric: defaultMetric, color: '4F46E5' },
    { metricFormula: null, metric: 'eps', color: '6366F1' },
    { metricFormula: null, metric: 'revenue', color: '0EA5E9' },
    { metricFormula: null, metric: 'profit', color: '10B981' },
  ];
  const defaults = blocks.map((b) => computeBlock(qTable, defaultCode, b.metric, Number(DEFAULT_N), false));
  calc.getColumn(1).width = 14;
  const definedNames: { name: string; ref: string }[] = [];
  const qMaxRow = Math.max(2, qTable.rows.length + 1);
  const yMaxRow = Math.max(2, yTable.rows.length + 1);
  const qMaxCol = colLetter(FIRST_DATA_COL + Math.max(1, qTable.labels.length) - 1);
  const yMaxCol = colLetter(FIRST_DATA_COL + Math.max(1, yTable.labels.length) - 1);
  blocks.forEach((b, i) => {
    const R = 1 + i * 4;
    const st = defaults[i];
    const set = (col: number, formula: string, result: unknown) => {
      calc.getRow(R).getCell(col).value = { formula, result } as ExcelJS.CellFormulaValue;
    };
    calc.getRow(R).getCell(1).value = i === 0 ? 'Biểu đồ chính' : `Mini: ${b.metric}`;
    if (b.metricFormula) set(2, b.metricFormula, b.metric);
    else calc.getRow(R).getCell(2).value = b.metric;
    set(3, 'UPPER(TRIM(Dashboard!$C$5))', defaultCode);
    set(4, 'Dashboard!$C$7="Năm"', false);
    set(
      5,
      `IF(D${R},IFERROR(MATCH(C${R}&"|"&B${R},Data_Nam!$A$1:$A$${yMaxRow},0),0),IFERROR(MATCH(C${R}&"|"&B${R},Data_Quy!$A$1:$A$${qMaxRow},0),0))`,
      st.row ? qTable.rows.indexOf(st.row) + 2 : 0,
    );
    set(6, `IF(E${R}=0,0,IF(D${R},INDEX(Data_Nam!$E$1:$E$${yMaxRow},E${R}),INDEX(Data_Quy!$E$1:$E$${qMaxRow},E${R})))`, st.row?.first ?? 0);
    set(7, `IF(E${R}=0,0,IF(D${R},INDEX(Data_Nam!$F$1:$F$${yMaxRow},E${R}),INDEX(Data_Quy!$F$1:$F$${qMaxRow},E${R})))`, st.row?.last ?? 0);
    set(8, 'IF(Dashboard!$C$8="Tất cả",1000,IFERROR(VALUE(Dashboard!$C$8),20))', Number(DEFAULT_N));
    set(9, `IF(E${R}=0,0,MIN(H${R},G${R}-F${R}+1,${MAXK}))`, st.count);
    set(10, `G${R}-I${R}+1`, st.row ? st.start : 1);
    for (let k = 1; k <= MAXK; k++) {
      const col = SERIES_COL + k - 1;
      const idx = `${FIRST_DATA_COL - 1}+$J$${R}+${k - 1}`;
      calc.getRow(R + 1).getCell(col).value = {
        formula: `IF(${k}>$I$${R},"",IF($D$${R},INDEX(Data_Nam!$A$1:$${yMaxCol}$1,${idx}),INDEX(Data_Quy!$A$1:$${qMaxCol}$1,${idx})))`,
        result: st.labels[k - 1] ?? '',
      } as ExcelJS.CellFormulaValue;
      const vq = `INDEX(Data_Quy!$A$1:$${qMaxCol}$${qMaxRow},$E$${R},${idx})`;
      const vy = `INDEX(Data_Nam!$A$1:$${yMaxCol}$${yMaxRow},$E$${R},${idx})`;
      const v = st.values[k - 1];
      calc.getRow(R + 2).getCell(col).value = {
        formula: `IF(${k}>$I$${R},NA(),IF($D$${R},IF(ISNUMBER(${vy}),${vy},NA()),IF(ISNUMBER(${vq}),${vq},NA())))`,
        result: v == null ? { error: '#N/A' } : v,
      } as ExcelJS.CellFormulaValue;
    }
    // tiêu đề biểu đồ
    calc.getRow(R + 3).getCell(2).value = {
      formula: `IF(E${R}=0,C${R}&": chưa có dữ liệu "&B${R}&" – thêm mã trong ứng dụng rồi xuất lại",C${R}&" · "&IF(D${R},INDEX(Data_Nam!$C$1:$C$${yMaxRow},E${R}),INDEX(Data_Quy!$C$1:$C$${qMaxRow},E${R}))&" ("&IF(D${R},INDEX(Data_Nam!$D$1:$D$${yMaxRow},E${R}),INDEX(Data_Quy!$D$1:$D$${qMaxRow},E${R}))&") · "&IF(D${R},"theo năm","theo quý"))`,
      result: st.title,
    } as ExcelJS.CellFormulaValue;
    const first = colLetter(SERIES_COL);
    definedNames.push(
      { name: `Cats${i}`, ref: `OFFSET(Calc!$${first}$${R + 1},0,0,1,MAX(1,Calc!$I$${R}))` },
      { name: `Vals${i}`, ref: `OFFSET(Calc!$${first}$${R + 2},0,0,1,MAX(1,Calc!$I$${R}))` },
    );
  });

  // Ô thông tin trên Dashboard
  const lastLabelCol = colLetter(SERIES_COL + MAXK - 1);
  const labelsRange = `Calc!$${colLetter(SERIES_COL)}$2:$${lastLabelCol}$2`;
  const valuesRange = `Calc!$${colLetter(SERIES_COL)}$3:$${lastLabelCol}$3`;
  const d0 = defaults[0];
  const setF = (addr: string, formula: string, result: unknown, style?: Partial<ExcelJS.Style>) => {
    const c = dash.getCell(addr);
    c.value = { formula, result } as ExcelJS.CellFormulaValue;
    if (style) Object.assign(c, style);
  };
  const infoFont = { size: 11, bold: true, color: { argb: C.ink } };
  setF('F5', `IFERROR(VLOOKUP(Calc!$C$1,DanhMuc!$A:$C,2,FALSE),"⚠ Mã chưa có trong file – thêm mã trong ứng dụng rồi xuất lại")`, defRec?.name ?? '', { font: infoFont });
  setF('F6', `IFERROR(VLOOKUP(Calc!$C$1,DanhMuc!$A:$C,3,FALSE),"")`, BUSINESS_TYPES[defRec?.businessType ?? 1] ?? '', { font: { ...infoFont, bold: false } });
  setF('F7', `IF(Calc!$I$1=0,"",INDEX(${labelsRange},Calc!$I$1))`, d0.labels[d0.count - 1] ?? '', { font: { ...infoFont, bold: false } });
  setF('F8', `IF(Calc!$E$1=0,"",IF(Calc!$D$1,INDEX(Data_Nam!$C:$C,Calc!$E$1),INDEX(Data_Quy!$C:$C,Calc!$E$1)))`, d0.row?.sourceName ?? '', { font: { ...infoFont, bold: false } });
  for (const a of ['F5', 'F6', 'F7', 'F8']) dash.getCell(a).alignment = { vertical: 'middle', indent: 1, shrinkToFit: true };

  // KPI
  const kpis: { col: string; col2: string; title: string; formula: string; result: unknown; fmt: string }[] = [
    {
      col: 'I',
      col2: 'J',
      title: 'Kỳ gần nhất',
      formula: `IF(Calc!$I$1=0,"",INDEX(${valuesRange},Calc!$I$1))`,
      result: d0.values[d0.count - 1] ?? '',
      fmt: VALUE_FMT,
    },
    {
      col: 'K',
      col2: 'L',
      title: 'So với kỳ trước',
      formula: `IFERROR((INDEX(${valuesRange},Calc!$I$1)-INDEX(${valuesRange},Calc!$I$1-1))/ABS(INDEX(${valuesRange},Calc!$I$1-1)),"")`,
      result: growth(d0.values, 1),
      fmt: '+0.0%;-0.0%;0.0%',
    },
    {
      col: 'M',
      col2: 'N',
      title: 'So với cùng kỳ',
      formula: `IFERROR((INDEX(${valuesRange},Calc!$I$1)-INDEX(${valuesRange},Calc!$I$1-IF(Calc!$D$1,1,4)))/ABS(INDEX(${valuesRange},Calc!$I$1-IF(Calc!$D$1,1,4))),"")`,
      result: growth(d0.values, 4),
      fmt: '+0.0%;-0.0%;0.0%',
    },
  ];
  for (const k of kpis) {
    dash.mergeCells(`${k.col}5:${k.col2}5`);
    const h = dash.getCell(`${k.col}5`);
    h.value = k.title;
    h.font = { size: 9, bold: true, color: { argb: C.sub } };
    h.alignment = { horizontal: 'center' };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brandSoft } };
    dash.mergeCells(`${k.col}6:${k.col2}8`);
    const v = dash.getCell(`${k.col}6`);
    v.value = { formula: k.formula, result: k.result } as ExcelJS.CellFormulaValue;
    v.numFmt = k.fmt;
    v.font = { size: 18, bold: true, color: { argb: C.ink } };
    v.alignment = { horizontal: 'center', vertical: 'middle' };
    v.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brandSoft } };
    if (k.col !== 'I') {
      dash.addConditionalFormatting({
        ref: `${k.col}6:${k.col2}8`,
        rules: [
          { type: 'cellIs', operator: 'greaterThan', formulae: ['0'], priority: 1, style: { font: { color: { argb: C.green }, bold: true } } },
          { type: 'cellIs', operator: 'lessThan', formulae: ['0'], priority: 2, style: { font: { color: { argb: C.red }, bold: true } } },
        ],
      });
    }
  }

  // Bảng số liệu dưới biểu đồ chính (12 kỳ gần nhất của cửa sổ)
  const TABLE_ROW = 31;
  dash.mergeCells(`B${TABLE_ROW}:N${TABLE_ROW}`);
  const th = dash.getCell(`B${TABLE_ROW}`);
  th.value = 'Bảng số liệu – 12 kỳ gần nhất (kỳ mới nhất ở cột phải; mỗi quý mới sẽ được thêm cột)';
  th.font = { bold: true, size: 11, color: { argb: C.ink } };
  const tCols = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'];
  dash.getCell(`B${TABLE_ROW + 1}`).value = 'Kỳ';
  dash.getCell(`B${TABLE_ROW + 2}`).value = 'Giá trị';
  for (const a of [`B${TABLE_ROW + 1}`, `B${TABLE_ROW + 2}`]) {
    dash.getCell(a).font = { bold: true, size: 10, color: { argb: C.sub } };
  }
  tCols.forEach((col, j) => {
    const off = 12 - j - 1; // j=11 -> kỳ cuối
    const lab = dash.getCell(`${col}${TABLE_ROW + 1}`);
    const kIdx = d0.count - off;
    lab.value = {
      formula: `IF(Calc!$I$1-${off}<1,"",INDEX(${labelsRange},Calc!$I$1-${off}))`,
      result: kIdx >= 1 ? d0.labels[kIdx - 1] : '',
    } as ExcelJS.CellFormulaValue;
    lab.font = { bold: true, size: 10, color: { argb: C.white } };
    lab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: j === 11 ? C.brand : C.head } };
    lab.alignment = { horizontal: 'center' };
    const val = dash.getCell(`${col}${TABLE_ROW + 2}`);
    val.value = {
      formula: `IF(Calc!$I$1-${off}<1,"",IFERROR(INDEX(${valuesRange},Calc!$I$1-${off}),"–"))`,
      result: kIdx >= 1 ? (d0.values[kIdx - 1] ?? '–') : '',
    } as ExcelJS.CellFormulaValue;
    val.numFmt = VALUE_FMT;
    val.alignment = { horizontal: 'center' };
    val.font = { size: 10, bold: j === 11, color: { argb: C.ink } };
    val.border = { bottom: { style: 'thin', color: { argb: C.line } } };
  });

  const MINI_ROW = 35;
  dash.mergeCells(`B${MINI_ROW}:N${MINI_ROW}`);
  const mh = dash.getCell(`B${MINI_ROW}`);
  mh.value = 'Tổng quan nhanh: EPS · Doanh thu · Lợi nhuận sau thuế (cùng mã, cùng kỳ)';
  mh.font = { bold: true, size: 11, color: { argb: C.ink } };

  // hướng dẫn
  const GUIDE_ROW = 54;
  const guide = [
    'HƯỚNG DẪN',
    '1. Gõ mã chứng khoán vào ô C5 (VD: ACB, FPT, HPG) hoặc bấm mũi tên để chọn.',
    '2. Chọn chỉ tiêu ở ô C6: EPS 4 quý, Doanh thu thuần, Lợi nhuận sau thuế, ... → biểu đồ đường tự vẽ lại.',
    '3. Ô C7 chọn xem theo Quý hoặc Năm; ô C8 chọn số kỳ hiển thị (8, 12, 20, 40, Tất cả).',
    '4. Dữ liệu nằm ở sheet Data_Quy / Data_Nam: mỗi cột là 1 kỳ, quý mới được THÊM CỘT bên phải sau mỗi mùa BCTC.',
    '5. Đơn vị: tiền tệ = tỷ đồng; EPS, BVPS = VNĐ; ROE/ROA/ROS = %. Ngân hàng: "Doanh thu" = Thu nhập lãi thuần.',
  ];
  guide.forEach((t, i) => {
    dash.mergeCells(`B${GUIDE_ROW + i}:N${GUIDE_ROW + i}`);
    const c = dash.getCell(`B${GUIDE_ROW + i}`);
    c.value = t;
    c.font = i === 0 ? { bold: true, size: 10, color: { argb: C.brand } } : { size: 10, color: { argb: C.sub } };
  });

  /* ---------------- Sheet theo từng mã ---------------- */
  if (opts.perTickerSheets) {
    for (const rec of records) writeTickerSheet(wb, rec);
  }

  const raw = Buffer.from(await wb.xlsx.writeBuffer());

  /* ---------------- Chèn chart + defined names ---------------- */
  const miniTitles = defaults.map((d) => d.title);
  return injectCharts(raw, {
    sheetIndex: 1,
    calcSheetIndex: CALC_SHEET_INDEX,
    definedNames,
    charts: [
      { ...hSpan(0, 1), row: [9, 29], block: 0, color: blocks[0].color, titleCache: miniTitles[0], state: defaults[0], big: true },
      { ...hSpan(0, 3), row: [35, 52], block: 1, color: blocks[1].color, titleCache: miniTitles[1], state: defaults[1] },
      { ...hSpan(1, 3), row: [35, 52], block: 2, color: blocks[2].color, titleCache: miniTitles[2], state: defaults[2] },
      { ...hSpan(2, 3), row: [35, 52], block: 3, color: blocks[3].color, titleCache: miniTitles[3], state: defaults[3] },
    ],
  });
}

function growth(values: (number | null)[], lag: number): number | string {
  const n = values.length;
  const a = values[n - 1];
  const b = values[n - 1 - lag];
  if (a == null || b == null || b === 0) return '';
  return (a - b) / Math.abs(b);
}

/** Luôn hiển thị giờ Việt Nam (kể cả khi server đặt ở múi giờ khác, VD UTC trên cloud) */
function fmtDate(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function styleHeaderRow(row: ExcelJS.Row, cols: number) {
  for (let i = 1; i <= cols; i++) {
    const c = row.getCell(i);
    if (c.value == null || c.value === '') continue;
    c.font = { bold: true, color: { argb: C.white }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.head } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  row.height = 20;
}

function writeDataSheet(ws: ExcelJS.Worksheet, table: DataTable, termLabel: string) {
  const header = ['Key', 'Mã CK', 'Chỉ tiêu', 'Đơn vị', 'Kỳ đầu', 'Kỳ cuối', ...table.labels];
  ws.addRow(header);
  for (const r of table.rows) {
    ws.addRow([r.key, r.code, r.sourceName, r.unit, r.first, r.last, ...r.values.map((v) => (v == null ? null : v))]);
  }
  ws.getColumn(1).width = 16;
  ws.getColumn(1).hidden = true;
  ws.getColumn(2).width = 8;
  ws.getColumn(3).width = 28;
  ws.getColumn(4).width = 9;
  ws.getColumn(5).hidden = true;
  ws.getColumn(6).hidden = true;
  for (let c = FIRST_DATA_COL; c < FIRST_DATA_COL + table.labels.length; c++) {
    const col = ws.getColumn(c);
    col.width = 11;
    col.numFmt = VALUE_FMT;
  }
  styleHeaderRow(ws.getRow(1), header.length);
  // tô đậm cột kỳ mới nhất
  if (table.labels.length) {
    const last = ws.getRow(1).getCell(FIRST_DATA_COL + table.labels.length - 1);
    last.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brand } };
  }
  // zebra theo mã
  let prev = '';
  let band = false;
  ws.eachRow((row, i) => {
    if (i === 1) return;
    const code = String(row.getCell(2).value);
    if (code !== prev) {
      band = !band;
      prev = code;
    }
    if (band) {
      for (let c = 2; c <= 4; c++) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
    }
    row.getCell(2).font = { bold: true };
  });
  ws.autoFilter = { from: { row: 1, column: 2 }, to: { row: 1, column: 4 } };
  ws.getCell('A1').note = `Dữ liệu ${termLabel.toLowerCase()} – mỗi cột là 1 kỳ, kỳ mới thêm ở bên phải`;
}

function safeSheetName(name: string, wb: ExcelJS.Workbook) {
  let n = name.replace(/[\\/?*[\]:]/g, '').slice(0, 31);
  while (wb.getWorksheet(n)) n = `${n}_`;
  return n;
}

function writeTickerSheet(wb: ExcelJS.Workbook, rec: StockRecord) {
  const ws = wb.addWorksheet(safeSheetName(rec.code, wb), { views: [{ state: 'frozen', xSplit: 2, ySplit: 0, showGridLines: false }] });
  ws.getColumn(1).width = 40;
  ws.getColumn(2).width = 10;
  const t = ws.getCell('A1');
  t.value = `${rec.code} – ${rec.name ?? ''}`;
  t.font = { size: 14, bold: true, color: { argb: C.brand } };
  const back = ws.getCell('A2');
  back.value = { text: '← Về Dashboard', hyperlink: "#'Dashboard'!A1" };
  back.font = { size: 10, color: { argb: 'FF2563EB' }, underline: true };
  ws.getCell('B2').value = 'Đơn vị gốc: triệu đồng (trừ khi ghi khác)';
  ws.getCell('B2').font = { size: 9, italic: true, color: { argb: C.sub } };

  let row = 4;
  for (const term of ['quarter', 'year'] as TermType[]) {
    const block = term === 'quarter' ? rec.quarter : rec.year;
    if (!block.periods.length) continue;
    const metrics = Object.values(block.metrics).sort((a, b) => a.order - b.order);
    const groups = [...new Set(metrics.map((m) => m.group))];
    const sec = ws.getCell(row, 1);
    sec.value = term === 'quarter' ? 'SỐ LIỆU THEO QUÝ' : 'SỐ LIỆU THEO NĂM';
    sec.font = { bold: true, size: 12, color: { argb: C.ink } };
    row += 1;
    for (const g of groups) {
      const hr = ws.getRow(row);
      hr.getCell(1).value = g;
      hr.getCell(2).value = 'Đơn vị';
      block.periods.forEach((p, i) => (hr.getCell(3 + i).value = p.label));
      styleHeaderRow(hr, 2 + block.periods.length);
      hr.getCell(1).alignment = { horizontal: 'left', indent: 1 };
      row++;
      for (const m of metrics.filter((x) => x.group === g)) {
        const r = ws.getRow(row);
        r.getCell(1).value = m.name;
        r.getCell(2).value = m.unit || 'Tr.đ';
        r.getCell(2).font = { size: 9, color: { argb: C.sub } };
        block.periods.forEach((p, i) => {
          const c = r.getCell(3 + i);
          c.value = m.values[p.key] ?? null;
          c.numFmt = VALUE_FMT;
        });
        row++;
      }
      row++;
    }
    row++;
  }
  const maxPeriods = Math.max(rec.quarter.periods.length, rec.year.periods.length);
  for (let i = 0; i < maxPeriods; i++) ws.getColumn(3 + i).width = 12;
}

/* ------------------------------------------------------------------ */
/*                       DrawingML chart injection                      */
/* ------------------------------------------------------------------ */
/** Độ rộng cột Dashboard: A lề, B nhãn, C..N 12 cột đều nhau, O lề */
const DASH_WIDTHS = [2, 16, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 2];
const colPx = (w: number) => Math.trunc(w * 7 + 5);
const EMU_PER_PX = 9525;

/** Chia vùng B..N thành `parts` phần bằng nhau, trả về toạ độ (cột + offset EMU) của phần thứ `i` */
function hSpan(i: number, parts: number): { from: [number, number]; to: [number, number] } {
  const startCol = 1;
  const endCol = 14; // O (exclusive)
  const widths = DASH_WIDTHS.map(colPx);
  const total = widths.slice(startCol, endCol).reduce((a, b) => a + b, 0);
  const locate = (x: number): [number, number] => {
    let col = startCol;
    let acc = 0;
    while (col < endCol && acc + widths[col] <= x) acc += widths[col++];
    return [col, Math.round((x - acc) * EMU_PER_PX)];
  };
  const gap = i > 0 ? 6 : 0;
  return { from: locate((total * i) / parts + gap), to: locate((total * (i + 1)) / parts) };
}

interface ChartSpec {
  from: [number, number]; // [col, colOffEMU] 0-based
  to: [number, number];
  row: [number, number]; // [fromRow, toRow] 0-based
  block: number;
  color: string;
  titleCache: string;
  state: BlockState;
  big?: boolean;
}

async function injectCharts(
  buf: Buffer,
  o: { sheetIndex: number; calcSheetIndex: number; definedNames: { name: string; ref: string }[]; charts: ChartSpec[] },
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  const sheetPath = `xl/worksheets/sheet${o.sheetIndex}.xml`;
  let sheetXml = await zip.file(sheetPath)!.async('string');

  // 1) defined names (cấp sheet Calc) cho dải dữ liệu động
  let wbXml = await zip.file('xl/workbook.xml')!.async('string');
  const names = o.definedNames
    .map((d) => `<definedName name="${d.name}" localSheetId="${o.calcSheetIndex}">${xmlEsc(d.ref)}</definedName>`)
    .join('');
  if (wbXml.includes('<definedNames>')) wbXml = wbXml.replace('<definedNames>', `<definedNames>${names}`);
  else if (wbXml.includes('<definedNames/>')) wbXml = wbXml.replace('<definedNames/>', `<definedNames>${names}</definedNames>`);
  else wbXml = wbXml.replace('</sheets>', `</sheets><definedNames>${names}</definedNames>`);
  zip.file('xl/workbook.xml', wbXml);

  // 2) chart parts
  const existingCharts = Object.keys(zip.files).filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f)).length;
  const drawingN = Object.keys(zip.files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f)).length + 1;
  const anchors: string[] = [];
  const drawingRels: string[] = [];
  const ctOverrides: string[] = [];
  o.charts.forEach((c, i) => {
    const n = existingCharts + i + 1;
    zip.file(`xl/charts/chart${n}.xml`, lineChartXml(c));
    drawingRels.push(
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${n}.xml"/>`,
    );
    ctOverrides.push(`<Override PartName="/xl/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
    anchors.push(`<xdr:twoCellAnchor editAs="oneCell">
<xdr:from><xdr:col>${c.from[0]}</xdr:col><xdr:colOff>${c.from[1]}</xdr:colOff><xdr:row>${c.row[0]}</xdr:row><xdr:rowOff>60000</xdr:rowOff></xdr:from>
<xdr:to><xdr:col>${c.to[0]}</xdr:col><xdr:colOff>${c.to[1]}</xdr:colOff><xdr:row>${c.row[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></xdr:cNvGraphicFramePr></xdr:nvGraphicFramePr>
<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${i + 1}"/></a:graphicData></a:graphic>
</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`);
  });
  zip.file(
    `xl/drawings/drawing${drawingN}.xml`,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors.join('')}</xdr:wsDr>`,
  );
  zip.file(
    `xl/drawings/_rels/drawing${drawingN}.xml.rels`,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRels.join('')}</Relationships>`,
  );
  ctOverrides.push(`<Override PartName="/xl/drawings/drawing${drawingN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
  let ct = await zip.file('[Content_Types].xml')!.async('string');
  ct = ct.replace('</Types>', `${ctOverrides.join('')}</Types>`);
  zip.file('[Content_Types].xml', ct);

  // 3) sheet rels + thẻ <drawing>
  const relsPath = `xl/worksheets/_rels/sheet${o.sheetIndex}.xml.rels`;
  const relId = 'rIdDrawingCharts';
  const relXml = `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingN}.xml"/>`;
  const relFile = zip.file(relsPath);
  if (relFile) {
    const rels = await relFile.async('string');
    zip.file(relsPath, rels.replace('</Relationships>', `${relXml}</Relationships>`));
  } else {
    zip.file(
      relsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relXml}</Relationships>`,
    );
  }
  if (!/xmlns:r=/.test(sheetXml.slice(0, 600))) {
    sheetXml = sheetXml.replace('<worksheet ', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  }
  const drawingTag = `<drawing r:id="${relId}"/>`;
  const after = ['<legacyDrawing', '<legacyDrawingHF', '<picture', '<oleObjects', '<controls', '<webPublishItems', '<tableParts', '<extLst', '</worksheet>'];
  let pos = -1;
  for (const t of after) {
    const p = sheetXml.indexOf(t);
    if (p >= 0 && (pos < 0 || p < pos)) pos = p;
  }
  sheetXml = sheetXml.slice(0, pos) + drawingTag + sheetXml.slice(pos);
  zip.file(sheetPath, sheetXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

function txPr(size: number, color: string, bold = false, rot?: number) {
  return `<c:txPr><a:bodyPr${rot != null ? ` rot="${rot}" vert="horz"` : ''}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="vi-VN"/></a:p></c:txPr>`;
}

function strCache(values: string[]) {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values
    .map((v, i) => `<c:pt idx="${i}"><c:v>${xmlEsc(v)}</c:v></c:pt>`)
    .join('')}</c:strCache>`;
}

function numCache(values: (number | null)[]) {
  return `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${values
    .map((v, i) => (v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`))
    .join('')}</c:numCache>`;
}

function lineChartXml(c: ChartSpec): string {
  const R = 1 + c.block * 4;
  const titleRef = `Calc!$B$${R + 3}`;
  const catRef = `Calc!Cats${c.block}`;
  const valRef = `Calc!Vals${c.block}`;
  const labels = c.state.labels.length ? c.state.labels : [''];
  const values = c.state.values.length ? c.state.values : [null];
  const cat = `<c:cat><c:strRef><c:f>${catRef}</c:f>${strCache(labels)}</c:strRef></c:cat>`;
  const val = `<c:val><c:numRef><c:f>${valRef}</c:f>${numCache(values)}</c:numRef></c:val>`;
  const serTx = `<c:tx><c:strRef><c:f>${titleRef}</c:f>${strCache([c.titleCache])}</c:strRef></c:tx>`;
  const lineW = c.big ? 34925 : 25400;
  const markerSize = c.big ? 6 : 4;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:date1904 val="0"/><c:lang val="vi-VN"/><c:roundedCorners val="0"/>
<c:chart>
<c:title><c:tx><c:strRef><c:f>${titleRef}</c:f>${strCache([c.titleCache])}</c:strRef></c:tx><c:overlay val="0"/>${txPr(c.big ? 1400 : 1050, '0F172A', true)}</c:title>
<c:autoTitleDeleted val="0"/>
<c:plotArea><c:layout/>
<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>
<c:ser><c:idx val="1"/><c:order val="1"/>${serTx}
<c:spPr><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="${c.color}"><a:alpha val="${c.big ? 28000 : 22000}"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="${c.color}"><a:alpha val="1000"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:ln><a:noFill/></a:ln></c:spPr>
${cat}${val}</c:ser>
<c:axId val="50010"/><c:axId val="50020"/></c:areaChart>
<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>
<c:ser><c:idx val="0"/><c:order val="0"/>${serTx}
<c:spPr><a:ln w="${lineW}" cap="rnd"><a:solidFill><a:srgbClr val="${c.color}"/></a:solidFill><a:round/></a:ln></c:spPr>
<c:marker><c:symbol val="circle"/><c:size val="${markerSize}"/><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="${c.color}"/></a:solidFill></a:ln></c:spPr></c:marker>
${cat}${val}<c:smooth val="0"/></c:ser>
<c:marker val="1"/><c:axId val="50010"/><c:axId val="50020"/></c:lineChart>
<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>${txPr(c.big ? 900 : 750, '64748B', false, -2700000)}<c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>
<c:valAx><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill><a:prstDash val="dash"/></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txPr(c.big ? 900 : 750, '64748B')}<c:crossAx val="50010"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>
<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>
</c:plotArea>
<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/>
</c:chart>
<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr>
<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="vi-VN"/></a:p></c:txPr>
</c:chartSpace>`;
}
