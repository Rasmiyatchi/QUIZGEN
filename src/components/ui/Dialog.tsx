import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { useDialogButtons } from '../../tma/hooks';

interface DialogProps {
  title: string;
  children?: ReactNode;
  /** Tugmalar. Asosiysi oxirida */
  actions?: ReactNode;
  /** Berilmasa, oyna Esc yoki chetini bosish bilan yopilmaydi */
  onClose?: () => void;
  className?: string;
}

/** Tasdiq va kichik oynalar. Brauzerning <dialog> elementi fokusni o'zi ushlab turadi va qaytaradi. */
export function Dialog({ title, children, actions, onClose, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useDialogButtons(onClose);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose?.(); }}
      onClick={(e) => { if (e.target === ref.current) onClose?.(); }}
      className={cn('m-auto w-[min(440px,calc(100vw-32px))] rounded-card border border-line bg-paper p-0 text-ink backdrop:bg-block/60', className)}
    >
      <div className="p-6">
        <h2 id={id} className="text-xl leading-snug font-extrabold">{title}</h2>
        {children && <div className="mt-2 text-ink-2">{children}</div>}
        {actions && <div className="mt-6 flex flex-wrap justify-end gap-2.5">{actions}</div>}
      </div>
    </dialog>
  );
}
