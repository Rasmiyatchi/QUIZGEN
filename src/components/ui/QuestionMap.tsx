import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../lib/utils';

export type MapCellState = 'empty' | 'answered' | 'correct' | 'wrong';
export interface MapCell { state: MapCellState; flagged?: boolean }

const CELL: Record<MapCellState, string> = {
  empty: 'border border-line bg-paper text-ink',
  answered: 'bg-pen text-on-pen',
  correct: 'bg-green-solid text-on-pen',
  wrong: 'bg-red-solid text-on-pen',
};
const LABEL: Record<MapCellState, string> = { empty: 'javob berilmagan', answered: 'javob berilgan', correct: "to'g'ri", wrong: 'xato' };

interface QuestionMapProps {
  cells: MapCell[];
  current: number;
  onSelect: (index: number) => void;
  className?: string;
}

/**
 * Savollar xaritasi: katak = savol. Belgilangan savolda sariq burchak, joriy savolda to'q halqa.
 * Klaviatura: Tab bilan xaritaga kiriladi, strelkalar bilan yuriladi, Enter bilan savol ochiladi.
 */
export function QuestionMap({ cells, current, onSelect, className }: QuestionMapProps) {
  const root = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const active = Math.min(focused ?? current, cells.length - 1);

  const onKeyDown = (e: KeyboardEvent) => {
    const grid = root.current;
    if (!grid) return;
    const perRow = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow, Home: -active, End: cells.length - 1 - active };
    if (!(e.key in step)) return;
    e.preventDefault();
    e.stopPropagation(); // sahifadagi "keyingi savol" strelkasi ishlab ketmasin
    const next = active + step[e.key];
    if (next < 0 || next >= cells.length) return;
    setFocused(next);
    (grid.children[next] as HTMLElement).focus();
  };

  return (
    <div
      ref={root}
      role="group"
      aria-label="Savollar xaritasi"
      onKeyDown={onKeyDown}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); }}
      className={cn('grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-2.5', className)}
    >
      {cells.map((c, i) => (
        <button
          key={i}
          type="button"
          tabIndex={i === active ? 0 : -1}
          aria-current={i === current || undefined}
          aria-label={`${i + 1}-savol, ${LABEL[c.state]}${c.flagged ? ', belgilangan' : ''}`}
          onFocus={() => setFocused(i)}
          onClick={() => onSelect(i)}
          className={cn(
            'relative flex h-14 items-center justify-center overflow-hidden rounded-xl font-mono text-lg font-bold focus-visible:outline-offset-[7px]',
            CELL[c.state],
            i === current && 'ring-3 ring-ink ring-offset-3 ring-offset-desk',
          )}
        >
          {i + 1}
          {c.flagged && <span aria-hidden="true" className="absolute top-0 right-0 size-4.5 bg-marker [clip-path:polygon(0_0,100%_0,100%_100%)]" />}
          {(c.state === 'correct' || c.state === 'wrong') && (
            <span aria-hidden="true" className="absolute bottom-0 left-1.5 text-sm leading-tight">{c.state === 'correct' ? '✓' : '×'}</span>
          )}
        </button>
      ))}
    </div>
  );
}
