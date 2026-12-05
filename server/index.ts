/** REST API cho ứng dụng React + phục vụ bản build (dist/) khi chạy production */
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import type { MetricKey, Settings, TermType, TickerInfo } from '../shared/types.ts';
import { buildView, periodLabel } from '../shared/metrics.ts';
import { DATA_DIR, ROOT, SEED, store, VN30 } from './store.ts';
import { cancelJob, ensureFresh, getJob, getQuote, startBulkSync, syncStock, client } from './sync.ts';
import { buildWorkbook } from './excel.ts';
import { applySchedule, exportExcelToDisk, getQuotes, MAX_TICKER_SHEETS, runWatchlistUpdate, scheduleInfo } from './scheduler.ts';
import { ensureLogo, hasLocalLogo, LOGOS_DIR } from './logos.ts';
import { HttpError, isValidCode, normalizeCode } from './errors.ts';
import cron from 'node-cron';
import { METRIC_MAP } from '../shared/metrics.ts';

const PORT = Number(process.env.PORT ?? 8787);
const seed = SEED;

const app = express();
app.disable('x-powered-by');
app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: '1mb' }));

/**
 * Bảo vệ khi deploy lên server: đặt biến môi trường BASIC_AUTH="user:matkhau"
 * để yêu cầu đăng nhập cho toàn bộ web + API. Chạy local không đặt thì bỏ qua.
 */
