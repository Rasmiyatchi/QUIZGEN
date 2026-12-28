import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Flag, Info, LayoutGrid, Shuffle, SlidersHorizontal } from 'lucide-react';
import { cn } from '../lib/utils';
import type { AnswerState } from '../components/ui/AnswerOption';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Choice, Pictures } from '../components/ui/Picture';
import { QuestionMap, type MapCell } from '../components/ui/QuestionMap';
import { Segments } from '../components/ui/Segments';
import { textBeside, type WithImages } from '../../shared/media';
import { useMainButton, useNoVerticalSwipes, useSecondaryButton } from './hooks';

type Mode = 'study' | 'exam' | 'retry_wrong';
const MODE_NAME: Record<Mode, string> = { exam: 'Imtihon rejimi', study: "O'rganish rejimi", retry_wrong: 'Xatolar ustida ishlash' };

interface QuizViewProps {
  title: string;
  mode: Mode;
  /** Reja yoki daftardan ochilgan mashq nomi: rejim o'rnida yoziladi */
  drill?: string;
  question: WithImages & { question: string; options: string[] };
  at: number;
  total: number;
  done: number;
  cells: MapCell[];
  /** Tanlangan variant, -1 — javob yo'q */
  mine: number;
  stateOf: (option: number) => AnswerState;
  /** O'rganish rejimida javob tekshirilgan */
  revealed: boolean;
  checking: boolean;
  hint: string;
  note: string | null;
  /** O'rganishda javobdan keyin: talaba izohi yoki AI izohi */
  help?: ReactNode;
  flagged: boolean;
  /** Bu savolda oldin adashgan */
  mistaken: boolean;
  /** Qolgan yoki sarflangan vaqt. O'rganishda vaqt ko'rsatilmaydi */
  time: { text: string; low: boolean } | null;
  offline: boolean;
  onPick: (option: number) => void;
  onGo: (index: number) => void;
  onFlag: () => void;
  onFinish: () => void;
  /** Rejim almashtirish va aralashtirish. Xatolar mashqida yo'q */
  onStart?: (options: { mode: 'study' | 'exam'; shuffle?: boolean }) => void;
  /** Boshlash oynasiga qaytish. Kichik testda va xonada yo'q */
  onSetup?: () => void;
  /** Savollar soni tanlangan: aralashtirish o'rniga yangilari olinadi */
  redraw?: boolean;
}

