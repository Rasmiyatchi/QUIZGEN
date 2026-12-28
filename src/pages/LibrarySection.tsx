import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import BackLink from '../components/BackLink';
import PublicList from '../components/library/PublicList';
import SearchBar, { useFilters } from '../components/library/SearchBar';
import type { LibrarySection as Section } from '../components/library/shared';

/** /library/:otm/:fan — bitta OTMning bitta fani (v6/F6). Yetarli test yig'ilmagan bo'lim yo'q: server 404 qaytaradi. */
export default function LibrarySection() {
  const { otm = '', fan = '' } = useParams();
  const { q, sort, page, change, ...rest } = useFilters();
  const [section, setSection] = useState<Section | null>(null);
  const shown = section?.otm.slug === otm && section.fan.slug === fan ? section : null;

  // Sahifa to'g'ridan-to'g'ri ochilsa, sarlavhani server yozadi (lib/seo.ts). Ilova ichida o'tganda shu yerda qo'yiladi
  useEffect(() => {
    if (!shown) return;
    const before = document.title;
    document.title = `${shown.fan.name} testlari: ${shown.otm.short || shown.otm.name} | QUIZGEN`;
    return () => { document.title = before; };
  }, [shown]);

  return (
    <div className="min-h-page bg-page">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-5 pb-14 md:pt-8">
        <BackLink to="/library" className="mb-2">Kutubxona</BackLink>
        {shown && (
          <>
            <h1 className="max-w-[900px] text-[clamp(32px,4.4vw,58px)] leading-[1.06] font-extrabold tracking-[-0.03em] text-balance break-words">{shown.fan.name} testlari</h1>
            <p className="mt-3 max-w-[70ch] text-lg text-ink-2">{shown.otm.name}{shown.otm.short && ` (${shown.otm.short})`}</p>
            <SearchBar filters={{ q, sort, page, change, ...rest }} sorted placeholder="Test nomi" />
          </>
        )}
        <PublicList key={`${otm}/${fan}`} section={{ otm, fan }} onSection={setSection} q={q} category="" sort={sort} page={page} onChange={(next) => change(next)} />
      </div>
    </div>
  );
}
