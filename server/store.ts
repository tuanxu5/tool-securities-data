/** Lưu trữ dữ liệu dạng file JSON (mỗi mã 1 file) trong thư mục data/ */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type { Settings, StockRecord, UpdateLogEntry } from '../shared/types.ts';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const STOCK_DIR = path.join(DATA_DIR, 'stocks');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LOG_FILE = path.join(DATA_DIR, 'update-log.json');

export const VN30 = [
  'ACB', 'BID', 'BSR', 'CTG', 'FPT', 'GAS', 'GVR', 'HDB', 'HPG', 'LPB', 'MBB', 'MSN', 'MWG', 'PLX', 'SAB',
  'SHB', 'SSB', 'SSI', 'STB', 'TCB', 'TPB', 'VCB', 'VHM', 'VIB', 'VIC', 'VJC', 'VNM', 'VPB', 'VPL', 'VRE',
];

/** Danh sách mã lấy từ file HOSE_FINANCE / VN30_FINANCE (255 mã HOSE + VN30) */
export const SEED: { code: string; groups: string[] }[] = JSON.parse(
  fsSync.readFileSync(path.join(import.meta.dirname, 'seed-tickers.json'), 'utf8'),
);
export const ALL_SEED_CODES = SEED.map((s) => s.code);

const DEFAULT_SETTINGS: Settings = {
  autoUpdate: true,
  cron: '*/30 7-22 * * *',
  excelPath: path.join(DATA_DIR, 'exports', 'BaoCaoTaiChinh.xlsx'),
  excelPerTickerSheets: true,
  watchlist: ALL_SEED_CODES,
  requestDelayMs: 350,
};

async function ensureDirs() {
  await fs.mkdir(STOCK_DIR, { recursive: true });
  await fs.mkdir(path.join(DATA_DIR, 'exports'), { recursive: true });
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Ghi an toàn: ghi file tạm rồi rename (tránh hỏng file khi đang ghi) */
export async function writeFileAtomic(file: string, data: string | Buffer) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

const cache = new Map<string, StockRecord>();

export const store = {
  async init() {
    await ensureDirs();
  },

  async getStock(code: string): Promise<StockRecord | undefined> {
    code = code.toUpperCase();
    if (cache.has(code)) return cache.get(code);
    const rec = await readJson<StockRecord | undefined>(path.join(STOCK_DIR, `${code}.json`), undefined);
    if (rec) cache.set(code, rec);
    return rec;
  },

  async saveStock(rec: StockRecord) {
    cache.set(rec.code, rec);
    await writeFileAtomic(path.join(STOCK_DIR, `${rec.code}.json`), JSON.stringify(rec));
  },

  async listStockCodes(): Promise<string[]> {
    await ensureDirs();
    const files = await fs.readdir(STOCK_DIR);
    return files.filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
  },

  async getSettings(): Promise<Settings> {
    const s = await readJson<Partial<Settings>>(SETTINGS_FILE, {});
    return { ...DEFAULT_SETTINGS, ...s };
  },

  async saveSettings(patch: Partial<Settings>): Promise<Settings> {
    const next = { ...(await this.getSettings()), ...patch };
    next.watchlist = [...new Set(next.watchlist.map((c) => c.toUpperCase().trim()).filter((c) => /^[A-Z0-9]{2,12}$/.test(c)))];
    await writeFileAtomic(SETTINGS_FILE, JSON.stringify(next, null, 2));
    return next;
  },

  async getLog(): Promise<UpdateLogEntry[]> {
    return readJson<UpdateLogEntry[]>(LOG_FILE, []);
  },

  async appendLog(entry: UpdateLogEntry) {
    const log = await this.getLog();
    log.unshift(entry);
    await writeFileAtomic(LOG_FILE, JSON.stringify(log.slice(0, 200), null, 2));
  },
};
