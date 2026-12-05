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
 * Dữ liệu BCTC "luôn mới nhất": hiển thị ngay dữ liệu đã lưu, đồng thời lấy mới từ Vietstock
 * mỗi lần vào trang / đổi mã / quay lại tab.
 */
export function useLiveStock(code: string, term: TermType, onNewPeriods?: (periods: string[]) => void) {
  const key = `stock:${code}:${term}`;
  const [state, setState] = useState<LiveState>(() => ({ data: cache.get(key) as StockView | undefined, refreshing: true }));
  const [tick, setTick] = useState(0);
  const cbRef = useRef(onNewPeriods);
  useEffect(() => {
    cbRef.current = onNewPeriods;
  });

  useEffect(() => {
    let alive = true;
    let freshDone = false;
    Promise.resolve().then(() => {
      if (!alive) return;
      setState((s) => ({
        data: (cache.get(key) as StockView | undefined) ?? (s.data?.code === code && s.data.term === term ? s.data : undefined),
        refreshing: true,
        freshAt: s.data?.code === code ? s.freshAt : undefined,
      }));
    });
    // 1) dữ liệu đã lưu – hiển thị tức thì
    if (!cache.has(key)) {
      api
        .stock(code, term, 'cache')
        .then((d) => {
          if (!alive || freshDone) return;
          cache.set(key, d);
          setState((s) => ({ ...s, data: d }));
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
        setState({ data: d, refreshing: false, freshAt: Date.now() });
        if (d.justAdded?.length) cbRef.current?.(d.justAdded);
      })
      .catch((e: Error) => {
        if (alive) setState((s) => ({ ...s, refreshing: false, error: e.message }));
      });
    return () => {
      alive = false;
    };
  }, [key, code, term, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  useOnRefocus(refresh, 60_000);
  return { ...state, refresh };
}

/** Giá hiện tại: lấy khi vào trang/đổi mã/quay lại tab; trong giờ giao dịch tự làm mới mỗi 20 giây */
export function useQuote(code: string) {
  const [quote, setQuote] = useState<Quote | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .quote(code)
      .then((q) => {
        if (!alive) return;
        setQuote(q);
        setError(undefined);
      })
      .catch((e: Error) => alive && setError(e.message));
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
  const current = quote?.code === code ? quote : undefined;
  return { quote: current, error, refresh };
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

  const start = useCallback(async () => {
    const j = await api.syncWatchlist();
    setJob(j);
  }, []);
  const cancel = useCallback(async () => {
    if (jobId) await api.cancelSync(jobId);
  }, [jobId]);

  return { job, running, start, cancel };
}
