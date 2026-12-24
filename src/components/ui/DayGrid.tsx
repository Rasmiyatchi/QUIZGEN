import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface DayGridProps {
  /** Imtihongacha necha kun */
  days: number;
  /** Tarif necha kunga yetadi */
  planDays: number;
  /** Nechta katak chiziladi */
  total?: number;
  /** Berilsa, ustida surgich chiqadi: kunni sichqoncha, barmoq yoki strelka bilan tanlash uchun */
  onChange?: (days: number) => void;
  /** Surgichning chap tomonidagi yozuv, masalan "18 kun" */
  lead?: ReactNode;
  legend?: boolean;
  className?: string;
}

/** Kunlar katagi: katak = kun. Tayyorgarlik ko'k, imtihon kuni sariq, obunada qoladigan kunlar och ko'k. */
export function DayGrid({ days, planDays, total = 90, onChange, lead, legend = true, className }: DayGridProps) {
  const id = useId();
  return (
    <div className={cn('@container', className)}>
      {onChange && (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          {lead}
          <div className="flex-[1_1_280px]">
            <label htmlFor={id} className="font-semibold text-ink-2">Surib tanlang, har katak bir kun</label>
            <input
              id={id}
              type="range"
              min={1}
              max={total}
              value={days}
              aria-valuetext={`${days} kun`}
              onChange={(e) => onChange(Number(e.target.value))}
              className="m-0 block h-11 w-full accent-pen"
            />
          </div>
        </div>
      )}
      <div role="img" aria-label={`${total} kunlik katak: imtihongacha ${days} kun, tarif ${planDays} kunni qoplaydi`} className="mt-3 grid grid-cols-10 gap-1.5 @min-[560px]:grid-cols-15 @min-[1000px]:grid-cols-30">
        {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
          <span
            key={n}
            className={cn(
              'flex h-[34px] items-center justify-center rounded-lg font-mono text-sm font-bold',
              n < days ? 'bg-pen text-on-pen'
                : n === days ? 'bg-marker text-on-marker ring-2 ring-on-marker ring-inset'
                : n <= planDays ? 'bg-pen/25 text-ink'
                : 'border border-line bg-paper text-ink-3',
            )}
          >
            {n}
          </span>
        ))}
      </div>
      {legend && (
        <div className="mt-4 flex flex-wrap gap-x-7 gap-y-1.5 text-ink-2">
          <Legend className="bg-pen">tayyorgarlik</Legend>
          <Legend className="bg-marker ring-2 ring-on-marker ring-inset">imtihon kuni</Legend>
          <Legend className="bg-pen/25">obunada qoladigan kunlar</Legend>
        </div>
      )}
    </div>
  );
}

function Legend({ className, children }: { className: string; children: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={cn('size-4.5 rounded-[5px]', className)} />
      {children}
    </span>
  );
}