/** Mini App'da test yechish (docs/design, 05). "Keyingi savol" va "Belgilash" Telegram'ning pastki tugmalarida. */
export default function QuizView(p: QuizViewProps) {
  const { at, total, mode, cells } = p;
  const [map, setMap] = useState(false);
  const study = mode === 'study';
  const last = at === total - 1;
  const waiting = study && !p.revealed;

  useNoVerticalSwipes();
  useMainButton({
    text: waiting ? 'Javobni tanlang' : last ? 'Yakunlash' : 'Keyingi savol',
    disabled: waiting,
    loading: p.checking,
    onClick: () => (last ? p.onFinish() : p.onGo(at + 1)),
  });
  const flagLabel = p.flagged ? 'Belgilandi' : 'Belgilash';
  const native = useSecondaryButton({ text: flagLabel, onClick: p.onFlag });
  // Uzun savoldan keyingisi boshidan ko'rinsin
  useEffect(() => { window.scrollTo(0, 0); }, [at]);
  const go = (index: number) => { setMap(false); p.onGo(index); };
  const text = textBeside(p.question.question, p.question.images);
  const long = text.length > 180;

  return (
    <div className="flex flex-col gap-3.5 px-4 pt-1.5 pb-[calc(24px+var(--safe-bottom))] sm:mx-auto sm:w-full sm:max-w-[640px]">
      <div>
        <button type="button" onClick={() => setMap(true)} aria-label={`${at + 1}-savol, jami ${total} ta. Savollar xaritasini ochish`} className="flex min-h-11 w-full items-center justify-between gap-3 text-[15px] font-semibold text-ink-3">
          <span className="truncate">{p.drill ?? MODE_NAME[mode]}</span>
          <span className="flex shrink-0 items-center gap-3 font-mono text-ink">
            {p.time && <span role="timer" className={cn('font-bold', p.time.low && 'text-red')}>{p.time.text}</span>}
            <span>{at + 1} / {total}</span>
            <LayoutGrid className="size-4.5 text-link" aria-hidden="true" />
          </span>
        </button>
        <Segments at={at} total={total} label="Test bo'yicha joyingiz" />
      </div>

      {p.offline && <p role="status" className="rounded-[14px] border border-marker bg-marker-soft px-3.5 py-3 font-semibold">Internet uzildi. Javoblaringiz saqlangan, ulanishi bilan yuboramiz.</p>}

      <section aria-label={`${at + 1}-savol, jami ${total} ta`} className="ticket-shadow">
        <div className="ticket" style={{ '--notch-y': '52px' } as CSSProperties}>
          <div className="flex h-(--notch-y) items-center justify-between gap-3 border-b-2 border-dashed border-line px-4">
            <span className="flex items-center gap-2 font-mono text-sm font-bold text-link">SAVOL № {at + 1}{p.flagged && <Flag className="size-4 fill-marker text-ink" aria-label="belgilangan" />}</span>
            {p.mistaken && <span className="rounded-full border border-marker bg-marker-soft px-2.5 py-0.5 text-sm font-bold">avval adashgansiz</span>}
          </div>
          <h1 className={cn('px-4 pt-4 pb-4.5 leading-[1.38] font-bold break-words whitespace-pre-wrap', long ? 'text-[17px]' : 'text-[19px]')}>{text || <span className="sr-only">Savol rasmda</span>}</h1>
          <Pictures key={at} images={p.question.images} alt="Savol rasmi" className={cn('px-4 pb-4.5', text && '-mt-1')} />
        </div>
      </section>

      <div className="flex flex-col gap-2.5">
        {p.question.options.map((o, k) => (
          <Choice key={`${at}-${k}`} text={o} images={p.question.optionImages?.[k]} letter={String.fromCharCode(65 + k)} state={p.stateOf(k)} pressed={k === p.mine} onSelect={p.revealed ? undefined : () => p.onPick(k)} className="min-h-13 gap-3 rounded-btn border-[1.5px] px-3.5 py-2 text-base" />
        ))}
      </div>

      <div aria-live="polite">
        {p.revealed && (
          <div className="flex gap-2.5 rounded-btn border border-dashed border-pen/50 bg-paper px-3.5 py-3">
            <Info className="mt-0.5 size-5 shrink-0 text-link" aria-hidden="true" />
            <div className="min-w-0 text-[15px] leading-snug break-words text-ink-2"><p>{p.hint}</p>{p.note && <p className="mt-1.5 text-ink">{p.note}</p>}</div>
          </div>
        )}
      </div>
      {p.help}

      {!native && <Button variant="outline" aria-pressed={p.flagged} onClick={p.onFlag} className="w-full"><Flag className={cn('size-4.5', p.flagged && 'fill-marker')} aria-hidden="true" />{flagLabel}</Button>}

      {map && (
        <Dialog title={p.title} onClose={() => setMap(false)} className="w-[min(440px,calc(100vw-24px))]" actions={<Button size="sm" className="w-full" onClick={() => { setMap(false); p.onFinish(); }}>Yakunlash</Button>}>
          <p className="font-mono">{p.done} / {total} ta savolga javob berilgan</p>
          <div className="-mx-2 mt-2 max-h-[46dvh] overflow-y-auto p-2"><QuestionMap cells={cells} current={at} onSelect={go} className="grid-cols-5 gap-2" /></div>
          {p.onStart && mode !== 'retry_wrong' && (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 border-t border-line pt-1.5">
              <button type="button" onClick={() => { setMap(false); p.onStart!({ mode: study ? 'exam' : 'study' }); }} className="min-h-11 font-bold text-link">{study ? "Imtihon rejimiga o'tish" : "O'rganish rejimiga o'tish"}</button>
              <button type="button" onClick={() => { setMap(false); p.onStart!({ mode, shuffle: true }); }} className="flex min-h-11 items-center gap-2 font-bold text-link"><Shuffle className="size-4.5" aria-hidden="true" />{p.redraw ? 'Savollarni yangilash' : 'Savollarni aralashtirish'}</button>
              {p.onSetup && <button type="button" onClick={() => { setMap(false); p.onSetup!(); }} className="flex min-h-11 items-center gap-2 font-bold text-link"><SlidersHorizontal className="size-4.5" aria-hidden="true" />Boshqa sozlama</button>}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
