import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';

/** Sahifa tepasidagi "orqaga" havolasi. Mini App'da chizilmaydi: u yerda Telegram'ning o'z tugmasi bor. */
export default function BackLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  if (isTma()) return null;
  return (
    <Link to={to} className={cn('flex min-h-11 w-fit max-w-full items-center gap-2 font-bold text-link print:hidden', className)}>
      <ChevronLeft className="size-5 shrink-0" strokeWidth={2.4} aria-hidden="true" /><span className="truncate">{children}</span>
    </Link>
  );
}
