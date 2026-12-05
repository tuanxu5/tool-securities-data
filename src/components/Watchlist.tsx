import { useState } from 'react';
import { ListFilter } from 'lucide-react';
import type { TickerInfo } from '@shared/types.ts';
import { cx } from '../lib/format.ts';
import { StockLogo } from './StockLogo.tsx';

type Tab = 'all' | 'VN30' | 'HOSE';

interface Props {
  tickers: TickerInfo[];
  current: string;
  onSelect: (code: string) => void;
}

export function Watchlist({ tickers, current, onSelect }: Props) {
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const info = new Map(tickers.map((t) => [t.code, t]));

  const codesOf = (t: Tab): string[] => {
    if (t === 'all') return tickers.map((x) => x.code);
    return tickers.filter((x) => x.groups.includes(t)).map((x) => x.code);
  };
  const base = codesOf(tab);
  const f = filter.trim().toUpperCase();
  const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
  const list = base.filter((c) => !f || c.includes(f) || norm(info.get(c)?.name ?? '').includes(norm(f)));
  const synced = base.filter((c) => info.get(c)?.synced).length;

  const tabs: { id: Tab; label: string }[] = [
    { id: 'all', label: `Tất cả (${tickers.length})` },
    { id: 'VN30', label: 'VN30' },
    { id: 'HOSE', label: 'HOSE' },
  ];

  return (
    <aside className="card flex max-h-[calc(100vh-6.5rem)] flex-col overflow-hidden">
      <div className="space-y-2.5 border-b border-slate-200 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Danh sách mã</h2>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500" title="Số mã đã có dữ liệu">
            {synced}/{base.length}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200/80 bg-slate-100 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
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
          <ListFilter className="size-3.5 text-slate-400" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Lọc mã hoặc tên công ty…"
            className="w-full bg-transparent text-xs placeholder:normal-case focus:outline-none"
          />
        </div>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto p-1.5">
        {list.map((c) => {
          const t = info.get(c);
          const active = c === current;
          return (
            <div
              key={c}
              className={cx(
                'group flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition',
                active ? 'bg-brand-50 ring-1 ring-brand-200 ring-inset' : 'hover:bg-slate-50',
              )}
              onClick={() => onSelect(c)}
            >
              <StockLogo code={c} name={t?.name} size="sm" active={active} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-1.5">
                  <span className={cx('text-xs font-bold tracking-wide', active ? 'text-brand-700' : 'text-slate-800')}>
                    {c}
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
        {list.length === 0 && <p className="p-4 text-center text-xs text-slate-400">Không có mã phù hợp.</p>}
      </div>
    </aside>
  );
}
