/** Lưu trữ dữ liệu dạng file JSON (mỗi mã 1 file) trong thư mục data/ + chỉ mục tóm tắt tốc độ cao */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type { Settings, StockRecord, UpdateLogEntry } from '../shared/types.ts';
import { periodLabel } from '../shared/metrics.ts';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const STOCK_DIR = path.join(DATA_DIR, 'stocks');
const SUMMARIES_FILE = path.join(DATA_DIR, 'summaries.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LOG_FILE = path.join(DATA_DIR, 'update-log.json');

export const VN30 = [
  'ACB', 'BID', 'BSR', 'CTG', 'FPT', 'GAS', 'GVR', 'HDB', 'HPG', 'LPB', 'MBB', 'MSN', 'MWG', 'PLX', 'SAB',
  'SHB', 'SSB', 'SSI', 'STB', 'TCB', 'TPB', 'VCB', 'VHM', 'VIB', 'VIC', 'VJC', 'VNM', 'VPB', 'VPL', 'VRE',
];
export const VN30_SET = new Set(VN30);

/** Danh sách đầy đủ 3 sàn HOSE + HNX + UPCoM + VN30 (~1.521 mã) */
export interface SeedTicker {
  code: string;
  name?: string;
  groups: string[];
}
export const SEED: SeedTicker[] = JSON.parse(
  fsSync.readFileSync(path.join(import.meta.dirname, 'seed-tickers.json'), 'utf8'),
);
export const SEED_MAP = new Map(SEED.map((s) => [s.code, s]));
export const ALL_SEED_CODES = SEED.map((s) => s.code);

const DEFAULT_SETTINGS: Settings = {
  autoUpdate: true,
  cron: '*/30 7-22 * * *',
  excelPath: path.join(DATA_DIR, 'exports', 'BaoCaoTaiChinh.xlsx'),
  excelPerTickerSheets: true,
  requestDelayMs: 300,
};

function sanitizeSettings(raw: Partial<Settings> & Record<string, unknown>): Settings {
  return {
    autoUpdate: typeof raw.autoUpdate === 'boolean' ? raw.autoUpdate : DEFAULT_SETTINGS.autoUpdate,
    cron: typeof raw.cron === 'string' && raw.cron.trim() ? raw.cron.trim() : DEFAULT_SETTINGS.cron,
    excelPath: typeof raw.excelPath === 'string' && raw.excelPath.trim() ? raw.excelPath.trim() : DEFAULT_SETTINGS.excelPath,
    excelPerTickerSheets:
      typeof raw.excelPerTickerSheets === 'boolean' ? raw.excelPerTickerSheets : DEFAULT_SETTINGS.excelPerTickerSheets,
    requestDelayMs:
      typeof raw.requestDelayMs === 'number' && Number.isFinite(raw.requestDelayMs)
        ? raw.requestDelayMs
        : DEFAULT_SETTINGS.requestDelayMs,
  };
}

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
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export interface StockSummary {
  name?: string;
  lastSyncAt?: string;
  latestPeriod?: string;
}

const MAX_RECORD_CACHE = 300;
const cache = new Map<string, StockRecord>();
const summaries = new Map<string, StockSummary>();
let version = 1;
let summaryTimer: NodeJS.Timeout | undefined;

function putCache(code: string, rec: StockRecord) {
  if (cache.has(code)) cache.delete(code);
  cache.set(code, rec);
  if (cache.size > MAX_RECORD_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

function setSummary(rec: StockRecord) {
  const last = rec.quarter.periods.at(-1)?.key;
  summaries.set(rec.code, {
    name: rec.name,
    lastSyncAt: rec.lastSyncAt,
    latestPeriod: last ? periodLabel(last) : undefined,
  });
  version++;
}

function flushSummariesSoon() {
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => {
    const obj = Object.fromEntries(summaries.entries());
    void writeFileAtomic(SUMMARIES_FILE, JSON.stringify(obj)).catch(() => undefined);
  }, 1500);
}

export const store = {
  async init() {
    await ensureDirs();
    const saved = await readJson<Record<string, StockSummary>>(SUMMARIES_FILE, {});
    const files = (await fs.readdir(STOCK_DIR)).filter((f) => f.endsWith('.json'));
    const diskCodes = new Set(files.map((f) => f.slice(0, -5)));

    for (const [c, sum] of Object.entries(saved)) {
      if (diskCodes.has(c)) summaries.set(c, sum);
    }

    // Chỉ đọc các file mới chưa có trong summaries.json (đọc song song theo cụm 32 file)
    const missing = [...diskCodes].filter((c) => !summaries.has(c));
    for (let i = 0; i < missing.length; i += 32) {
      const batch = missing.slice(i, i + 32);
      const recs = await Promise.all(batch.map((c) => readJson<StockRecord | undefined>(path.join(STOCK_DIR, `${c}.json`), undefined)));
      for (const rec of recs) if (rec?.code) setSummary(rec);
    }
    if (missing.length || Object.keys(saved).length !== summaries.size) {
      flushSummariesSoon();
    }
    // Tự động chuẩn hoá settings.json trên đĩa nếu còn trường cấu hình cũ
    const rawSettings = await readJson<Record<string, unknown> | null>(SETTINGS_FILE, null);
    if (rawSettings && Object.keys(rawSettings).some((k) => !(k in DEFAULT_SETTINGS))) {
      await writeFileAtomic(SETTINGS_FILE, JSON.stringify(sanitizeSettings(rawSettings), null, 2));
    }
    version++;
  },

  getVersion() {
    return version;
  },

  getSummaries() {
    return summaries;
  },

  async getStock(code: string): Promise<StockRecord | undefined> {
    code = code.toUpperCase();
    const hit = cache.get(code);
    if (hit) {
      putCache(code, hit);
      return hit;
    }
    const rec = await readJson<StockRecord | undefined>(path.join(STOCK_DIR, `${code}.json`), undefined);
    if (rec) {
      putCache(code, rec);
      if (!summaries.has(code)) {
        setSummary(rec);
        flushSummariesSoon();
      }
    }
    return rec;
  },

  async saveStock(rec: StockRecord) {
    putCache(rec.code, rec);
    setSummary(rec);
    await writeFileAtomic(path.join(STOCK_DIR, `${rec.code}.json`), JSON.stringify(rec));
    flushSummariesSoon();
  },

  async listStockCodes(): Promise<string[]> {
    if (summaries.size > 0) return [...summaries.keys()].sort();
    await ensureDirs();
    const files = await fs.readdir(STOCK_DIR);
    return files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  },

  async getSettings(): Promise<Settings> {
    const raw = await readJson<Partial<Settings> & Record<string, unknown>>(SETTINGS_FILE, {});
    return sanitizeSettings(raw);
  },

  async saveSettings(patch: Partial<Settings>): Promise<Settings> {
    const next = sanitizeSettings({ ...(await this.getSettings()), ...patch });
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
