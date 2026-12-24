import { Loader2 } from 'lucide-react';

/** Sahifa yuklanguncha ko'rinadi. Tez yuklansa miltillamasligi uchun bir oz kechikib chiqadi. */
export default function PageLoading() {
  return (
    <div role="status" className="appear-late flex min-h-[60vh] items-center justify-center gap-3 text-ink-3">
      <Loader2 className="size-6 animate-spin text-link" aria-hidden="true" />
      Yuklanmoqda
    </div>
  );
}
