import { cn } from '../../lib/utils';

/** Qayerda ekaningiz: ko'pi bilan 20 bo'lak, joriysi sariq. */
export function Segments({ at, total, label }: { at: number; total: number; label: string }) {
  const n = Math.min(20, total);
  const current = Math.min(n - 1, Math.floor((at / Math.max(1, total)) * n));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={at} className="flex gap-[3px] sm:gap-1.5">
      {Array.from({ length: n }, (_, i) => <span key={i} className={cn('h-1.5 flex-1 rounded-full', i < current ? 'bg-pen' : i === current ? 'bg-marker ring-1 ring-on-marker/40' : 'bg-line')} />)}
    </div>
  );
}
