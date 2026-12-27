import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Layers, RotateCcw, Trophy } from 'lucide-react';
import { cn } from '../lib/utils';
import { ReminderNote } from '../components/Reminder';
import { RoomPlace, type Place } from '../components/RoomPlace';
import { NewSeals } from '../components/Seals';
import { Button } from '../components/ui/Button';
import { ScoreCircle } from '../components/ui/ScoreCircle';
import { useMainButton, useSecondaryButton } from './hooks';
import type { Section } from './sections';
import { percentText } from '../../shared/percent';
import type { SealId } from '../../shared/seals';

interface ResultViewProps {
  title: string;
  /** Faqat o'z testida */
  ticket?: number | null;
  score: number;
  total: number;
  percent: number;
  seconds: number;
  verdict: string;
  sections: Section[];
  /** Takrorlanadigan savollar soni */
  wrong: number;
  /** Hamma testdagi xatolar mashqi */
  mixed: boolean;
  again: string;
  againText: string;
  /** Shu urinishda olingan muhrlar */
  seals: SealId[];
  starting: boolean;
  onRepeat: () => void;
  onAgain: () => void;
  onShare: () => void;
  links: { flashcards?: string; ranking?: string };
  /** Shu testning guruh xonasidagi o'rin */
  room?: (Place & { id: string }) | null;
  /** Savollar ro'yxati */
  children: ReactNode;
}

const spent = (s: number) => (s < 60 ? `${s} soniya` : [s >= 3600 && `${Math.floor(s / 3600)} soat`, Math.floor((s % 3600) / 60) > 0 && `${Math.floor((s % 3600) / 60)} daq`].filter(Boolean).join(' '));

/** Mini App'da natija (docs/design, 06) */
export default function ResultView(p: ResultViewProps) {
  const weak = p.sections.filter((s) => s.weak).length;
  const repeat = p.wrong > 0 && !p.mixed;
  useMainButton({
    text: repeat ? `${p.wrong} xatoni takrorlash` : p.mixed && !p.wrong ? 'Qaytadan yechish' : p.againText,
    loading: p.starting,
    onClick: repeat ? p.onRepeat : p.onAgain,
  });
  const native = useSecondaryButton({ text: 'Ulashish', onClick: p.onShare });
  const card = 'rounded-[18px] border border-line bg-paper px-4 py-3.5';
  const quiet = 'flex min-h-11 items-center gap-2 font-bold text-link';

  return (
    <div className="flex flex-col gap-3.5 px-4 pt-4 sm:mx-auto sm:w-full sm:max-w-[640px]">
      <section aria-label="Natija" className="flex flex-col items-center gap-2.5 rounded-card border border-line bg-paper bg-grid-paper px-4 pt-4.5 pb-4 text-center">
        <p className="max-w-full text-[15px] font-semibold break-words text-ink-3">{p.title}{p.ticket ? ` · chipta ${String(p.ticket).padStart(2, '0')}` : ''}</p>
        <ScoreCircle className="h-30 w-50" value={<span className="text-[50px]">{percentText(p.percent, p.score)}%</span>} label={`Natija: ${percentText(p.percent, p.score)} foiz, ${p.total} tadan ${p.score} ta to'g'ri`} />
        <p className="font-mono text-[15px] text-ink-2">{p.score} / {p.total} to'g'ri · {spent(p.seconds)}</p>
        <h1 className="max-w-[300px] text-base leading-snug">
          {p.verdict}.{weak > 0 && <> <b>{weak} ta bo'lim</b> yakuniy nazoratdan oldin mustahkamlanishi kerak.</>}
        </h1>
      </section>

      {p.sections.length > 0 && (
        <section aria-labelledby="bolimlar" className={card}>
          <h2 id="bolimlar" className="text-base font-extrabold">Bo'limlar bo'yicha</h2>
          <ul className="mt-3 flex flex-col gap-2.5">
            {p.sections.map((s) => (
              <li key={s.from} className="grid grid-cols-[1fr_96px_44px] items-center gap-2.5 text-[15px]">
                <span className={cn('flex items-center gap-2', s.weak && 'font-bold')}>
                  <span aria-hidden="true" className="w-2 text-center font-extrabold text-red">{s.weak ? '!' : ''}</span>{s.from}–{s.to}-savol
                </span>
                <span aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-line/60"><span className={cn('rounded-full', s.weak ? 'bg-red-solid' : 'bg-pen')} style={{ width: `${s.percent}%` }} /></span>
                <span className={cn('text-right font-mono font-bold', s.weak && 'text-red')}>{s.percent}%</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NewSeals ids={p.seals} />
      {p.room && <RoomPlace room={p.room} percent={p.percent} />}
      <ReminderNote />

      <nav aria-label="Keyingi amallar" className="flex flex-wrap gap-x-6">
        {!p.mixed && p.wrong > 0 && <button type="button" onClick={p.onAgain} className={quiet}><RotateCcw className="size-5" aria-hidden="true" />{p.againText}</button>}
        {p.links.flashcards && <Link to={p.links.flashcards} className={quiet}><Layers className="size-5" aria-hidden="true" />Kartochkalar</Link>}
        {p.links.ranking && <Link to={p.links.ranking} className={quiet}><Trophy className="size-5" aria-hidden="true" />Test reytingi</Link>}
      </nav>
      {!native && <Button variant="outline" onClick={p.onShare}>Ulashish</Button>}
      {p.children}
    </div>
  );
}
