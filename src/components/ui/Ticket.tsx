import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface TicketProps {
  /** Bosh qism chapidagi nom */
  title: ReactNode;
  /** Bosh qism o'ngi: chipta raqami yoki tugma */
  aside?: ReactNode;
  tone?: 'marker' | 'soft';
  className?: string;
  children: ReactNode;
}

/** Imtihon chiptasi: rangli bosh qism, punktir chiziq, ikki yonida teshik. */
export function Ticket({ title, aside, tone = 'marker', className, children }: TicketProps) {
  return (
    <div className={cn('ticket-shadow', className)}>
      <div className="ticket">
        <div
          className={cn(
            'flex h-(--notch-y) items-center justify-between gap-3 border-b-2 border-dashed px-6 sm:px-8',
            tone === 'marker' ? 'border-on-marker bg-marker text-on-marker' : 'border-ink bg-marker-soft text-ink',
          )}
        >
          <div className="line-clamp-2 min-w-0 text-lg leading-tight font-extrabold break-words" title={typeof title === 'string' ? title : undefined}>{title}</div>
          {aside != null && <div className="shrink-0 font-mono font-bold">{aside}</div>}
        </div>
        <div className="px-6 py-7 sm:px-8 sm:py-8">{children}</div>
      </div>
    </div>
  );
}
