import { Link, type To } from 'react-router-dom';

interface TicketStubProps {
  /** Chipta raqami, masalan "07" */
  number: string | number;
  /** Raqam ustidagi so'z. Sizniki bo'lmagan testda chipta raqami yo'q, o'rnida savollar soni turadi */
  label?: string;
  title: string;
  /** Masalan: "to'xtagan joyingiz: 237-savol" */
  note?: string;
  done: number;
  total: number;
  to: To;
  actionLabel?: string;
}

/** "Davom ettirish" chiptasi: chapda sariq qism va raqam, o'ngda to'q blok. */
export function TicketStub({ number, label = 'chipta', title, note, done, total, to, actionLabel = 'Davom etish' }: TicketStubProps) {
  const percent = total > 0 ? Math.min(100, Math.max(0, (done / total) * 100)) : 0;
  return (
    <section aria-label={title} className="ticket-stub flex bg-block text-on-block">
      <div className="flex min-h-43 w-(--stub) shrink-0 flex-col items-center justify-center border-r-2 border-dashed border-on-marker bg-marker font-mono font-bold text-on-marker">
        <span className="text-[15px]">{label}</span>
        <span className="text-4xl leading-tight sm:text-[50px]">{number}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
          <h2 className="min-w-0 text-xl font-extrabold tracking-tight break-words sm:text-[25px]">{title}</h2>
          {note && <span className="text-on-block-2">{note}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div
            role="progressbar"
            aria-label="Yechilgan savollar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            className="flex h-3 min-w-28 flex-1 overflow-hidden rounded-sm bg-on-block/20"
          >
            <span className="rounded-sm bg-marker" style={{ width: `${percent}%` }} />
          </div>
          <span className="font-mono font-bold">{done} / {total}</span>
          <Link to={to} className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-on-block px-5 font-bold text-block hover:bg-on-block/90 focus-visible:outline-marker">
            {actionLabel}
          </Link>
        </div>
      </div>
    </section>
  );
}
