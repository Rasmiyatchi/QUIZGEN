import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface ScoreCircleProps {
  /** Ko'rinadigan natija, masalan "88%" */
  value: ReactNode;
  /** Ekran o'quvchi uchun to'liq matn, masalan "Natija: 88 foiz" */
  label: string;
  className?: string;
}

/** O'qituvchi baholagandek, qo'lda aylantirib chizilgan sariq halqa ichida natija. */
export function ScoreCircle({ value, label, className }: ScoreCircleProps) {
  return (
    <div role="img" aria-label={label} className={cn('relative flex h-[190px] w-[300px] max-w-full items-center justify-center', className)}>
      <svg viewBox="0 0 200 120" aria-hidden="true" className="absolute inset-0 size-full">
        <path d="M30 64C26 26 172 14 176 58 180 100 44 112 28 74 22 58 60 30 118 30" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-marker" />
      </svg>
      <span aria-hidden="true" className="relative font-mono text-[76px] font-bold tracking-[-0.04em]">{value}</span>
    </div>
  );
}
