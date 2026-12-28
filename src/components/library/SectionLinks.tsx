import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../lib/api';
import { cn } from '../../lib/utils';
import type { LibrarySection } from './shared';

/** Birinchi ko'rinadigani. Telefonda kamroq: ro'yxat testlardan oldin turadi, ularni pastga surib yubormasin */
const FIRST = 8, FIRST_PHONE = 4;

/** "OTM va fan bo'yicha": yetarli test yig'ilgan bo'limlar. Bittasi ham bo'lmasa, hech narsa chiqmaydi. */
export default function SectionLinks() {
  const api = useApi();
  const [sections, setSections] = useState<LibrarySection[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let on = true;
    api('GET', '/api/library/sections').then((d) => { if (on) setSections(d.sections || []); }).catch(() => {});
    return () => { on = false; };
  }, [api]);
  if (!sections.length) return null;
  return (
    <nav aria-labelledby="bolimlar" className="w-full max-w-[420px] lg:w-[290px]">
      <h2 id="bolimlar" className="text-[19px] font-extrabold tracking-[-0.01em]">OTM va fan bo'yicha</h2>
      <ul className="mt-2 border-t-[1.5px] border-ink">
        {(all ? sections : sections.slice(0, FIRST)).map((s, i) => (
          <li key={`${s.otm.slug}/${s.fan.slug}`} className={cn('border-b border-line', !all && i >= FIRST_PHONE && 'max-lg:hidden')}>
            <Link to={`/library/${s.otm.slug}/${s.fan.slug}`} className="group flex min-h-13 items-center gap-3 py-2">
              <span className="min-w-0 flex-1 leading-snug break-words"><b className="text-ink group-hover:text-link">{s.fan.name}</b><span className="block text-[15px] text-ink-2">{s.otm.short || s.otm.name}</span></span>
              <span className="font-mono text-[17px] font-bold" aria-label={`${s.tests} ta test`}>{s.tests}</span>
            </Link>
          </li>
        ))}
      </ul>
      {sections.length > FIRST_PHONE && !all && <button type="button" onClick={() => setAll(true)} className={cn('mt-1 min-h-11 font-bold text-link hover:underline', sections.length <= FIRST && 'lg:hidden')}>Hammasi, {sections.length} ta</button>}
    </nav>
  );
}
