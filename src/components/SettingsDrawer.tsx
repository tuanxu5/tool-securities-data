import { useEffect, useState } from 'react';
import { Clock, FileSpreadsheet, History, Loader2, Save, Settings2, X } from 'lucide-react';
import type { UpdateLogEntry } from '@shared/types.ts';
import { api, type SettingsWithSchedule } from '../lib/api.ts';
import { cx, fmtDateTime } from '../lib/format.ts';
import { useToast } from './Toast.tsx';

const CRON_PRESETS = [
  { value: '*/30 7-22 * * *', label: 'Mỗi 30 phút (7h–22h)' },
  { value: '*/10 7-22 * * *', label: 'Mỗi 10 phút (7h–22h)' },
  { value: '30 18 * * *', label: 'Hằng ngày lúc 18:30' },
  { value: '0 8,20 * * *', label: '2 lần/ngày (8:00 & 20:00)' },
  { value: '0 */6 * * *', label: 'Mỗi 6 giờ' },
  { value: '0 19 * * 1-5', label: '19:00 các ngày trong tuần' },
  { value: '0 9 * * 1', label: 'Sáng thứ Hai hằng tuần' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  settings?: SettingsWithSchedule;
  onSaved: (s: SettingsWithSchedule) => void;
}

export function SettingsDrawer({ open, onClose, settings, onSaved }: Props) {
  const toast = useToast();
  const [draft, setDraft] = useState(settings);
  const [watchText, setWatchText] = useState('');
  const [log, setLog] = useState<UpdateLogEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  // đồng bộ bản nháp mỗi khi mở drawer
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && settings) {
      setDraft(settings);
      setWatchText(settings.watchlist.join(', '));
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .log()
      .then((l) => alive && setLog(l))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open || !draft) return null;
  const isPreset = CRON_PRESETS.some((p) => p.value === draft.cron);

  const save = async () => {
    setSaving(true);
    try {
      const watchlist = watchText
        .split(/[\s,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const s = await api.saveSettings({
        autoUpdate: draft.autoUpdate,
        cron: draft.cron,
        excelPath: draft.excelPath,
        excelPerTickerSheets: draft.excelPerTickerSheets,
        requestDelayMs: draft.requestDelayMs,
        watchlist,
      });
      onSaved(s);
      toast('success', 'Đã lưu cài đặt', s.autoUpdate ? `Tự động cập nhật: ${s.cron}` : 'Đã tắt tự động cập nhật');
    } catch (e) {
      toast('error', 'Lưu thất bại', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const writeExcel = async () => {
    setWriting(true);
    try {
      const r = await api.exportToDisk();
      toast('success', `Đã ghi file Excel (${r.count} mã)`, r.path);
    } catch (e) {
      toast('error', 'Không ghi được Excel', (e as Error).message);
    } finally {
      setWriting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 animate-fade-in bg-slate-900/25" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-lg animate-slide-in flex-col border-l border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="flex items-center gap-2 font-semibold text-slate-800">
            <Settings2 className="size-5 text-brand-500" /> Cài đặt & tự động cập nhật
          </h2>
          <button className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X className="size-4" />
          </button>
        </div>
        <div className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <section className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-slate-200 p-4">
              <span>
                <span className="block text-sm font-semibold text-slate-800">Tự động cập nhật theo lịch</span>
                <span className="text-xs text-slate-500">
                  Kiểm tra Vietstock, có quý mới thì <b>thêm cột</b> và ghi lại file Excel.
                </span>
              </span>
              <Toggle checked={draft.autoUpdate} onChange={(v) => setDraft({ ...draft, autoUpdate: v })} />
            </label>
            <div className={cx('space-y-2', !draft.autoUpdate && 'pointer-events-none opacity-50')}>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Clock className="size-3.5" /> Lịch chạy (giờ Việt Nam)
              </span>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {CRON_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    onClick={() => setDraft({ ...draft, cron: p.value })}
                    className={cx(
                      'rounded-xl border px-3 py-2 text-left text-xs font-medium transition',
                      draft.cron === p.value ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                value={draft.cron}
                onChange={(e) => setDraft({ ...draft, cron: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none"
                placeholder="cron: phút giờ ngày tháng thứ"
              />
              {!isPreset && <p className="text-[11px] text-slate-400">Biểu thức cron tuỳ chỉnh</p>}
            </div>
          </section>

          <section className="space-y-2">
            <span className="text-xs font-semibold text-slate-500">Danh mục theo dõi (cách nhau bởi dấu phẩy)</span>
            <textarea
              value={watchText}
              onChange={(e) => setWatchText(e.target.value.toUpperCase())}
              rows={4}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none"
            />
          </section>

          <section className="space-y-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <FileSpreadsheet className="size-3.5" /> File Excel tự động
            </span>
            <input
              value={draft.excelPath}
              onChange={(e) => setDraft({ ...draft, excelPath: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none"
            />
            <label className="flex items-center justify-between gap-3 text-sm text-slate-600">
              Kèm sheet số liệu gốc cho từng mã
              <Toggle checked={draft.excelPerTickerSheets} onChange={(v) => setDraft({ ...draft, excelPerTickerSheets: v })} />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-slate-600">
              Giãn cách giữa các request (ms)
              <input
                type="number"
                min={150}
                step={50}
                value={draft.requestDelayMs}
                onChange={(e) => setDraft({ ...draft, requestDelayMs: Number(e.target.value) })}
                className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs"
              />
            </label>
            {settings?.schedule.lastExport && (
              <p className="text-[11px] text-slate-400">
                File được ghi lại tự động mỗi khi số liệu thay đổi · lần gần nhất {fmtDateTime(settings.schedule.lastExport.at)}
              </p>
            )}
            <button className="btn-ghost w-full" onClick={writeExcel} disabled={writing}>
              {writing ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
              Ghi file Excel ra đĩa ngay
            </button>
          </section>

          <section className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <History className="size-3.5" /> Nhật ký cập nhật
            </span>
            {log.length === 0 && <p className="text-xs text-slate-400">Chưa có lần cập nhật nào.</p>}
            <ol className="space-y-2">
              {log.slice(0, 20).map((l, i) => (
                <li key={i} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{fmtDateTime(l.at)}</span>
                    <span
                      className={cx(
                        'rounded-full px-1.5 font-semibold',
                        l.source === 'auto' ? 'bg-brand-50 text-brand-600' : 'bg-slate-200 text-slate-600',
                      )}
                    >
                      {l.source === 'auto' ? 'Tự động' : 'Thủ công'}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-slate-600">{l.message}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button className="btn-ghost" onClick={onClose}>
            Đóng
          </button>
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Lưu cài đặt
          </button>
        </div>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.preventDefault();
        onChange(!checked);
      }}
      className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-brand-600' : 'bg-slate-300')}
    >
      <span className={cx('absolute top-0.5 size-5 rounded-full bg-white transition-all', checked ? 'left-5.5' : 'left-0.5')} />
    </button>
  );
}
