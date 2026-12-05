import { Building, CalendarClock, CheckCircle2, Download, Loader2, RefreshCw, Sparkles, Star } from 'lucide-react';
import type { Quote, StockView } from '@shared/types.ts';
import { isTradingHours, periodLabel } from '@shared/metrics.ts';
import { cx } from '../lib/format.ts';
import { StockLogo } from './StockLogo.tsx';

const nf0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

interface Props {
  view?: StockView;
  code: string;
  loading: boolean;
  refreshing: boolean;
  freshAt?: number;
  quote?: Quote;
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
    <div className="flex items-center gap-5 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2">
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          <span className={cx('size-1.5 rounded-full', live ? 'animate-pulse bg-emerald-500' : 'bg-slate-300')} />
          {q.statusName || (live ? 'Đang giao dịch' : 'Ngoài giờ')}
        </div>
        <div className="flex items-baseline gap-2">
          <span className={cx('text-2xl font-bold tabular', color)}>{q.price == null ? '–' : nf0.format(q.price)}</span>
          <span className={cx('text-sm font-semibold tabular', color)}>
            {q.change == null ? '' : `${sign}${nf0.format(q.change)}`} ({q.pctChange == null ? '–' : `${sign}${nf2.format(q.pctChange)}%`})
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] sm:grid-cols-4">
        {[
          ['P/E', q.pe == null ? '–' : nf2.format(q.pe)],
          ['P/B', q.pb == null ? '–' : nf2.format(q.pb)],
          ['Vốn hoá', q.marketCap == null ? '–' : `${nf0.format(q.marketCap / 1e9)} tỷ`],
          ['KL', q.volume == null ? '–' : nf0.format(q.volume)],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-slate-400">{k}</dt>
            <dd className="font-semibold text-slate-700 tabular">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function StockHeader(p: Props) {
  const { view, code, loading, refreshing, freshAt, quote } = p;
  const latest = view?.periods.at(-1);
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <StockLogo code={code} name={view?.name} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-extrabold tracking-wider text-white">
                {code}
              </span>
              <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                {view?.name ?? (loading ? 'Đang tải dữ liệu từ Vietstock…' : code)}
              </h1>
              {view && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  <Building className="size-3" /> {view.businessTypeLabel}
                </span>
              )}
              {view && view.newPeriods.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                  <Sparkles className="size-3" /> Quý mới: {view.newPeriods.map(periodLabel).join(', ')}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="size-3.5" />
                Kỳ mới nhất: <b className="text-slate-700">{latest?.label ?? '–'}</b>
                {latest?.audited && <span className="text-slate-400">({latest.audited})</span>}
              </span>
              {refreshing ? (
                <span className="inline-flex items-center gap-1 font-medium text-brand-600">
                  <Loader2 className="size-3.5 animate-spin" /> Đang lấy số liệu mới nhất từ Vietstock…
                </span>
              ) : freshAt ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                  <CheckCircle2 className="size-3.5" /> Mới nhất lúc {new Date(freshAt).toLocaleTimeString('vi-VN')}
                </span>
              ) : null}
              <span>Nguồn: finance.vietstock.vn</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {quote && <QuotePanel q={quote} />}
          <div className="flex items-center gap-2">
            <button className={cx('btn-icon', p.starred && 'border-amber-200 bg-amber-50')} onClick={p.onStar} title="Theo dõi (tự động cập nhật)">
              <Star className={cx('size-4', p.starred ? 'fill-amber-400 text-amber-400' : '')} />
            </button>
            <button className="btn-icon" onClick={p.onRefresh} disabled={p.syncing || refreshing} title="Lấy lại ngay từ Vietstock">
              {p.syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            </button>
            <a className="btn-primary" href={p.excelHref} title="Tải Excel với số liệu & giá mới nhất">
              <Download className="size-4" /> Excel {code}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
