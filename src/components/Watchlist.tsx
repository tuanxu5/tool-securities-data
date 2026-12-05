import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import type { TermType, TickerInfo } from '@shared/types.ts';
import { cx } from '../lib/format.ts';
import { prefetchStock } from '../hooks/useApi.ts';
import { StockLogo } from './StockLogo.tsx';
import { WatchlistSkeleton } from './Skeleton.tsx';

type Tab = 'all' | 'VN30' | 'HOSE' | 'HNX' | 'UPCoM';

const ROW_H = 48;
const OVERSCAN = 8;

const stripDiacritics = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();

interface Props {
  tickers: TickerInfo[];
  loading?: boolean;
  current: string;
  term?: TermType;
  onSelect: (code: string) => void;
  drawer?: boolean;
  onClose?: () => void;
}

export const Watchlist = memo(function Watchlist({ tickers, loading, current, term = 'quarter', onSelect, drawer, onClose }: Props) {
  const [filter, setFilter] = useState('');
  const deferredFilter = useDeferredValue(filter);
  const [tab, setTab] = useState<Tab>('all');
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(640);

  // Tiền xử lý map & chuỗi không dấu 1 lần khi danh sách mã thay đổi (lọc ~1.500 mã < 0.2ms)
  const { info, searchKey } = useMemo(() => {
    const m = new Map<string, TickerInfo>();
    const sk = new Map<string, string>();
    for (const t of tickers) {
      m.set(t.code, t);
      sk.set(t.code, t.name ? stripDiacritics(t.name) : '');
    }
    return { info: m, searchKey: sk };
  }, [tickers]);

  const base = useMemo(() => {
    if (tab === 'all') return tickers.map((x) => x.code);
    return tickers.filter((x) => x.groups.includes(tab)).map((x) => x.code);
  }, [tickers, tab]);

  const list = useMemo(() => {
    const f = deferredFilter.trim();
    if (!f) return base;
    const uf = f.toUpperCase();
    const nf = stripDiacritics(f);
    return base.filter((c) => c.includes(uf) || (searchKey.get(c)?.includes(nf) ?? false));
  }, [base, deferredFilter, searchKey]);

  const synced = useMemo(() => base.filter((c) => info.get(c)?.synced).length, [base, info]);

  // Đo chiều cao khung cuộn
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewH(el.clientHeight || 640);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cuộn tới mã đang chọn khi đổi mã từ ô tìm kiếm ⌘K
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = list.indexOf(current);
    if (idx < 0) return;
    const top = idx * ROW_H;
    const bottom = top + ROW_H;
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 2 + ROW_H / 2);
    }
  }, [current, list]);

  const resetScroll = () => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'all', label: 'Tất cả' },
    { id: 'VN30', label: 'VN30' },
    { id: 'HOSE', label: 'HOSE' },
    { id: 'HNX', label: 'HNX' },
    { id: 'UPCoM', label: 'UPCoM' },
  ];

  const totalH = list.length * ROW_H;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const endIdx = Math.min(list.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);
  const visible = list.slice(startIdx, endIdx);

  return (
    <aside
      className={cx(
        'flex flex-col overflow-hidden bg-white',
        drawer ? 'h-full w-full' : 'card h-[calc(100vh-5.5rem)]',
      )}
    >
      <div className="space-y-2.5 border-b border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <h2 className="text-sm font-semibold text-slate-800">Danh sách mã</h2>
            {base.length > 0 && <span className="text-xs font-medium text-slate-400 tabular">({list.length})</span>}
          </div>
          <div className="flex items-center gap-1.5">
            {tickers.length > 0 && (
              <span
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 tabular"
                title="Số mã đã tải sẵn dữ liệu BCTC / tổng số mã trong tab"
              >
                {synced}/{base.length}
              </span>
            )}
            {drawer && onClose && (
              <button className="btn-icon size-8" onClick={onClose} aria-label="Đóng danh sách">
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-5 gap-0.5 rounded-lg border border-slate-200/80 bg-slate-100 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                resetScroll();
              }}
              className={cx(
                'rounded-md py-1 text-[11px] font-semibold transition',
                tab === t.id ? 'bg-white text-slate-900' : 'text-slate-500 hover:text-slate-700',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 focus-within:border-brand-500 focus-within:bg-white">
          <ListFilter className="size-3.5 shrink-0 text-slate-400" />
          <input
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              resetScroll();
            }}
            placeholder="Lọc mã hoặc tên công ty…"
            className="w-full bg-transparent text-xs placeholder:normal-case focus:outline-none"
          />
          {filter && (
            <button
              className="text-slate-400 hover:text-slate-600"
              onClick={() => {
                setFilter('');
                resetScroll();
              }}
              aria-label="Xoá bộ lọc"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="scrollbar-thin flex-1 overflow-y-auto px-1.5"
      >
        {loading && tickers.length === 0 ? (
          <WatchlistSkeleton />
        ) : list.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-400">Không có mã phù hợp.</p>
        ) : (
          <div className="relative my-1.5 w-full" style={{ height: totalH }}>
            {visible.map((c, i) => {
              const idx = startIdx + i;
              const t = info.get(c);
              const active = c === current;
              return (
                <div
                  key={c}
                  style={{ top: idx * ROW_H, height: ROW_H }}
                  className={cx(
                    'group absolute right-0 left-0 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 transition-colors',
                    active ? 'bg-brand-50 ring-1 ring-brand-200 ring-inset' : 'hover:bg-slate-50',
                  )}
                  onMouseEnter={() => t?.synced && prefetchStock(c, term)}
                  onTouchStart={() => t?.synced && prefetchStock(c, term)}
                  onClick={() => {
                    onSelect(c);
                    onClose?.();
                  }}
                >
                  <StockLogo code={c} name={t?.name} size="sm" active={active} hasLogo={t?.logo} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className={cx('text-xs font-bold tracking-wide', active ? 'text-brand-700' : 'text-slate-800')}>
                          {c}
                        </span>
                        {tab === 'all' && t?.groups.find((g) => g !== 'VN30') && (
                          <span className="rounded bg-slate-100 px-1 py-px text-[9px] font-medium text-slate-400">
                            {t.groups.find((g) => g !== 'VN30')}
                          </span>
                        )}
                      </span>
                      {t?.synced && t.latestPeriod && <span className="text-[10px] text-slate-400 tabular">{t.latestPeriod}</span>}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {t?.name ?? 'Bấm để tải từ Vietstock'}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
});
