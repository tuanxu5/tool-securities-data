import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { MetricKey, TermType } from '@shared/types.ts';
import { METRIC_MAP, METRICS, periodLabel } from '@shared/metrics.ts';
import { api } from './lib/api.ts';
import { cx } from './lib/format.ts';
import { preparePoints, type ChartPoint, type RangeOpt } from './lib/series.ts';
import { invalidateStock, useLiveStock, useQuery, useSyncJob } from './hooks/useApi.ts';
import { TopBar } from './components/TopBar.tsx';
import { Watchlist } from './components/Watchlist.tsx';
import { StockHeader } from './components/StockHeader.tsx';
import { Controls } from './components/Controls.tsx';
import { KpiCard } from './components/KpiCard.tsx';
import { MetricChart } from './components/MetricChart.tsx';
import { DataTable } from './components/DataTable.tsx';
import { DashboardSkeleton } from './components/Skeleton.tsx';
import { useToast } from './components/Toast.tsx';

const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer.tsx').then((m) => ({ default: m.SettingsDrawer })),
);

const EMPTY_TICKERS: never[] = [];
const EMPTY_WATCHLIST: string[] = [];

interface Prefs {
  code: string;
  term: TermType;
  range: RangeOpt;
  metrics: MetricKey[];
}

const PREF_KEY = 'bctc-chart:prefs';
function loadPrefs(): Prefs {
  const def: Prefs = { code: 'ACB', term: 'quarter', range: 20, metrics: ['eps', 'revenue', 'profit'] };
  try {
    const hash = decodeURIComponent(location.hash.slice(1)).toUpperCase();
    const saved = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') } as Prefs;
    saved.metrics = saved.metrics.filter((m) => METRICS.some((x) => x.key === m));
    if (!saved.metrics.length) saved.metrics = def.metrics;
    if (/^[A-Z0-9]{2,12}$/.test(hash)) saved.code = hash;
    return saved;
  } catch {
    return def;
  }
}

