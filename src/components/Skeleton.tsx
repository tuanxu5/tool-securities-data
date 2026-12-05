import { Loader2 } from 'lucide-react';
import type { MetricDef } from '@shared/types.ts';
import { cx } from '../lib/format.ts';

/** Khối shimmer chuẩn – giữ nguyên kích thước thật để tránh CLS (nhảy layout) */
export function Bone({ className }: { className?: string }) {
  return <div className={cx('skeleton rounded-md', className)} aria-hidden="true" />;
}

/** Skeleton cho ô giá hiện tại trong StockHeader – khớp chiều cao với QuotePanel thật */
export function QuoteSkeleton() {
  return (
    <div
      className="flex w-full flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 sm:w-auto sm:flex-row sm:items-center sm:gap-5 sm:px-4"
      aria-label="Đang tải giá cổ phiếu"
    >
      <div className="space-y-1.5">
        <Bone className="h-3.5 w-24" />
        <div className="flex items-baseline gap-2">
          <Bone className="h-7 w-20" />
          <Bone className="h-4 w-24" />
        </div>
      </div>
      <div className="grid grid-cols-4 gap-3 border-t border-slate-200/70 pt-2 sm:border-t-0 sm:pt-0">
        {['P/E', 'P/B', 'Vốn hoá', 'KL'].map((k) => (
          <div key={k} className="space-y-1">
            <div className="text-[11px] text-slate-400">{k}</div>
            <Bone className="h-3.5 w-11" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Skeleton danh sách mã bên trái */
export function WatchlistSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div className="space-y-1 p-1.5" aria-label="Đang tải danh sách mã">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <Bone className="h-8 w-11 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between">
              <Bone className="h-3.5 w-10" />
              <Bone className="h-2.5 w-12" />
            </div>
            <Bone className="h-3 w-36 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Skeleton toàn bộ vùng KPI + Biểu đồ + Bảng số liệu – khớp kích thước thật để không giật trang */
export function DashboardSkeleton({ defs, code }: { defs: MetricDef[]; code: string }) {
  const gridCols =
    defs.length === 1
      ? 'grid-cols-1'
      : defs.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : defs.length === 3
          ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3'
          : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

  return (
    <div className="space-y-5" role="status" aria-live="polite" aria-label={`Đang tải dữ liệu ${code}`}>
      {/* KPI cards */}
      <div className={cx('grid gap-4', gridCols)}>
        {defs.map((d) => (
          <div key={d.key} className="card relative overflow-hidden p-4">
            <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: d.color }} />
            <div className="flex items-center justify-between">
              <Bone className="h-4 w-28" />
              <Bone className="h-3.5 w-14" />
            </div>
            <div className="mt-2.5 flex items-end justify-between gap-2">
              <div className="space-y-1.5">
                <Bone className="h-7 w-24" />
                <Bone className="h-3 w-12" />
              </div>
              <Bone className="h-10 w-20 rounded-md xl:w-28" />
            </div>
            <div className="mt-3 flex gap-1.5">
              <Bone className="h-5 w-20 rounded-full" />
              <Bone className="h-5 w-20 rounded-full" />
            </div>
          </div>
        ))}
      </div>

      {/* Chart cards */}
      <div className="space-y-5">
        {defs.map((d, idx) => (
          <div key={d.key} className="card overflow-hidden">
            <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 pt-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-center gap-3">
                <Bone className="size-10 shrink-0 rounded-xl" />
                <div className="space-y-1.5">
                  <Bone className="h-4 w-36" />
                  <Bone className="h-3 w-48" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="space-y-1 sm:text-right">
                  <Bone className="h-6 w-28" />
                  <div className="flex gap-1 sm:justify-end">
                    <Bone className="h-4 w-16 rounded-full" />
                    <Bone className="h-4 w-16 rounded-full" />
                  </div>
                </div>
                <div className="flex gap-1">
                  <Bone className="size-9 rounded-lg" />
                  <Bone className="size-9 rounded-lg" />
                </div>
              </div>
            </div>
            <div className="relative flex h-[260px] flex-col justify-between px-4 py-5 sm:h-[340px] sm:px-6">
              {[0, 1, 2, 3].map((line) => (
                <div key={line} className="flex items-center gap-3">
                  <Bone className="h-3 w-9 shrink-0" />
                  <div className="h-px flex-1 border-b border-dashed border-slate-200/80" />
                </div>
              ))}
              <div className="flex justify-between pl-12">
                {[0, 1, 2, 3, 4, 5].map((tick) => (
                  <Bone key={tick} className="h-3 w-11" />
                ))}
              </div>
              {idx === 0 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600">
                    <Loader2 className="size-4 animate-spin text-brand-600" />
                    Đang tải dữ liệu <b className="text-slate-900">{code}</b> từ Vietstock…
                  </span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Data table skeleton */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
          <Bone className="h-5 w-40" />
          <Bone className="h-8 w-52 rounded-lg" />
        </div>
        <div className="divide-y divide-slate-100">
          <div className="flex items-center gap-4 bg-slate-50 px-4 py-2.5">
            <Bone className="h-3.5 w-32 shrink-0" />
            <div className="flex flex-1 justify-end gap-6">
              {[0, 1, 2, 3, 4].map((c) => (
                <Bone key={c} className="hidden h-3.5 w-16 sm:block" />
              ))}
              <Bone className="h-3.5 w-16 sm:hidden" />
              <Bone className="h-3.5 w-16" />
            </div>
          </div>
          {defs.map((d) => (
            <div key={d.key} className="flex items-center gap-4 px-4 py-3">
              <Bone className="h-4 w-36 shrink-0" />
              <div className="flex flex-1 justify-end gap-6">
                {[0, 1, 2, 3, 4].map((c) => (
                  <Bone key={c} className="hidden h-4 w-16 sm:block" />
                ))}
                <Bone className="h-4 w-16 sm:hidden" />
                <Bone className="h-4 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
