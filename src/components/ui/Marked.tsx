import type { ReactNode } from 'react';

/** Sariq marker bilan ajratish. Bitta ekranda bir marta, bir-ikki so'z uchun: satr ichida bo'linmaydi. */
export function Marked({ children }: { children: ReactNode }) {
  return <span className="marked">{children}</span>;
}
