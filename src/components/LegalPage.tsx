import type { ReactNode } from 'react';
import Footer from './Footer';

interface LegalPageProps {
  title: string;
  /** Oxirgi o'zgarish sanasi */
  updated?: string;
  children: ReactNode;
}

/** Oferta, maxfiylik, pulni qaytarish, aloqa: bir xil o'qiladigan matn sahifasi. */
export default function LegalPage({ title, updated, children }: LegalPageProps) {
  return (
    <div className="flex min-h-[calc(100dvh-65px)] flex-col bg-paper">
      <article className="mx-auto w-full max-w-[1240px] flex-1 px-[clamp(16px,3vw,40px)] pt-8 pb-16 md:pt-12">
        <h1 className="text-[clamp(32px,4.2vw,54px)] leading-[1.06] font-extrabold tracking-[-0.028em] text-balance">{title}</h1>
        {updated && <p className="mt-3 text-ink-3">Oxirgi o'zgarish: {updated}</p>}
        <div className="mt-8 max-w-[720px] text-[17px] leading-relaxed text-ink-2 [&_a]:font-semibold [&_a]:text-link [&_a]:underline [&_a]:underline-offset-3 [&_h2]:mt-9 [&_h2]:mb-3 [&_h2]:text-[22px] [&_h2]:leading-snug [&_h2]:font-extrabold [&_h2]:text-ink [&_li]:mt-1.5 [&_p+p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul+p]:mt-3">
          {children}
        </div>
      </article>
      <Footer />
    </div>
  );
}
