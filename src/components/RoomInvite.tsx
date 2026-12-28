import { useState, type ReactNode } from 'react';
import { Users } from 'lucide-react';
import { useAppConfig } from '../lib/app-config';
import { cn } from '../lib/utils';
import { isTma, openUrl } from '../tma/sdk';
import { CountPicker } from './ExamSetup';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { field } from './ui/field';
import { ASK_FROM, MAX_MINUTES, minutesFor, roomParam, type RoomSetup } from '../../shared/exam';

interface RoomQuiz { id: string; visibility?: string; total_questions?: number; time_limit_minutes?: number }
const LABEL = <><Users className="size-5" aria-hidden="true" />Guruh xonasi ochish</>;

/**
 * "Guruh xonasi ochish": Telegram guruhni tanlatadi, bot unga qo'shilib, xona xabarini yuboradi. Yopiq testda ko'rsatilmaydi.
 * Katta testda avval savol soni va vaqt tanlanadi: xonada hammaga bir xil bo'ladi.
 */
export default function RoomInvite({ quiz }: { quiz: RoomQuiz }) {
  const config = useAppConfig();
  const [open, setOpen] = useState(false);
  if (!config?.hasTelegramBot || quiz.visibility === 'private' || quiz.total_questions === 0) return null;
  const url = (setup?: RoomSetup) => `https://t.me/${config.telegramBotUsername}?startgroup=${roomParam(quiz.id, setup)}`;
  if ((quiz.total_questions || 0) <= ASK_FROM) return <GroupLink url={url()} variant="outline">{LABEL}</GroupLink>;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>{LABEL}</Button>
      {open && <Setup quiz={quiz} url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

function GroupLink({ url, variant, onClick, children }: { url: string; variant?: 'outline'; onClick?: () => void; children: ReactNode }) {
  return isTma()
    ? <Button variant={variant} size="sm" onClick={() => { openUrl(url); onClick?.(); }}>{children}</Button>
    : <Button variant={variant} size="sm" href={url} target="_blank" rel="noreferrer" onClick={onClick}>{children}</Button>;
}

function Setup({ quiz, url, onClose }: { quiz: RoomQuiz; url: (setup: RoomSetup) => string; onClose: () => void }) {
  const total = quiz.total_questions!;
  const [count, setCount] = useState('');
  const [minutes, setMinutes] = useState('');
  const n = Math.min(Number(count) || total, total);
  const all = n === total;
  const auto = minutesFor(quiz.time_limit_minutes || 0, total, n);
  const setup: RoomSetup = {
    ...(!all && { count: n }),
    ...(minutes !== '' ? { minutes: Math.min(Number(minutes), MAX_MINUTES) } : !all && auto ? { minutes: auto } : {}),
  };
  return (
    <Dialog
      title="Guruh xonasi"
      onClose={onClose}
      className="w-[min(520px,calc(100vw-32px))]"
      actions={<><Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button><GroupLink url={url(setup)} onClick={onClose}>Guruhni tanlash</GroupLink></>}
    >
      <p className="mb-3 font-semibold text-ink">Har kimga nechta savol tushsin?</p>
      <CountPicker value={count} total={total} onChange={setCount} />
      <label className="mt-4 flex items-center gap-2.5 font-semibold text-ink">Vaqt
        <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder={auto ? String(auto) : '—'} aria-label="Vaqt, daqiqa" className={cn(field, 'min-h-12 w-24 text-center font-mono font-bold')} />daqiqa
      </label>
      <p className="mt-4">{all ? 'Hammaga testning hamma savoli tushadi.' : `Savollar tasodifiy olinadi: hammaga ${n} tadan, o'zi esa har kimda har xil.`} Muddatni xona ochilgach, uning sahifasida qo'yasiz.</p>
    </Dialog>
  );
}