export default function App() {
  const toast = useToast();
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(PREF_KEY, JSON.stringify(next));
      if (patch.code) history.replaceState(null, '', `#${next.code}`);
      return next;
    });
  }, []);
  const { code, term, range, metrics } = prefs;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [syncingOne, setSyncingOne] = useState(false);
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);

  const tickersQ = useQuery('tickers', api.tickers);
  const settingsQ = useQuery('settings', api.settings);
  const stockQ = useLiveStock(code, term, (added) =>
    toast('success', `${code} có BCTC mới: ${added.map(periodLabel).join(', ')}`, 'Đã thêm cột mới vào dữ liệu & file Excel'),
  );

  const tickers = tickersQ.data ?? EMPTY_TICKERS;
  const watchlist = settingsQ.data?.watchlist ?? EMPTY_WATCHLIST;
  const watchSet = useMemo(() => new Set(watchlist), [watchlist]);
  const currentTickerInfo = useMemo(() => tickers.find((t) => t.code === code), [tickers, code]);

  // Khoá cuộn nền trên mobile/tablet khi mở ngăn trượt + đóng bằng Esc
  useEffect(() => {
    if (!listOpen && !settingsOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setListOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [listOpen, settingsOpen]);

  const sync = useSyncJob((job) => {
    const added = job.added.reduce((s, a) => s + a.periods.length, 0);
    toast(
      added ? 'success' : 'info',
      added ? `Đã thêm ${added} kỳ mới` : 'Danh mục đã là dữ liệu mới nhất',
      added ? job.added.map((a) => `${a.code}: ${a.periods.join(', ')}`).join(' · ') : `Đã kiểm tra ${job.done} mã`,
    );
    if (job.errors.length) toast('error', `${job.errors.length} mã lỗi`, job.errors.map((e) => `${e.code}: ${e.message}`).join(' · '));
    invalidateStock(code);
    stockQ.refresh();
    tickersQ.reload();
  });

  const select = useCallback((c: string) => setPrefs({ code: c.toUpperCase() }), [setPrefs]);

  // Đồng bộ khi người dùng bấm Back/Forward trình duyệt hoặc đổi #MÃ trên thanh địa chỉ
  useEffect(() => {
    const onHash = () => {
      const h = decodeURIComponent(location.hash.slice(1)).toUpperCase().trim();
      if (/^[A-Z0-9]{2,12}$/.test(h)) {
        setPrefsState((p) => (p.code === h ? p : { ...p, code: h }));
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Đang tải hàng loạt: mỗi 20 mã mới làm mới danh sách 1 lần để không re-render liên tục 1.521 mã
  const syncBatch = Math.floor((sync.job?.done ?? 0) / 20);
  const reloadTickers = tickersQ.reload;
  useEffect(() => {
    if (sync.running && syncBatch > 0) reloadTickers();
  }, [syncBatch, sync.running, reloadTickers]);

  const toggleMetric = useCallback(
    (k: MetricKey) => {
      setPrefsState((p) => {
        const next = p.metrics.includes(k) ? p.metrics.filter((m) => m !== k) : [...p.metrics, k];
        const updated = { ...p, metrics: next.length ? next : [k] };
        localStorage.setItem(PREF_KEY, JSON.stringify(updated));
        return updated;
      });
    },
    [],
  );

  const handleTerm = useCallback((t: TermType) => setPrefs({ term: t }), [setPrefs]);
  const handleRange = useCallback((r: RangeOpt) => setPrefs({ range: r }), [setPrefs]);

  const saveWatchlist = async (list: string[]) => {
    try {
      const s = await api.saveSettings({ watchlist: list });
      settingsQ.mutate(s);
    } catch (e) {
      toast('error', 'Không lưu được danh mục', (e as Error).message);
    }
  };

  const starred = watchSet.has(code);
  const toggleStar = async () => {
    await saveWatchlist(starred ? watchlist.filter((c) => c !== code) : [...watchlist, code]);
    toast('success', starred ? `Đã bỏ theo dõi ${code}` : `Đã thêm ${code} vào danh mục`, starred ? undefined : 'Mã này sẽ được tự động cập nhật theo lịch');
  };

  const refreshOne = async () => {
    setSyncingOne(true);
    try {
      const r = await api.syncStock(code);
      invalidateStock(code);
      stockQ.refresh();
      setQuoteRefreshKey((k) => k + 1);
      tickersQ.reload();
      toast(
        r.addedQuarters.length ? 'success' : 'info',
        r.addedQuarters.length ? `${code}: thêm ${r.addedQuarters.join(', ')}` : `${code} đã là dữ liệu mới nhất`,
        `Đồng bộ lúc ${new Date(r.lastSyncAt).toLocaleTimeString('vi-VN')}`,
      );
    } catch (e) {
      toast('error', `Không cập nhật được ${code}`, (e as Error).message);
    } finally {
      setSyncingOne(false);
    }
  };

  const view = stockQ.data;
  const effectiveTerm = view?.term ?? term;
  const selectedDefs = useMemo(() => metrics.map((k) => METRIC_MAP[k]), [metrics]);
  const firstMetric = metrics[0] ?? 'eps';
  const excelOne = api.excelUrl({ codes: [code], focus: code, metric: firstMetric });
  // Với danh mục lớn, không gắn 1.521 mã lên query string (để server lấy trực tiếp từ settings.watchlist)
  const excelAll = useMemo(
    () => (starred ? api.excelUrl({ focus: code, metric: firstMetric }) : api.excelUrl({ codes: [code, ...watchlist], focus: code, metric: firstMetric })),
    [starred, code, firstMetric, watchlist],
  );

  // Tính chuỗi điểm 1 lần duy nhất mỗi khi view/term/range/metrics đổi (giữ nguyên tham chiếu khi giá nhảy hoặc job chạy)
  const preparedMap = useMemo(() => {
    const out = {} as Record<MetricKey, ChartPoint[]>;
    if (!view) return out;
    for (const d of selectedDefs) {
      out[d.key] = preparePoints(d, view.series[d.key], effectiveTerm, range, view.newPeriods);
    }
    return out;
  }, [view, selectedDefs, effectiveTerm, range]);

  const kpiGridCols =
    selectedDefs.length === 1
      ? 'grid-cols-1'
      : selectedDefs.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : selectedDefs.length === 3
          ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3'
          : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

  return (
    <div className="min-h-screen">
      <TopBar
        tickers={tickers}
        watchlistCount={watchlist.length}
        term={term}
        onSelect={select}
        onOpenList={() => setListOpen(true)}
        busy={stockQ.refreshing || stockQ.switchingTerm}
        job={sync.job}
        running={sync.running}
        onSyncAll={() => sync.start().catch((e: Error) => toast('error', 'Không chạy được cập nhật', e.message))}
        onCancel={sync.cancel}
        onSettings={() => setSettingsOpen(true)}
        currentCode={code}
        excelCurrentHref={excelOne}
        excelWatchlistHref={excelAll}
      />

      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-3 py-4 sm:gap-5 sm:px-4 sm:py-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:px-6">
        <div className="hidden lg:block">
          <div className="sticky top-[4.75rem]">
            <Watchlist
              tickers={tickers}
              loading={tickersQ.loading}
              current={code}
              term={term}
              onSelect={select}
            />
          </div>
        </div>

        <main className="min-w-0 space-y-4 sm:space-y-5">
          <StockHeader
            view={view}
            code={code}
            hasLogo={currentTickerInfo?.logo}
            loading={!view && !stockQ.error}
            refreshing={stockQ.refreshing}
            freshAt={stockQ.freshAt}
            quoteRefreshKey={quoteRefreshKey}
            syncing={syncingOne}
            starred={starred}
            onStar={toggleStar}
            onRefresh={refreshOne}
            excelHref={excelOne}
          />

          <Controls
            view={view}
            selected={metrics}
            onToggle={toggleMetric}
            term={term}
            onTerm={handleTerm}
            range={range}
            onRange={handleRange}
          />

          {stockQ.error && !view && (
            <div className="card flex flex-wrap items-center justify-between gap-3 border-rose-200 bg-rose-50/70 p-4 text-rose-700 sm:p-5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="font-semibold">Không lấy được dữ liệu mã {code}</p>
                  <p className="text-sm">{stockQ.error}</p>
                </div>
              </div>
              <button className="btn-ghost text-xs" onClick={() => stockQ.refresh()}>
                <RefreshCw className="size-3.5" /> Thử lại
              </button>
            </div>
          )}

          {!view && !stockQ.error && <DashboardSkeleton defs={selectedDefs} code={code} />}

          {view && (
            <div
              className={cx(
                'space-y-4 transition-opacity duration-150 sm:space-y-5',
                stockQ.switchingTerm && 'pointer-events-none opacity-60',
              )}
            >
              <div className={cx('grid gap-4', kpiGridCols)}>
                {selectedDefs.map((d) => (
                  <KpiCard
                    key={d.key}
                    def={d}
                    term={effectiveTerm}
                    label={d.key === 'revenue' ? view.series.revenue?.sourceName : undefined}
                    points={preparedMap[d.key] ?? []}
                  />
                ))}
              </div>
              <div className="space-y-4 sm:space-y-5">
                {selectedDefs.map((d) => (
                  <MetricChart
                    key={`${code}-${effectiveTerm}-${d.key}`}
                    def={d}
                    term={effectiveTerm}
                    sourceName={view.series[d.key]?.sourceName}
                    points={preparedMap[d.key] ?? []}
                  />
                ))}
              </div>
              <DataTable view={view} selected={metrics} range={range} />
            </div>
          )}
          <footer className="pt-2 pb-6 text-center text-xs text-slate-400">
            Dữ liệu: BCTC tóm tắt từ finance.vietstock.vn · Tiền tệ hiển thị theo tỷ đồng · EPS 4 quý (trailing) theo VNĐ
          </footer>
        </main>
      </div>

      {/* Drawer danh sách mã cho Mobile & Tablet (< 1024px) */}
      {listOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-900/25" onClick={() => setListOpen(false)} />
          <div className="relative h-full w-[min(86vw,320px)] border-r border-slate-200 bg-white">
            <Watchlist
              tickers={tickers}
              loading={tickersQ.loading}
              current={code}
              term={term}
              onSelect={select}
              drawer
              onClose={() => setListOpen(false)}
            />
          </div>
        </div>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settingsQ.data}
            onSaved={(s) => settingsQ.mutate(s)}
          />
        </Suspense>
      )}
    </div>
  );
}
