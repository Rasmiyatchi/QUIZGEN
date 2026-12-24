import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';
import { cn } from '../lib/utils';

type Kind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: Kind; text: string }

interface ToastApi {
  success: (text: string) => void;
  error: (text: string) => void;
  info: (text: string) => void;
}

const ToastContext = createContext<ToastApi>({ success: () => {}, error: () => {}, info: () => {} });

/** alert()/confirm() o'rniga: ekran tepasida ko'rinadigan, avtomatik yopiladigan bildirishnomalar (screen-reader uchun aria-live). */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((kind: Kind, text: string) => {
    const id = ++seq.current;
    setItems((l) => [...l.slice(-3), { id, kind, text }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3500);
  }, [dismiss]);

  const api = useMemo<ToastApi>(() => ({
    success: (t) => push('success', t),
    error: (t) => push('error', t),
    info: (t) => push('info', t),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 px-3 pt-safe" role="status" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto mt-3 flex w-full max-w-md items-start gap-2.5 rounded-btn border-2 py-1 pr-1 pl-4 font-semibold shadow-lg',
              t.kind === 'success' && 'border-green-line bg-green-soft text-green',
              t.kind === 'error' && 'border-red-line bg-red-soft text-red',
              t.kind === 'info' && 'border-line bg-paper text-ink'
            )}
          >
            {t.kind === 'success' ? <CheckCircle2 className="mt-3 size-5 shrink-0" /> : t.kind === 'error' ? <XCircle className="mt-3 size-5 shrink-0" /> : <Info className="mt-3 size-5 shrink-0" />}
            <span className="min-w-0 flex-1 py-2.5 leading-snug break-words">{t.text}</span>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Yopish" className="flex size-11 shrink-0 items-center justify-center rounded-xl"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
