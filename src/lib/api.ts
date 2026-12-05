import type { Quote, Settings, StockView, SyncJob, TermType, TickerInfo, UpdateLogEntry } from '@shared/types.ts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    try {
      const j = await res.json();
      if (j?.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export type SettingsWithSchedule = Settings & {
  schedule: { active: boolean; cron?: string; lastExport?: { at: string; path: string; count: number } };
};

export const api = {
  tickers: () => request<TickerInfo[]>('/api/tickers'),
  /** mode: 'cache' = dữ liệu đã lưu (nhanh) · 'fresh' = lấy mới nhất từ Vietstock (bỏ qua nếu vừa lấy < 60s) */
  stock: (code: string, term: TermType, mode: 'cache' | 'fresh' = 'cache') =>
    request<StockView>(`/api/stocks/${encodeURIComponent(code)}?term=${term}${mode === 'fresh' ? '&fresh=1' : ''}`),
  quote: (code: string) => request<Quote>(`/api/quote/${encodeURIComponent(code)}`),
  syncStock: (code: string, full = false) =>
    request<{ code: string; addedQuarters: string[]; lastSyncAt: string; full: boolean }>(
      `/api/stocks/${encodeURIComponent(code)}/sync${full ? '?full=1' : ''}`,
      { method: 'POST' },
    ),
  settings: () => request<SettingsWithSchedule>('/api/settings'),
  saveSettings: (patch: Partial<Settings>) =>
    request<SettingsWithSchedule>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  syncWatchlist: () => request<SyncJob>('/api/sync/watchlist', { method: 'POST' }),
  syncStatus: (id?: string) => request<SyncJob | null>(`/api/sync/status${id ? `?id=${id}` : ''}`),
  cancelSync: (id: string) => request<{ ok: boolean }>(`/api/sync/${id}/cancel`, { method: 'POST' }),
  log: () => request<UpdateLogEntry[]>('/api/log'),
  exportToDisk: () => request<{ path: string; count: number }>('/api/export/excel/disk', { method: 'POST' }),
  excelUrl: (opts: { codes?: string[]; focus?: string; metric?: string; perTicker?: boolean }) => {
    const q = new URLSearchParams();
    if (opts.codes?.length) q.set('codes', opts.codes.join(','));
    if (opts.focus) q.set('focus', opts.focus);
    if (opts.metric) q.set('metric', opts.metric);
    if (opts.perTicker != null) q.set('perTicker', opts.perTicker ? '1' : '0');
    return `/api/export/excel?${q}`;
  },
};
