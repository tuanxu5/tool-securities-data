import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { MetricKey, TermType } from '@shared/types.ts';
import { METRIC_MAP, METRICS, periodLabel } from '@shared/metrics.ts';
import { api } from './lib/api.ts';
import { cx } from './lib/format.ts';
import { preparePoints, type RangeOpt } from './lib/series.ts';
import { invalidateStock, useLiveStock, useQuery, useQuote, useSyncJob } from './hooks/useApi.ts';
import { TopBar } from './components/TopBar.tsx';
import { Watchlist } from './components/Watchlist.tsx';
import { StockHeader } from './components/StockHeader.tsx';
import { Controls } from './components/Controls.tsx';
import { KpiCard } from './components/KpiCard.tsx';
import { MetricChart } from './components/MetricChart.tsx';
import { DataTable } from './components/DataTable.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { DashboardSkeleton } from './components/Skeleton.tsx';
import { useToast } from './components/Toast.tsx';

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
    if (/^[A-Z0-9]{2,10}$/.test(hash)) saved.code = hash;
    return saved;
  } catch {
    return def;
  }
}

export default function App() {
  const toast = useToast();
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (patch: Partial<Prefs>) => {
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(PREF_KEY, JSON.stringify(next));
      if (patch.code) history.replaceState(null, '', `#${next.code}`);
      return next;
    });
  };
  const { code, term, range, metrics } = prefs;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [syncingOne, setSyncingOne] = useState(false);

  const tickersQ = useQuery('tickers', api.tickers);
  const settingsQ = useQuery('settings', api.settings);
  const stockQ = useLiveStock(code, term, (added) =>
    toast('success', `${code} có BCTC mới: ${added.map(periodLabel).join(', ')}`, 'Đã thêm cột mới vào dữ liệu & file Excel'),
  );
  const { quote, loading: quoteLoading, refresh: refreshQuote } = useQuote(code);
  const watchlist = settingsQ.data?.watchlist ?? [];

  // Đóng drawer danh sách mã trên mobile/tablet khi bấm Esc
  useEffect(() => {
    if (!listOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setListOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listOpen]);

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

  const select = (c: string) => setPrefs({ code: c.toUpperCase() });

  // đang tải hàng loạt: cứ mỗi 5 mã xong thì làm mới danh sách để tên công ty/trạng thái hiện dần
  const syncBatch = Math.floor((sync.job?.done ?? 0) / 5);
  const reloadTickers = tickersQ.reload;
  useEffect(() => {
    if (sync.running && syncBatch > 0) reloadTickers();
  }, [syncBatch, sync.running, reloadTickers]);

  const toggleMetric = (k: MetricKey) => {
    const next = metrics.includes(k) ? metrics.filter((m) => m !== k) : [...metrics, k];
    setPrefs({ metrics: next.length ? next : [k] });
  };

  const saveWatchlist = async (list: string[]) => {
    try {
      const s = await api.saveSettings({ watchlist: list });
      settingsQ.mutate(s);
    } catch (e) {
      toast('error', 'Không lưu được danh mục', (e as Error).message);
    }
  };

  const toggleStar = async () => {
    const on = watchlist.includes(code);
    await saveWatchlist(on ? watchlist.filter((c) => c !== code) : [...watchlist, code]);
    toast('success', on ? `Đã bỏ theo dõi ${code}` : `Đã thêm ${code} vào danh mục`, on ? undefined : 'Mã này sẽ được tự động cập nhật theo lịch');
  };

  const refreshOne = async () => {
    setSyncingOne(true);
    try {
      const r = await api.syncStock(code);
      invalidateStock(code);
      stockQ.refresh();
      refreshQuote();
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
  const selectedDefs = metrics.map((k) => METRIC_MAP[k]);
  const firstMetric = metrics[0] ?? 'eps';
  const excelOne = api.excelUrl({ codes: [code], focus: code, metric: firstMetric });
  const excelAll = api.excelUrl({
    codes: watchlist.includes(code) ? watchlist : [code, ...watchlist],
    focus: code,
    metric: firstMetric,
  });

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
        tickers={tickersQ.data ?? []}
        watchlist={watchlist}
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
              tickers={tickersQ.data ?? []}
              loading={tickersQ.loading}
              current={code}
              onSelect={select}
            />
          </div>
        </div>

        <main className="min-w-0 space-y-4 sm:space-y-5">
          <StockHeader
            view={view}
            code={code}
            loading={!view && !stockQ.error}
            refreshing={stockQ.refreshing}
            freshAt={stockQ.freshAt}
            quote={quote}
            quoteLoading={quoteLoading}
            syncing={syncingOne}
            starred={watchlist.includes(code)}
            onStar={toggleStar}
            onRefresh={refreshOne}
            excelHref={excelOne}
          />

          <Controls
            view={view}
            selected={metrics}
            onToggle={toggleMetric}
            term={term}
            onTerm={(t) => setPrefs({ term: t })}
            range={range}
            onRange={(r) => setPrefs({ range: r })}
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
                    points={preparePoints(d, view.series[d.key], effectiveTerm, range, view.newPeriods)}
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
                    points={preparePoints(d, view.series[d.key], effectiveTerm, range, view.newPeriods)}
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
              tickers={tickersQ.data ?? []}
              loading={tickersQ.loading}
              current={code}
              onSelect={select}
              drawer
              onClose={() => setListOpen(false)}
            />
          </div>
        </div>
      )}

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settingsQ.data}
        onSaved={(s) => settingsQ.mutate(s)}
      />
    </div>
  );
}
