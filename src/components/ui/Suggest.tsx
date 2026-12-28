import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { field } from './field';

export interface Option { id: string; text: string; note?: string; /** Qidiriladigan so'zlar, `plain` dan o'tgan */ words: string }

interface SuggestProps {
  label: ReactNode;
  value: string;
  options: Option[];
  onChange: (text: string) => void;
  /** Ro'yxatdan tanlandi. Matnni ham chaqiruvchi yozadi */
  onPick: (option: Option) => void;
  onFocus?: () => void;
  placeholder?: string;
  maxLength?: number;
  hint?: ReactNode;
}

const SHOWN = 8;
/** Tutuq belgisi har xil yoziladi: qidiruvda umuman hisobga olinmaydi */
export const plain = (text: string) => text.toLowerCase().replace(/['`´ʻʼ‘’]/g, '').replace(/\s+/g, ' ').trim();

/** Yozayotganda ro'yxatdan taklif qiladigan maydon (WAI-ARIA combobox). Taklifni olish shart emas. */
export function Suggest({ label, value, options, onChange, onPick, onFocus, placeholder, maxLength, hint }: SuggestProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => {
    const words = plain(value).split(' ').filter(Boolean);
    // "samarqand" deb yozilsa, SamDU ham oldinda: uning to'liq nomi shu so'zdan boshlanadi
    const starts = (o: Option) => ([o.text, o.note ?? ''].some((t) => plain(t).startsWith(words[0] ?? '')) ? 0 : 1);
    const all = options.filter((o) => words.every((w) => o.words.includes(w)));
    return (words.length ? all.sort((a, b) => starts(a) - starts(b)) : all).slice(0, SHOWN);
  }, [options, value]);
  const shown = open && found.length > 0 && !(found.length === 1 && found[0].text === value);

  const move = (to: number) => {
    setAt(to);
    list.current?.children[to]?.scrollIntoView({ block: 'nearest' });
  };
  const pick = (o: Option) => { onPick(o); setOpen(false); setAt(-1); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown) return setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      move((at + step + (at < 0 && step < 0 ? 1 : 0) + found.length) % found.length);
    } else if (e.key === 'Enter' && shown && at >= 0) { e.preventDefault(); pick(found[at]); }
    else if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopPropagation(); setOpen(false); setAt(-1); }
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="block font-semibold">{label}</label>
      <input
        id={id} type="text" role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={shown} aria-controls={`${id}-list`}
        aria-activedescendant={shown && at >= 0 ? `${id}-${at}` : undefined} aria-describedby={hint ? `${id}-hint` : undefined}
        value={value} placeholder={placeholder} maxLength={maxLength}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(-1); }}
        onFocus={() => { onFocus?.(); setOpen(true); }} onBlur={() => { setOpen(false); setAt(-1); }} onKeyDown={onKey}
        className={cn(field, 'mt-1.5 min-h-12 text-ellipsis')}
      />
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Takliflar" hidden={!shown} className="absolute inset-x-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border-2 border-line bg-paper py-1 shadow-[0_10px_22px_-8px_rgb(20_33_61/0.35)]">
        {shown && found.map((o, i) => (
          // Bosilganda maydon fokusni yo'qotmaydi: aks holda ro'yxat bosish yetib borguncha yopiladi
          <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} className={cn('flex min-h-11 cursor-pointer flex-col justify-center px-4 py-1.5 leading-snug', i === at ? 'bg-pen-soft' : 'hover:bg-pen-soft')}>
            <span className="font-semibold text-ink">{o.text}</span>
            {o.note && <span className="text-[15px] text-ink-2">{o.note}</span>}
          </li>
        ))}
      </ul>
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-[15px] text-ink-2">{hint}</p>}
    </div>
  );
}
