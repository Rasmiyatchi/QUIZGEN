/** QUIZGEN belgisi: to'q kvadrat ichida sariq Q. */
export default function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-block font-mono text-[19px] font-bold text-marker">Q</span>
      <span className={compact ? 'sr-only' : 'text-xl font-extrabold text-ink'}>QUIZGEN</span>
    </span>
  );
}
