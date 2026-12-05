import { useCallback, useEffect, useRef, useState } from 'react';
import type { Quote, StockView, SyncJob, TermType } from '@shared/types.ts';
import { isTradingHours } from '@shared/metrics.ts';
import { api } from '../lib/api.ts';

interface QueryState<T> {
  data?: T;
  error?: string;
  loading: boolean;
}

/** Hook tải dữ liệu đơn giản có cache theo key */
const cache = new Map<string, unknown>();

export function useQuery<T>(key: string | null, fn: () => Promise<T>) {
  const [state, setState] = useState<QueryState<T>>(() => ({
    data: key ? (cache.get(key) as T | undefined) : undefined,
    loading: !!key && !cache.has(key),
  }));
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    if (!key) return;
    let alive = true;
    Promise.resolve()
      .then(() => {
        if (alive) setState((s) => ({ data: (cache.get(key) as T | undefined) ?? s.data, loading: true }));
        return fnRef.current();
      })
      .then((data) => {
        cache.set(key, data);
        if (alive) setState({ data, loading: false });
      })
      .catch((e: Error) => {
        if (alive) setState((s) => ({ ...s, error: e.message, loading: false }));
      });
    return () => {
      alive = false;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const mutate = useCallback(
    (data: T) => {
      if (key) cache.set(key, data);
      setState({ data, loading: false });
    },
    [key],
  );
  return { ...state, reload, mutate };
}

export function useStock(code: string | null, term: TermType) {
  return useQuery(code ? `stock:${code}:${term}` : null, () => api.stock(code!, term));
}

/** Khi quay lại tab (sau ít nhất `minGapMs`) thì gọi `fn` */
function useOnRefocus(fn: () => void, minGapMs: number) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    let last = Date.now();
    const h = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > minGapMs) {
        last = Date.now();
        fnRef.current();
      }
    };
    document.addEventListener('visibilitychange', h);
    window.addEventListener('focus', h);
    return () => {
      document.removeEventListener('visibilitychange', h);
      window.removeEventListener('focus', h);
    };
  }, [minGapMs]);
}

interface LiveState {
  data?: StockView;
  error?: string;
  /** đang lấy mới từ Vietstock */
  refreshing: boolean;
  /** thời điểm lấy mới thành công gần nhất */
  freshAt?: number;
}

/**
 * Dữ liệu BCTC "luôn mới nhất":
 * - Nếu đã có trong bộ nhớ đệm -> trả về ĐỒNG BỘ ngay trong frame đầu (không nháy skeleton 1 frame).
 * - Khi chỉ đổi Quý <-> Năm trên cùng 1 mã -> giữ nguyên view cũ mờ nhẹ trong vài chục ms chờ tải, không giật layout.
 * - Đồng thời lấy mới từ Vietstock mỗi lần vào trang / đổi mã / quay lại tab.
 */
export function useLiveStock(code: string, term: TermType, onNewPeriods?: (periods: string[]) => void) {
  const key = `stock:${code}:${term}`;
  const cached = cache.get(key) as StockView | undefined;
  const [state, setState] = useState<LiveState>(() => ({ data: cached, refreshing: true }));
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setState((s) => ({
      data: cached ?? (s.data?.code === code ? s.data : undefined),
      error: undefined,
      refreshing: true,
      freshAt: s.data?.code === code ? s.freshAt : undefined,
    }));
  }

  const [tick, setTick] = useState(0);
  const cbRef = useRef(onNewPeriods);
  useEffect(() => {
    cbRef.current = onNewPeriods;
  });

  useEffect(() => {
    let alive = true;
    let freshDone = false;
    // 1) dữ liệu đã lưu trên đĩa – hiển thị tức thì nếu chưa có trong RAM
    if (!cache.has(key)) {
      api
        .stock(code, term, 'cache')
        .then((d) => {
          if (!alive || freshDone) return;
          cache.set(key, d);
          setState((s) => ({ ...s, data: d, error: undefined }));
        })
        .catch(() => undefined);
    }
    // 2) lấy mới nhất từ Vietstock
    api
      .stock(code, term, 'fresh')
      .then((d) => {
        freshDone = true;
        cache.set(key, d);
        if (!alive) return;
        setState({ data: d, error: undefined, refreshing: false, freshAt: Date.now() });
        if (d.justAdded?.length) cbRef.current?.(d.justAdded);
      })
      .catch((e: Error) => {
        if (alive) setState((s) => ({ ...s, refreshing: false, error: e.message }));
      });
    return () => {
      alive = false;
    };
  }, [key, code, term, tick]);

  const refresh = useCallback(() => {
    setState((s) => ({ ...s, refreshing: true }));
    setTick((t) => t + 1);
  }, []);
  useOnRefocus(refresh, 60_000);
  const data = cached ?? (state.data?.code === code ? state.data : undefined);
  const switchingTerm = !!data && data.term !== term;
  return { data, error: state.error, refreshing: state.refreshing, switchingTerm, freshAt: state.freshAt, refresh };
}

