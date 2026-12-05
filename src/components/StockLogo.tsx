import { memo, useState } from 'react';
import { cx } from '../lib/format.ts';

/** Nhớ các mã chắc chắn không có logo để không gọi lại khi cuộn danh sách */
const knownMissing = new Set<string>();
/** Các mã đã tải động qua /api/logo/:code */
const fetchedViaApi = new Set<string>();

interface Props {
  code: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  /** nếu /api/tickers đã báo sẵn logo=false -> hiển thị badge ngay lập tức, 0 request 404 */
  hasLogo?: boolean;
}

export const StockLogo = memo(function StockLogo({ code, name, size = 'sm', active = false, hasLogo }: Props) {
  const upper = code.toUpperCase();
  const initialStage = (c: string, hl?: boolean): 'static' | 'api' | 'none' => {
    if (hl === false || knownMissing.has(c)) return 'none';
    if (fetchedViaApi.has(c)) return 'api';
    return 'static';
  };

  const [stage, setStage] = useState<'static' | 'api' | 'none'>(() => initialStage(upper, hasLogo));
  const [prevKey, setPrevKey] = useState(`${upper}:${hasLogo}`);
  const curKey = `${upper}:${hasLogo}`;
  if (curKey !== prevKey) {
    setPrevKey(curKey);
    setStage(initialStage(upper, hasLogo));
  }

  if (stage === 'none') {
    return (
      <span
        className={cx(
          'inline-flex shrink-0 items-center justify-center font-extrabold tracking-wider select-none',
          size === 'lg' && 'h-12 w-16 rounded-xl bg-slate-900 px-2 text-base text-white sm:h-14 sm:min-w-20 sm:px-3 sm:text-xl',
          size === 'md' && 'h-9 w-12 rounded-lg bg-slate-900 text-xs text-white',
          size === 'sm' &&
            (active ? 'h-8 w-11 rounded-md bg-brand-600 text-[11px] text-white' : 'h-8 w-11 rounded-md bg-slate-100 text-[11px] text-slate-700'),
        )}
      >
        {upper}
      </span>
    );
  }

  const src = stage === 'static' ? `/assets/logos/${encodeURIComponent(upper)}.png` : `/api/logo/${encodeURIComponent(upper)}`;

  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center overflow-hidden bg-white select-none',
        size === 'lg' && 'h-12 w-16 rounded-xl border border-slate-200 p-1.5 sm:h-14 sm:w-24 sm:p-2',
        size === 'md' && 'h-9 w-12 rounded-lg border border-slate-200 p-1',
        size === 'sm' &&
          cx('h-8 w-11 rounded-md border p-1', active ? 'border-brand-300' : 'border-slate-200'),
      )}
    >
      <img
        src={src}
        alt={name ?? upper}
        loading={size === 'lg' ? 'eager' : 'lazy'}
        decoding="async"
        className="max-h-full max-w-full object-contain"
        onLoad={() => {
          if (stage === 'api') fetchedViaApi.add(upper);
        }}
        onError={() => {
          if (stage === 'static' && hasLogo === undefined) {
            setStage('api');
          } else {
            knownMissing.add(upper);
            setStage('none');
          }
        }}
      />
    </span>
  );
});
