import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';

const SORTS = [['most_played', "Ko'p yechilgan"], ['questions', "Savoli ko'p"], ['title', "Alifbo bo'yicha"], ['newest', "Yangi qo'shilgan"]];

/** Qidiruv, saralash, fan va sahifa manzilda turadi: testdan qaytganda ro'yxat o'z joyida bo'ladi. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const sort = SORTS.some(([v]) => v === params.get('sort')) ? params.get('sort')! : SORTS[0][0];
  const [text, setText] = useState(q);

  const change = (next: Record<string, string | number | undefined>, replace = false) => setParams((old) => {
    const p = new URLSearchParams(old);
    for (const [k, v] of Object.entries(next)) if (v === undefined || v === '' || (k === 'page' && Number(v) <= 1)) p.delete(k); else p.set(k, String(v));
    return p;
  }, { replace });

  // Yozish to'xtagach qidiriladi. Birinchi harfda fan filtri olinadi: natija boshqa fanda ham bo'lishi mumkin.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const id = window.setTimeout(() => { typed.current = false; change({ q: text.trim(), page: 1, ...(!q && text.trim() ? { category: '' } : {}) }, true); }, 300);
    return () => window.clearTimeout(id);
  }, [text]);
  useEffect(() => { if (!typed.current) setText(q); }, [q]);

  return {
    params, q, sort, text, change,
    category: params.get('category') || '',
    page: Math.max(1, Number(params.get('page')) || 1),
    type: (value: string) => { typed.current = true; setText(value); },
  };
}

export default function SearchBar({ filters, sorted, placeholder }: { filters: ReturnType<typeof useFilters>; sorted: boolean; placeholder: string }) {
  return (
    <div className="mt-7.5 mb-10 flex flex-wrap gap-3">
      <label className="relative min-w-0 flex-[1_1_300px]">
        <span className="sr-only">Fan yoki test nomi</span>
        <Search className="pointer-events-none absolute top-5 left-5 size-6" strokeWidth={2.3} aria-hidden="true" />
        <input type="search" value={filters.text} onChange={(e) => filters.type(e.target.value)} placeholder={placeholder} className="h-16 w-full rounded-2xl border-2 border-ink bg-paper pr-4 pl-14.5 text-[19px] text-ellipsis placeholder:text-ink-3" />
      </label>
      {sorted && (
        <label className="max-sm:w-full">
          <span className="sr-only">Saralash</span>
          <select value={filters.sort} onChange={(e) => filters.change({ sort: e.target.value === SORTS[0][0] ? '' : e.target.value, page: 1 })} className="h-16 w-full min-w-[230px] rounded-2xl border-2 border-line bg-paper px-4.5 text-[17px] font-semibold">
            {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