const quoteMemCache = new Map<string, Quote>();

/** Giá hiện tại: có cache RAM để đổi mã không bị nhảy layout + loading flag cho QuoteSkeleton */
export function useQuote(code: string) {
  const cached = quoteMemCache.get(code);
  const [quote, setQuote] = useState<Quote | undefined>(cached);
  const [errorCode, setErrorCode] = useState<string | undefined>();
  const [prevCode, setPrevCode] = useState(code);
  if (code !== prevCode) {
    setPrevCode(code);
    setQuote(cached);
  }
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .quote(code)
      .then((q) => {
        quoteMemCache.set(code, q);
        if (!alive) return;
        setQuote(q);
        setErrorCode(undefined);
      })
      .catch(() => alive && setErrorCode(code));
    return () => {
      alive = false;
    };
  }, [code, tick]);

  useEffect(() => {
    const t = setInterval(() => {
      if (isTradingHours() && document.visibilityState === 'visible') setTick((x) => x + 1);
    }, 20_000);
    return () => clearInterval(t);
  }, []);

  const refresh = useCallback(() => setTick((x) => x + 1), []);
  useOnRefocus(refresh, 15_000);
  const current = quote?.code === code ? quote : cached;
  const loading = !current && errorCode !== code;
  return { quote: current, loading, refresh };
}

const prefetchInflight = new Set<string>();

/** Nạp trước dữ liệu đã lưu trên đĩa vào RAM khi rê chuột / chạm nhẹ để bấm mở 0ms */
export function prefetchStock(code: string, term: TermType) {
  const key = `stock:${code.toUpperCase()}:${term}`;
  if (cache.has(key) || prefetchInflight.has(key)) return;
  prefetchInflight.add(key);
  api
    .stock(code, term, 'cache')
    .then((d) => cache.set(key, d))
    .catch(() => undefined)
    .finally(() => prefetchInflight.delete(key));
}

export function invalidateStock(code: string) {
  for (const k of [...cache.keys()]) if (k.startsWith(`stock:${code}:`)) cache.delete(k);
}

/** Theo dõi job đồng bộ chạy nền (poll mỗi 1,2s khi đang chạy) */
export function useSyncJob(onFinish?: (job: SyncJob) => void) {
  const [job, setJob] = useState<SyncJob | null>(null);
  const finishRef = useRef(onFinish);
  useEffect(() => {
    finishRef.current = onFinish;
  });

  useEffect(() => {
    let alive = true;
    api
      .syncStatus()
      .then((j) => alive && setJob(j))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const running = job?.status === 'running';
  const jobId = job?.id;
  useEffect(() => {
    if (!running || !jobId) return;
    const t = setInterval(async () => {
      try {
        const j = await api.syncStatus(jobId);
        setJob(j);
        if (j && j.status !== 'running') finishRef.current?.(j);
      } catch {
        /* ignore */
      }
    }, 1200);
    return () => clearInterval(t);
  }, [running, jobId]);

  // khi rảnh: 20 giây hỏi 1 lần để phát hiện job do lịch tự động (cron) khởi chạy
  useEffect(() => {
    if (running) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const j = await api.syncStatus();
        if (j?.status === 'running') setJob(j);
      } catch {
        /* ignore */
      }
    }, 20_000);
    return () => clearInterval(t);
  }, [running]);

  const start = useCallback(async () => {
    const j = await api.syncWatchlist();
    setJob(j);
  }, []);
  const cancel = useCallback(async () => {
    if (jobId) await api.cancelSync(jobId);
  }, [jobId]);

  return { job, running, start, cancel };
}
