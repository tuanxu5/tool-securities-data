import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { cx } from '../lib/format.ts';

type Kind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  kind: Kind;
  title: string;
  desc?: string;
}

const Ctx = createContext<(kind: Kind, title: string, desc?: string) => void>(() => undefined);

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(Ctx);

let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Kind, title: string, desc?: string) => {
    const id = ++seq;
    setItems((s) => [...s, { id, kind, title, desc }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2">
        {items.map((t) => {
          const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? TriangleAlert : Info;
          return (
            <div
              key={t.id}
              className="pointer-events-auto flex animate-fade-in items-start gap-3 rounded-xl border border-slate-300 bg-white p-3.5"
            >
              <Icon
                className={cx(
                  'mt-0.5 size-5 shrink-0',
                  t.kind === 'success' && 'text-emerald-500',
                  t.kind === 'error' && 'text-rose-500',
                  t.kind === 'info' && 'text-brand-500',
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800">{t.title}</p>
                {t.desc && <p className="mt-0.5 text-xs break-words text-slate-500">{t.desc}</p>}
              </div>
              <button
                className="text-slate-400 hover:text-slate-600"
                onClick={() => setItems((s) => s.filter((x) => x.id !== t.id))}
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
