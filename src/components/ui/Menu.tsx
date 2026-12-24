import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface MenuItem {
  label: string;
  icon?: ComponentType<{ className?: string }>;
  to?: string;
  onSelect?: () => void;
  danger?: boolean;
}

/** "Yana" tugmasi: kam ishlatiladigan amallar ro'yxati. Tashqarisi bosilsa yoki Esc bilan yopiladi. */
export function Menu({ label, items }: { label: string; items: (MenuItem | false | null | undefined | 0)[] }) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const row = (danger?: boolean) => cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-semibold hover:bg-pen-soft', danger ? 'text-red' : 'text-ink');
  return (
    <div ref={root} className="relative shrink-0">
      <button ref={trigger} type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex size-11.5 items-center justify-center rounded-xl border-[1.5px] border-ink/30 bg-paper text-ink hover:border-ink">
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <ul className="absolute right-0 bottom-full z-30 mb-2 w-60 rounded-xl border border-line bg-paper p-1.5 shadow-[0_16px_36px_-12px_rgb(20_33_61/0.4)]">
          {items.map((it) => it && (
            <li key={it.label}>
              {it.to
                ? <Link to={it.to} className={row(it.danger)}>{it.icon && <it.icon className="size-5 shrink-0" />}{it.label}</Link>
                : <button type="button" onClick={() => { setOpen(false); it.onSelect?.(); }} className={row(it.danger)}>{it.icon && <it.icon className="size-5 shrink-0" />}{it.label}</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
