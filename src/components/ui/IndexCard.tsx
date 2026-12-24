import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface IndexCardProps {
  title: ReactNode;
  /** Sarlavha o'ngidagi son, masalan "412 savol" */
  aside?: ReactNode;
  /** Izoh, masalan "Tibbiyot, 318 marta yechilgan" */
  note?: ReactNode;
  /** Pastdagi tugmalar */
  actions?: ReactNode;
  className?: string;
}

/** Kutubxona kartochkasi: sarlavha ostida qizil chiziq, orqasida ikkinchi varaq. */
export function IndexCard({ title, aside, note, actions, className }: IndexCardProps) {
  return (
    <article className={cn('index-card flex flex-col', className)}>
      <div className="flex items-baseline justify-between gap-3.5 border-b-[1.5px] border-red-line/60 px-5 pt-4.5 pb-3">
        <h3 className="min-w-0 text-[19px] leading-tight font-extrabold tracking-tight text-balance break-words">{title}</h3>
        {aside != null && <span className="shrink-0 font-mono font-bold">{aside}</span>}
      </div>
      <div className="flex grow flex-col justify-between gap-3 px-5 pt-3 pb-4">
        {note != null && <div className="text-ink-3">{note}</div>}
        {actions != null && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </article>
  );
}
