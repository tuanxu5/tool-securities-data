import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import type { TermType, TickerInfo } from '@shared/types.ts';
import { cx } from '../lib/format.ts';
import { prefetchStock } from '../hooks/useApi.ts';
import { StockLogo } from './StockLogo.tsx';

interface Props {
  tickers: TickerInfo[];
  watchlist?: string[];
  term?: TermType;
  onSelect: (code: string) => void;
}

export const TickerSearch = memo(function TickerSearch({ tickers, term = 'quarter', onSelect }: Props) {
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // phím tắt "/" hoặc Ctrl/⌘+K để tìm nhanh
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') || ((e.metaKey || e.ctrlKey) && e.key === 'k')) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, []);

  const indexed = useMemo(
    () =>
      tickers.map((t) => ({
        t,
        normName: t.name ? t.name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase() : '',
      })),
    [tickers],
  );

  const query = deferredQ.trim().toUpperCase();
  const results = useMemo(() => {
    const nq = query.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
    const list = indexed
      .filter(({ t, normName }) => !nq || t.code.startsWith(nq) || normName.includes(nq))
      .map(({ t }) => t)
      .sort((a, b) => {
        const sa = (a.code === nq ? 0 : a.code.startsWith(nq) ? 1 : 2) - (a.synced ? 0.5 : 0);
        const sb = (b.code === nq ? 0 : b.code.startsWith(nq) ? 1 : 2) - (b.synced ? 0.5 : 0);
        return sa - sb || a.code.localeCompare(b.code);
      })
      .slice(0, 10);
    // cho phép tra mã bất kỳ chưa có trong danh sách (HNX, UPCoM ...)
    if (/^[A-Z0-9]{3,10}$/.test(query) && !list.some((t) => t.code === query)) {
      list.unshift({ code: query, groups: [], synced: false, name: 'Tra cứu mã này trên Vietstock' });
    }
    return list;
  }, [indexed, query]);

  const choose = (code: string) => {
    onSelect(code);
    setQ('');
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={boxRef} className="relative min-w-0 w-full max-w-md">
      <div className="group flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 transition focus-within:border-brand-500 focus-within:bg-white sm:px-3">
        <Search className="size-4 shrink-0 text-slate-400 group-focus-within:text-brand-500" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && results[active]) {
              choose(results[active].code);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder="Gõ mã CK… (VD: ACB, FPT)"
          className="min-w-0 w-full bg-transparent text-sm uppercase placeholder:text-slate-400 placeholder:normal-case focus:outline-none"
          aria-label="Tìm mã chứng khoán"
        />
        <kbd className="hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:block">
          ⌘K
        </kbd>
      </div>
      {open && results.length > 0 && (
        <div
          role="listbox"
          className="scrollbar-thin fixed inset-x-3 top-14 z-50 max-h-[70vh] animate-fade-in overflow-y-auto rounded-xl border border-slate-300 bg-white p-1.5 sm:absolute sm:inset-x-0 sm:top-full sm:mt-1.5 sm:max-h-96"
        >
          {results.map((t, i) => (
            <button
              key={t.code}
              onMouseEnter={() => {
                setActive(i);
                if (t.synced) prefetchStock(t.code, term);
              }}
              onTouchStart={() => t.synced && prefetchStock(t.code, term)}
              onClick={() => choose(t.code)}
              className={cx(
                'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition',
                i === active ? 'bg-brand-50' : 'hover:bg-slate-50',
              )}
            >
              <StockLogo code={t.code} name={t.name} size="md" hasLogo={t.logo} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm">
                  <span className="font-bold tracking-wide text-slate-900">{t.code}</span>
                  <span className="truncate font-medium text-slate-600">{t.name ?? 'Chưa tải dữ liệu'}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  {t.groups.map((g) => (
                    <span key={g} className="rounded bg-slate-100 px-1 font-medium text-slate-500">
                      {g}
                    </span>
                  ))}
                  {t.synced ? (
                    <span className="text-emerald-600">● có dữ liệu{t.latestPeriod ? ` · ${t.latestPeriod}` : ''}</span>
                  ) : (
                    <span>○ sẽ tải từ Vietstock</span>
                  )}
                </span>
              </span>
              {i === active && <CornerDownLeft className="size-4 shrink-0 text-slate-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
