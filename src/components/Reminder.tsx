import { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useApi } from '../lib/api';
import { useAppConfig } from '../lib/app-config';
import { cn } from '../lib/utils';
import { askWriteAccess, isTma, openUrl } from '../tma/sdk';
import { useToast } from './Toast';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { field } from './ui/field';

/** GET /api/me/reminder */
export interface ReminderState {
  enabled: boolean;
  /** Toshkent vaqti, "09:00" */
  time: string;
  /** Keyingi xabarda nechta xato bo'ladi. 0 — ochiq xato yo'q, xabar kelmaydi */
  count: number;
  /** Imtihon rejasi bor: xabar xatolar emas, bugungi reja haqida */
  plan: boolean;
  /** Keyingi xabar: 0 — bugun, 1 — ertaga */
  next: 0 | 1;
}

/** "Bot har kuni 09:00 da ..." davomi */
export const reminderText = (plan: boolean) => (plan ? "bugungi rejangizni yozadi. Reja bajarilgan bo'lsa, xabar kelmaydi." : 'takrorlanadigan xatolaringizni yuboradi. Xato qolmasa, xabar kelmaydi.');

/** 06:00 dan 23:30 gacha, yarim soatdan */
const TIMES = Array.from({ length: 36 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** undefined: hali kelmagan yoki kelmadi */
export function useReminder(on = true) {
  const api = useApi();
  const [reminder, setReminder] = useState<ReminderState>();
  useEffect(() => {
    if (!on) return;
    let alive = true;
    api('GET', '/api/me/reminder').then((d) => { if (alive) setReminder(d.reminder); }).catch(() => {});
    return () => { alive = false; };
  }, [api, on]);
  const save = useCallback(async (enabled: boolean, time: string) => {
    const put = () => api('PUT', '/api/me/reminder', { enabled, time });
    let d;
    try { d = await put(); } catch (e: any) {
      // Bot chatini ochmagan odam: Telegram'ning o'z oynasida bir marta ruxsat so'raladi
      if (e.code !== 'BOT_CLOSED' || !(await askWriteAccess())) throw e;
      d = await put();
    }
    setReminder(d.reminder);
    return d.reminder as ReminderState;
  }, [api]);
  return { reminder, save };
}

type Save = ReturnType<typeof useReminder>['save'];

/** Vaqtni tanlash, yoqish va o'chirish */
export function ReminderDialog({ reminder, save, onClose }: { reminder: ReminderState; save: Save; onClose: () => void }) {
  const toast = useToast();
  const bot = useAppConfig()?.telegramBotUsername;
  const [time, setTime] = useState(reminder.time);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [busy, setBusy] = useState<'on' | 'off' | null>(null);
  const times = TIMES.includes(reminder.time) ? TIMES : [...TIMES, reminder.time].sort();

  const send = async (enabled: boolean) => {
    setBusy(enabled ? 'on' : 'off');
    setError(null);
    try {
      const r = await save(enabled, time);
      toast.success(enabled ? `Eslatma yoqildi: ${r.next ? 'ertaga' : 'bugun'} ${r.time} da.` : "Eslatma o'chirildi.");
      onClose();
    } catch (e: any) {
      setError(e);
      setBusy(null);
    }
  };
  return (
    <Dialog
      title="Kunlik eslatma"
      onClose={busy ? undefined : onClose}
      actions={<>
        {reminder.enabled && <button type="button" disabled={busy !== null} onClick={() => send(false)} className="mr-auto min-h-11 font-bold text-red hover:underline disabled:opacity-50">O'chirish</button>}
        <Button variant="outline" size="sm" disabled={busy !== null} onClick={onClose}>Yopish</Button>
        <Button size="sm" loading={busy === 'on'} disabled={busy !== null} onClick={() => send(true)}>{reminder.enabled ? 'Saqlash' : 'Yoqish'}</Button>
      </>}
    >
      <p>Bot har kuni tanlagan vaqtingizda {reminderText(reminder.plan)}</p>
      <label className="mt-4 block font-semibold text-ink">Vaqti, Toshkent bo'yicha
        <select value={time} onChange={(e) => setTime(e.target.value)} className={cn(field, 'mt-1.5 min-h-12 font-mono')}>
          {times.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <div role="alert" className={cn(error && 'mt-4')}>
        {error && <p className="font-semibold text-red">{error.message}</p>}
        {error?.code === 'BOT_CLOSED' && bot && <button type="button" onClick={() => openUrl(`https://t.me/${bot}`)} className="mt-1 min-h-11 font-bold text-link underline underline-offset-3">Botni ochish</button>}
      </div>
    </Dialog>
  );
}

/** Natija ekranidagi qator (docs/design, 06). Takrorlanadigan xato ham, reja ham bo'lmasa, hech narsa ko'rinmaydi. */
export function ReminderNote({ className }: { className?: string }) {
  const { reminder, save } = useReminder();
  const [open, setOpen] = useState(false);
  if (!reminder?.count && !reminder?.plan) return null;
  return (
    <div className={cn('flex items-start gap-3 rounded-[18px] border-[1.5px] border-dashed border-pen/50 px-4 py-3 print:hidden', !isTma() && 'bg-paper', className)}>
      <BellRing className="mt-0.5 size-5 shrink-0 text-link" aria-hidden="true" />
      <p className="min-w-0 leading-snug">
        {reminder.enabled
          ? `${reminder.next ? 'Ertaga' : 'Bugun'} ${reminder.time} da bot ${reminder.plan ? 'bugungi rejangizni yozadi' : `${reminder.count} ta xatoingizni yuboradi`}.`
          : `Bot har kuni ${reminder.plan ? 'bugungi rejani yozib' : 'xatolaringizni yuborib'} tursinmi?`}{' '}
        <button type="button" onClick={() => setOpen(true)} className="-my-2.5 inline-flex min-h-11 items-center font-bold text-link hover:underline">{reminder.enabled ? "Vaqtni o'zgartirish" : 'Eslatmani yoqish'}</button>
      </p>
      {open && <ReminderDialog reminder={reminder} save={save} onClose={() => setOpen(false)} />}
    </div>
  );
}
