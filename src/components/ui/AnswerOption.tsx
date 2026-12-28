import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export type AnswerState = 'idle' | 'selected' | 'correct' | 'wrong';

const BOX: Record<AnswerState, string> = {
  idle: 'border-line bg-paper',
  selected: 'border-pen bg-pen-soft font-bold',
  correct: 'border-green-line bg-green-soft font-bold',
  wrong: 'border-red-line bg-red-soft',
};
const BADGE: Record<AnswerState, string> = {
  idle: 'bg-desk text-ink',
  selected: 'bg-pen text-on-pen',
  correct: 'bg-green-solid text-on-pen',
  wrong: 'bg-red-solid text-on-pen',
};
// Holat rangdan tashqari belgi va matn bilan ham bildiriladi
const SR: Record<AnswerState, string> = { idle: '', selected: '', correct: "To'g'ri javob:", wrong: 'Xato javob:' };

export interface AnswerOptionProps {
  /** A, B, C… */
  letter: string;
  state?: AnswerState;
  /** Berilmasa, variant bosilmaydi (natija va tekshirish ko'rinishi) */
  onSelect?: () => void;
  disabled?: boolean;
  /** Ekran o'quvchiga "tanlangan" deb aytiladi. Berilmasa, state = selected bo'lganda */
  pressed?: boolean;
  className?: string;
  /** O'ng chetdagi qisqa yozuv */
  aside?: ReactNode;
  children: ReactNode;
}

export function AnswerOption({ letter, state = 'idle', onSelect, disabled, pressed = state === 'selected', className, aside, children }: AnswerOptionProps) {
  const box = cn('flex min-h-17 w-full items-center gap-3.5 rounded-2xl border-2 px-4 py-2.5 text-left text-lg leading-snug text-ink', BOX[state], className);
  const inner = (
    <>
      <span aria-hidden="true" className={cn('flex size-9 shrink-0 items-center justify-center rounded-[10px] font-mono font-bold', state === 'correct' || state === 'wrong' ? 'text-2xl' : 'text-[17px]', BADGE[state])}>
        {state === 'correct' ? '✓' : state === 'wrong' ? '×' : letter}
      </span>
      <span className="min-w-0 break-words">
        {SR[state] && <span className="sr-only">{SR[state]} </span>}
        <span className={cn(state === 'wrong' && 'line-through decoration-red-line decoration-2')}>{children}</span>
      </span>
      {aside && <span className="ml-auto shrink-0 text-right text-[15px] font-semibold text-ink-3">{aside}</span>}
    </>
  );
  if (!onSelect) return <div className={box}>{inner}</div>;
  return (
    <button type="button" aria-pressed={pressed} disabled={disabled} onClick={onSelect} className={cn(box, 'transition-colors enabled:hover:border-pen disabled:cursor-default')}>
      {inner}
    </button>
  );
}
