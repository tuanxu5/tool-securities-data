import { memo, useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, LineChart, Loader2, Menu, RefreshCw, Settings2, Square } from 'lucide-react';
import type { SyncJob, TermType, TickerInfo } from '@shared/types.ts';
import { TickerSearch } from './TickerSearch.tsx';

interface Props {
  tickers: TickerInfo[];
  syncedCount: number;
  term: TermType;
  onSelect: (code: string) => void;
  onOpenList: () => void;
  busy?: boolean;
  job: SyncJob | null;
  running: boolean;
  onSyncAll: () => void;
  onCancel: () => void;
  onSettings: () => void;
  excelCurrentHref: string;
  excelAllHref: string;
  currentCode: string;
}

export const TopBar = memo(function TopBar(p: Props) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, []);
  const pct = p.job && p.job.total ? Math.round((p.job.done / p.job.total) * 100) : 0;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1600px] items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 lg:px-6">
        <button
          className="btn-icon lg:hidden"
          onClick={p.onOpenList}
          title="Danh sách mã chứng khoán"
          aria-label="Mở danh sách mã"
        >
          <Menu className="size-4" />
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-white">
            <LineChart className="size-4" />
          </span>
          <div className="hidden leading-tight sm:block">
            <div className="text-sm font-bold text-slate-900">BCTC Chart</div>
            <div className="hidden text-[11px] text-slate-400 xl:block">EPS · Doanh thu · Lợi nhuận theo quý</div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 justify-center">
          <TickerSearch tickers={p.tickers} term={p.term} onSelect={p.onSelect} />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {p.running ? (
            <>
              <div className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-700 tabular md:hidden">
                <Loader2 className="size-3.5 animate-spin text-brand-600" />
                <span>
                  {p.job?.done}/{p.job?.total}
                </span>
              </div>
              <div className="hidden items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 py-1.5 pr-1.5 pl-3 md:flex">
                <Loader2 className="size-4 animate-spin text-brand-600" />
                <div className="w-40 lg:w-44">
                  <div className="flex justify-between gap-2 text-[11px] font-semibold text-brand-700 tabular">
                    <span className="truncate">Đang cập nhật {p.job?.current ?? ''}</span>
                    <span>
                      {p.job?.done}/{p.job?.total}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-brand-100">
                    <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <button className="rounded-lg p-1.5 text-brand-600 hover:bg-white" onClick={p.onCancel} title="Dừng">
                  <Square className="size-3.5 fill-current" />
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                className="btn-icon hidden sm:inline-flex xl:hidden"
                onClick={p.onSyncAll}
                title="Kiểm tra quý mới cho toàn bộ mã"
                aria-label="Cập nhật toàn bộ"
              >
                <RefreshCw className="size-4" />
              </button>
              <button className="btn-ghost hidden xl:inline-flex" onClick={p.onSyncAll} title="Kiểm tra quý mới cho toàn bộ mã">
                <RefreshCw className="size-4" /> Cập nhật toàn bộ
              </button>
            </>
          )}

          <div ref={ref} className="relative">
            <button className="btn-primary px-2.5 sm:px-3.5" onClick={() => setMenu((m) => !m)} aria-label="Xuất Excel">
              <FileSpreadsheet className="size-4" />
              <span className="hidden sm:inline">Xuất Excel</span>
              <ChevronDown className="size-3.5" />
            </button>
            {menu && (
              <div className="absolute top-full right-0 z-50 mt-1.5 w-[min(92vw,320px)] animate-fade-in rounded-xl border border-slate-300 bg-white p-1.5">
                <a href={p.excelCurrentHref} onClick={() => setMenu(false)} className="flex items-start gap-3 rounded-lg p-3 hover:bg-slate-50">
                  <Download className="mt-0.5 size-4 shrink-0 text-brand-600" />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">Excel mã {p.currentCode}</span>
                    <span className="text-xs text-slate-500">Dashboard + biểu đồ động cho riêng mã đang xem</span>
                  </span>
                </a>
                <a href={p.excelAllHref} onClick={() => setMenu(false)} className="flex items-start gap-3 rounded-lg p-3 hover:bg-slate-50">
                  <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">
                      Excel tất cả mã đã tải ({p.syncedCount} mã)
                    </span>
                    <span className="text-xs text-slate-500">Gõ mã bất kỳ trong file → chart đổi theo mã & chỉ tiêu</span>
                  </span>
                </a>
              </div>
            )}
          </div>

          <button className="btn-icon" onClick={p.onSettings} title="Cài đặt" aria-label="Cài đặt">
            <Settings2 className="size-4" />
          </button>
        </div>
      </div>

      {/* Thanh tiến độ mảnh 2px khi đang đồng bộ nền – không gây nhảy chiều cao */}
      <div className="relative h-0.5 w-full overflow-hidden bg-transparent">
        {p.busy && <div className="progress-bar-indeterminate h-full w-1/3 rounded-full bg-brand-600" />}
      </div>
    </header>
  );
});
