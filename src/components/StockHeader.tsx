import { memo, useEffect } from 'react';
import { Building, CalendarClock, CheckCircle2, Download, Loader2, RefreshCw, Sparkles, Star } from 'lucide-react';
import type { Quote, StockView } from '@shared/types.ts';
import { isTradingHours, periodLabel } from '@shared/metrics.ts';
import { cx } from '../lib/format.ts';
import { useQuote } from '../hooks/useApi.ts';
import { StockLogo } from './StockLogo.tsx';
import { Bone, QuoteSkeleton } from './Skeleton.tsx';

const nf0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

interface Props {
  view?: StockView;
  code: string;
  hasLogo?: boolean;
  loading: boolean;
  refreshing: boolean;
  freshAt?: number;
  quoteRefreshKey?: number;
  syncing: boolean;
  starred: boolean;
  onStar: () => void;
  onRefresh: () => void;
  excelHref: string;
}

/** Màu giá theo quy ước bảng điện VN: trần tím, sàn xanh lơ, tăng xanh lá, giảm đỏ, tham chiếu vàng */
function priceColor(q: Quote) {
  if (q.price == null) return 'text-slate-900';
  if (q.ceiling != null && q.price >= q.ceiling) return 'text-fuchsia-600';
  if (q.floor != null && q.price <= q.floor) return 'text-cyan-600';
  if ((q.change ?? 0) > 0) return 'text-emerald-600';
  if ((q.change ?? 0) < 0) return 'text-rose-600';
  return 'text-amber-500';
}

function QuotePanel({ q }: { q: Quote }) {
  const live = isTradingHours() && q.marketStatus > 0;
  const color = priceColor(q);
  const sign = (q.change ?? 0) > 0 ? '+' : '';
  return (
    <div className="flex w-full flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 sm:w-auto sm:flex-row sm:items-center sm:gap-5 sm:px-4">
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          <span className={cx('size-1.5 rounded-full', live ? 'animate-pulse bg-emerald-500' : 'bg-slate-300')} />
          {q.statusName || (live ? 'Đang giao dịch' : 'Ngoài giờ')}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className={cx('text-xl font-bold tabular sm:text-2xl', color)}>{q.price == null ? '–' : nf0.format(q.price)}</span>
          <span className={cx('text-xs font-semibold tabular sm:text-sm', color)}>
            {q.change == null ? '' : `${sign}${nf0.format(q.change)}`} ({q.pctChange == null ? '–' : `${sign}${nf2.format(q.pctChange)}%`})
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-4 gap-2 border-t border-slate-200/70 pt-2 text-[11px] sm:gap-x-4 sm:border-t-0 sm:pt-0">
        {[
          ['P/E', q.pe == null ? '–' : nf2.format(q.pe)],
          ['P/B', q.pb == null ? '–' : nf2.format(q.pb)],
          ['Vốn hoá', q.marketCap == null ? '–' : `${nf0.format(q.marketCap / 1e9)} tỷ`],
          ['KL', q.volume == null ? '–' : nf0.format(q.volume)],
        ].map(([k, v]) => (
          <div key={k} className="min-w-0 sm:min-w-max">
            <dt className="truncate text-slate-400 sm:overflow-visible">{k}</dt>
            <dd className="truncate font-semibold text-slate-700 tabular sm:overflow-visible">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export const StockHeader = memo(function StockHeader(p: Props) {
  const { view, code, hasLogo, loading, refreshing, freshAt, quoteRefreshKey } = p;
  const { quote, loading: quoteLoading, refresh: refreshQuote } = useQuote(code);
  useEffect(() => {
    if (quoteRefreshKey) refreshQuote();
  }, [quoteRefreshKey, refreshQuote]);
  const latest = view?.periods.at(-1);
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
          <StockLogo code={code} name={view?.name} size="lg" hasLogo={hasLogo} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-extrabold tracking-wider text-white">
                {code}
              </span>
              {view ? (
                <h1 className="min-w-0 truncate text-base font-bold text-slate-900 sm:text-xl">{view.name ?? code}</h1>
              ) : loading ? (
                <Bone className="h-6 w-44 sm:w-64" />
              ) : (
                <h1 className="text-base font-bold text-slate-900 sm:text-xl">{code}</h1>
              )}
              {view ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  <Building className="size-3" /> {view.businessTypeLabel}
                </span>
              ) : loading ? (
                <Bone className="h-5 w-20 rounded-full" />
              ) : null}
              {view && view.newPeriods.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                  <Sparkles className="size-3" /> Quý mới: {view.newPeriods.map(periodLabel).join(', ')}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="size-3.5 shrink-0" />
                Kỳ mới nhất:{' '}
                {view ? (
                  <>
                    <b className="text-slate-700">{latest?.label ?? '–'}</b>
                    {latest?.audited && <span className="text-slate-400">({latest.audited})</span>}
                  </>
                ) : loading ? (
                  <Bone className="inline-block h-3.5 w-14 align-middle" />
                ) : (
                  <b className="text-slate-700">–</b>
                )}
              </span>
              {refreshing ? (
                <span className="inline-flex items-center gap-1 font-medium text-brand-600">
                  <Loader2 className="size-3.5 animate-spin" /> Đang kiểm tra số liệu mới nhất…
                </span>
              ) : freshAt ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                  <CheckCircle2 className="size-3.5" /> Mới nhất lúc {new Date(freshAt).toLocaleTimeString('vi-VN')}
                </span>
              ) : null}
              <span className="hidden sm:inline">Nguồn: finance.vietstock.vn</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between xl:justify-end">
          {quote ? <QuotePanel q={quote} /> : quoteLoading ? <QuoteSkeleton /> : null}
          <div className="flex items-center gap-2">
            <button
              className={cx('btn-icon', p.starred && 'border-amber-200 bg-amber-50')}
              onClick={p.onStar}
              title="Theo dõi (tự động cập nhật)"
              aria-label="Theo dõi mã này"
            >
              <Star className={cx('size-4', p.starred ? 'fill-amber-400 text-amber-400' : '')} />
            </button>
            <button
              className="btn-icon"
              onClick={p.onRefresh}
              disabled={p.syncing || refreshing}
              title="Lấy lại ngay từ Vietstock"
              aria-label="Lấy lại dữ liệu"
            >
              {p.syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            </button>
            <a className="btn-primary flex-1 sm:flex-initial" href={p.excelHref} title="Tải Excel với số liệu & giá mới nhất">
              <Download className="size-4" /> Excel {code}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
});