const BASIC_AUTH = process.env.BASIC_AUTH;
if (BASIC_AUTH) {
  const expected = `Basic ${Buffer.from(BASIC_AUTH).toString('base64')}`;
  app.use((req, res, next) => {
    if (req.headers.authorization === expected) return next();
    res.setHeader('WWW-Authenticate', 'Basic realm="BCTC Chart"');
    res.status(401).send('Cần đăng nhập');
  });
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const codeOf = (req: Request) => normalizeCode(req.params.code);

/** Cache JSON của /api/tickers theo store.version để 1.521 mã trả về trong < 1ms */
let tickersCache: { version: number; etag: string; json: string } | undefined;

/** Danh sách mã (gợi ý tìm kiếm): đầy đủ 3 sàn HOSE/HNX/UPCoM/VN30 + trạng thái đồng bộ */
app.get(
  '/api/tickers',
  wrap(async (req, res) => {
    const ver = store.getVersion();
    if (!tickersCache || tickersCache.version !== ver) {
      const map = new Map<string, TickerInfo>();
      for (const s of seed) {
        map.set(s.code, {
          code: s.code,
          name: s.name,
          groups: [...s.groups],
          synced: false,
          logo: hasLocalLogo(s.code),
        });
      }
      for (const c of VN30) {
        const t = map.get(c) ?? { code: c, groups: [], synced: false, logo: hasLocalLogo(c) };
        if (!t.groups.includes('VN30')) t.groups.push('VN30');
        map.set(c, t);
      }
      for (const [c, sum] of store.getSummaries()) {
        const t = map.get(c) ?? { code: c, groups: [], synced: false, logo: hasLocalLogo(c) };
        t.synced = true;
        if (sum.name) t.name = sum.name;
        t.lastSyncAt = sum.lastSyncAt;
        t.latestPeriod = sum.latestPeriod;
        t.logo = hasLocalLogo(c);
        map.set(c, t);
      }
      const list = [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
      const json = JSON.stringify(list);
      tickersCache = { version: ver, etag: `W/"tickers-${ver}-${json.length}"`, json };
    }
    res.setHeader('ETag', tickersCache.etag);
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    if (req.headers['if-none-match'] === tickersCache.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.send(tickersCache.json);
  }),
);

/** Dữ liệu 1 mã (tự tải từ Vietstock nếu chưa có) */
app.get(
  '/api/stocks/:code',
  wrap(async (req, res) => {
    const code = codeOf(req);
    const term = (req.query.term === 'year' ? 'year' : 'quarter') as TermType;
    // fresh=1: mỗi lần vào trang đều lấy số liệu mới nhất từ Vietstock (bỏ qua nếu vừa lấy < 60 giây)
    if (req.query.fresh === '1' || req.query.refresh === '1') {
      const r = req.query.refresh === '1' ? await syncStock(code) : await ensureFresh(code);
      res.json({ ...buildView(r.record, term), justAdded: r.addedQuarters });
      return;
    }
    let rec = await store.getStock(code);
    if (!rec) rec = (await syncStock(code)).record;
    res.json(buildView(rec, term));
  }),
);

/** Giá hiện tại (cache 15 giây trong giờ giao dịch, 10 phút ngoài giờ) */
app.get(
  '/api/quote/:code',
  wrap(async (req, res) => res.json(await getQuote(codeOf(req)))),
);

/** Logo doanh nghiệp: lấy từ public/assets/logos/{CODE}.png, nếu chưa có sẽ tự tải từ Vietstock & lưu vào assets */
app.get(
  '/api/logo/:code',
  wrap(async (req, res) => {
    const file = await ensureLogo(codeOf(req));
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.sendFile(file);
  }),
);

/** Đồng bộ 1 mã ngay lập tức */
app.post(
  '/api/stocks/:code/sync',
  wrap(async (req, res) => {
    const r = await syncStock(codeOf(req), { full: req.query.full === '1' });
    res.json({
      code: r.record.code,
      full: r.full,
      addedQuarters: r.addedQuarters.map(periodLabel),
      addedYears: r.addedYears,
      lastSyncAt: r.record.lastSyncAt,
    });
  }),
);

/** Cài đặt + danh mục theo dõi */
app.get(
  '/api/settings',
  wrap(async (_req, res) => res.json({ ...(await store.getSettings()), schedule: scheduleInfo() })),
);
app.put(
  '/api/settings',
  wrap(async (req, res) => {
    const s = await store.saveSettings(validateSettings(req.body ?? {}));
    client.delayMs = s.requestDelayMs;
    await applySchedule();
    res.json({ ...s, schedule: scheduleInfo() });
  }),
);

/** Cập nhật cả danh mục (chạy nền) */
app.post(
  '/api/sync/watchlist',
  wrap(async (_req, res) => res.json(await runWatchlistUpdate('manual'))),
);
app.post(
  '/api/sync/codes',
  wrap(async (req, res) => {
    const codes: string[] = (req.body?.codes ?? []).map((c: string) => String(c).toUpperCase().trim()).filter(Boolean);
    res.json(startBulkSync(codes, 'all'));
  }),
);
app.get('/api/sync/status', (req, res) => {
  res.json(getJob(req.query.id ? String(req.query.id) : undefined) ?? null);
});
app.post('/api/sync/:id/cancel', (req, res) => {
  cancelJob(String(req.params.id));
  res.json({ ok: true });
});
app.get(
  '/api/log',
  wrap(async (_req, res) => res.json(await store.getLog())),
);

/** Tải file Excel (biểu đồ động) */
app.get(
  '/api/export/excel',
  wrap(async (req, res) => {
    const settings = await store.getSettings();
    const codes = [
      ...new Set(
        (req.query.codes ? String(req.query.codes).split(',') : settings.watchlist)
          .map((c) => c.toUpperCase().trim())
          .filter(isValidCode),
      ),
    ].slice(0, 2500);
    // Ít mã (≤5): lấy số liệu + giá mới nhất ngay. Danh mục lớn: dùng dữ liệu đã lưu (lịch tự động giữ mới)
    // và giá trong cache để file tải về ngay, không phải chờ hàng trăm request tới Vietstock.
    const small = codes.length <= 5;
    if (small) for (const c of codes) await ensureFresh(c).catch(() => undefined);
    const recs = (await Promise.all(codes.map((c) => store.getStock(c)))).filter((r) => !!r);
    if (!recs.length) throw new HttpError(404, 'Không có dữ liệu cho các mã yêu cầu');
    const quotes = await getQuotes(
      recs.map((r) => r.code),
      { network: small },
    );
    const perTicker =
      (req.query.perTicker != null ? req.query.perTicker === '1' : settings.excelPerTickerSheets) && recs.length <= MAX_TICKER_SHEETS;
    const metric: MetricKey = String(req.query.metric ?? '') in METRIC_MAP ? (req.query.metric as MetricKey) : 'eps';
    const buf = await buildWorkbook(recs, {
      perTickerSheets: perTicker,
      defaultCode: isValidCode(req.query.focus) ? String(req.query.focus).toUpperCase() : recs[0].code,
      defaultMetric: metric,
      quotes,
    });
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const name = `BCTC_${recs.length === 1 ? recs[0].code : 'DanhMuc'}_${stamp}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(buf);
  }),
);

/** Ghi file Excel ra đĩa (đường dẫn trong cài đặt) */
app.post(
  '/api/export/excel/disk',
  wrap(async (_req, res) => res.json(await exportExcelToDisk())),
);

/** Phục vụ thư mục logo (cache dài hạn 30 ngày) + bản build dist/ (assets băm tên cache 1 năm immutable) */
app.use('/assets/logos', express.static(LOGOS_DIR, { maxAge: '30d', immutable: true }));
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '365d', immutable: true }));
  app.use(express.static(dist, { maxAge: 0 }));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : err.name === 'TimeoutError' ? 504 : 500;
  const message = err.name === 'TimeoutError' ? 'Vietstock phản hồi quá chậm, thử lại sau' : err.message;
  if (status >= 500) console.error('[api]', req.method, req.path, message);
  res.status(status).json({ error: message });
});

/** Kiểm tra dữ liệu cài đặt gửi lên (tránh lịch chạy sai, ghi file ra ngoài thư mục dữ liệu, spam Vietstock) */
function validateSettings(body: Record<string, unknown>): Partial<Settings> {
  const patch: Partial<Settings> = {};
  if ('autoUpdate' in body) patch.autoUpdate = Boolean(body.autoUpdate);
  if ('excelPerTickerSheets' in body) patch.excelPerTickerSheets = Boolean(body.excelPerTickerSheets);
  if ('cron' in body) {
    const c = String(body.cron ?? '').trim();
    if (!cron.validate(c)) throw new HttpError(400, `Lịch chạy (cron) không hợp lệ: "${c}"`);
    if (/^\*\s|^\*\/[1-4]\s/.test(c)) throw new HttpError(400, 'Lịch chạy quá dày – tối thiểu 5 phút/lần');
    patch.cron = c;
  }
  if ('requestDelayMs' in body) {
    const n = Number(body.requestDelayMs);
    patch.requestDelayMs = Number.isFinite(n) ? Math.min(5000, Math.max(150, Math.round(n))) : 350;
  }
  if ('watchlist' in body) {
    if (!Array.isArray(body.watchlist)) throw new HttpError(400, 'Danh mục phải là mảng mã');
    patch.watchlist = [...new Set(body.watchlist.map((c) => String(c).toUpperCase().trim()).filter(isValidCode))].slice(0, 2500);
  }
  if ('excelPath' in body) {
    const p = path.resolve(String(body.excelPath ?? ''));
    const allowAny = process.env.ALLOW_ANY_EXCEL_PATH === '1';
    if (!p.toLowerCase().endsWith('.xlsx')) throw new HttpError(400, 'Đường dẫn file Excel phải kết thúc bằng .xlsx');
    if (!allowAny && !p.startsWith(DATA_DIR + path.sep))
      throw new HttpError(400, `File Excel phải nằm trong thư mục dữ liệu: ${DATA_DIR}`);
    patch.excelPath = p;
  }
  return patch;
}

await store.init();
client.delayMs = (await store.getSettings()).requestDelayMs;
await applySchedule();
app.listen(PORT, () => console.log(`[server] API chạy tại http://localhost:${PORT}`));
