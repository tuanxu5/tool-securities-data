/** REST API cho ứng dụng React + phục vụ bản build (dist/) khi chạy production */
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { MetricKey, TermType, TickerInfo } from '../shared/types.ts';
import { buildView, periodLabel } from '../shared/metrics.ts';
import { ROOT, SEED, store, VN30 } from './store.ts';
import { cancelJob, ensureFresh, getJob, getQuote, startBulkSync, syncStock, client } from './sync.ts';
import { buildWorkbook } from './excel.ts';
import { applySchedule, exportExcelToDisk, getQuotes, MAX_TICKER_SHEETS, runWatchlistUpdate, scheduleInfo } from './scheduler.ts';
import { ensureLogo, LOGOS_DIR } from './logos.ts';

const PORT = Number(process.env.PORT ?? 8787);
const seed = SEED;

const app = express();
app.use(express.json({ limit: '1mb' }));

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const codeOf = (req: Request) => String(req.params.code ?? '').toUpperCase().trim();

/** Danh sách mã (gợi ý tìm kiếm): seed HOSE/VN30 + các mã đã có dữ liệu */
app.get(
  '/api/tickers',
  wrap(async (_req, res) => {
    const codes = await store.listStockCodes();
    const map = new Map<string, TickerInfo>();
    for (const s of seed) map.set(s.code, { code: s.code, groups: s.groups, synced: false });
    for (const c of VN30) {
      const t = map.get(c) ?? { code: c, groups: [], synced: false };
      if (!t.groups.includes('VN30')) t.groups.push('VN30');
      map.set(c, t);
    }
    for (const c of codes) {
      const rec = await store.getStock(c);
      const t = map.get(c) ?? { code: c, groups: [], synced: false };
      t.synced = true;
      t.name = rec?.name;
      t.lastSyncAt = rec?.lastSyncAt;
      const last = rec?.quarter.periods.at(-1)?.key;
      t.latestPeriod = last ? periodLabel(last) : undefined;
      map.set(c, t);
    }
    res.json([...map.values()].sort((a, b) => a.code.localeCompare(b.code)));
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
    const body = req.body ?? {};
    const allowed = ['autoUpdate', 'cron', 'excelPath', 'excelPerTickerSheets', 'watchlist', 'requestDelayMs'] as const;
    const patch = Object.fromEntries(Object.entries(body).filter(([k]) => (allowed as readonly string[]).includes(k)));
    const s = await store.saveSettings(patch);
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
    const codes = req.query.codes
      ? String(req.query.codes)
          .split(',')
          .map((c) => c.toUpperCase().trim())
          .filter(Boolean)
      : settings.watchlist;
    // lấy mới nhất trước khi xuất: 1 mã -> luôn làm mới (TTL 60s); nhiều mã -> làm mới nếu cũ hơn 30 phút
    // (danh mục lớn: lịch tự động đã giữ dữ liệu mới, mã chưa từng tải thì bỏ qua để không chờ lâu)
    const ttl = codes.length === 1 ? undefined : codes.length <= 30 ? 30 * 60_000 : 2 * 3600_000;
    for (const c of codes) {
      if (codes.length > 30 && !(await store.getStock(c))) continue;
      await ensureFresh(c, ttl).catch(() => undefined);
    }
    const recs = (await Promise.all(codes.map((c) => store.getStock(c)))).filter((r) => !!r);
    const quotes = await getQuotes(recs.map((r) => r.code));
    if (!recs.length) throw new Error('Không có dữ liệu để xuất');
    const perTicker =
      (req.query.perTicker != null ? req.query.perTicker === '1' : settings.excelPerTickerSheets) && recs.length <= MAX_TICKER_SHEETS;
    const metric = (req.query.metric as MetricKey) || 'eps';
    const buf = await buildWorkbook(recs, {
      perTickerSheets: perTicker,
      defaultCode: String(req.query.focus ?? codes[0]).toUpperCase(),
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

/** Phục vụ thư mục logo (kể cả logo mới tải runtime sau khi build) + bản build dist/ */
app.use('/assets/logos', express.static(LOGOS_DIR, { maxAge: '7d' }));
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[api]', err.message);
  res.status(500).json({ error: err.message });
});

await store.init();
client.delayMs = (await store.getSettings()).requestDelayMs;
await applySchedule();
app.listen(PORT, () => console.log(`[server] API chạy tại http://localhost:${PORT}`));
