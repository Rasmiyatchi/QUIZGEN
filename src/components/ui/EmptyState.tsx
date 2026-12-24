import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface EmptyStateProps {
  /** Bir gap: nima yo'qligi */
  title: string;
  /** Kerak bo'lsa, nima qilish kerakligi */
  children?: ReactNode;
  /** Bitta tugma */
  action?: ReactNode;
  className?: string;
}

/** Bo'sh yoki xato holat: punktir ramka, bir gap, bitta tugma. */
export function EmptyState({ title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-start gap-4 rounded-[18px] border-2 border-dashed border-pen/50 bg-paper p-7', className)}>
      <div className="text-[19px] leading-snug">
        <p className="font-bold">{title}</p>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}
