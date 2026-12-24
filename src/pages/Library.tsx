import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import OwnList from '../components/library/OwnList';
import PublicList from '../components/library/PublicList';
import PageLoading from '../components/PageLoading';

type Tab = 'public' | 'mine' | 'saved';
const TABS: [Tab, string][] = [['public', 'Hamma testlar'], ['saved', 'Saqlanganlarim'], ['mine', 'Mening testlarim']];
const TITLES: Record<Tab, string> = { public: 'Balki kimdir allaqachon yuklagandir', saved: 'Saqlangan testlar', mine: 'Mening testlarim' };
const SORTS = [['most_played', "Ko'p yechilgan"], ['questions', "Savoli ko'p"], ['title', "Alifbo bo'yicha"], ['newest', "Yangi qo'shilgan"]];

/** /library — mehmonga ham ochiq. Qidiruv, fan va sahifa manzilda turadi: testdan qaytganda ro'yxat o'z joyida bo'ladi. */
export default function Library() {
  const { user, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  // Mehmon faqat hammaga ochiq testlarni ko'radi
  const tab: Tab = user && (wanted === 'mine' || wanted === 'saved') ? wanted : 'public';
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

  if (loading) return <PageLoading />;
  if (wanted === 'recent' && user) return <Navigate to="/history" replace />;

  return (
    <div className="min-h-[calc(100dvh-65px)] bg-paper">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
        {user && (
          <nav aria-label="Ro'yxatlar" className="mb-6 flex flex-wrap gap-2">
            {TABS.map(([id, label]) => (
              <Link key={id} to={id === 'public' ? '/library' : `/library?tab=${id}`} aria-current={tab === id ? 'page' : undefined} className={cn('flex min-h-11 items-center rounded-xl px-4 font-bold', tab === id ? 'bg-block text-on-block' : 'bg-pen-soft hover:bg-pen/15')}>{label}</Link>
            ))}
          </nav>
        )}
        <h1 className={cn('max-w-[900px] font-extrabold text-balance', tab === 'public' ? 'text-[clamp(36px,5vw,68px)] leading-[1.04] tracking-[-0.032em]' : 'text-[clamp(32px,3.6vw,50px)] leading-[1.08] tracking-[-0.028em]')}>{TITLES[tab]}</h1>
        <div className="mt-7.5 mb-10 flex flex-wrap gap-3">
          <label className="relative min-w-0 flex-[1_1_300px]">
            <span className="sr-only">Fan yoki test nomi</span>
            <Search className="pointer-events-none absolute top-5 left-5 size-6" strokeWidth={2.3} aria-hidden="true" />
            <input type="search" value={text} onChange={(e) => { typed.current = true; setText(e.target.value); }} placeholder="Fan yoki test nomi, masalan: falsafa" className="h-16 w-full rounded-2xl border-2 border-ink bg-paper pr-4 pl-14.5 text-[19px] text-ellipsis placeholder:text-ink-3" />
          </label>
          {tab === 'public' && (
            <label className="max-sm:w-full">
              <span className="sr-only">Saralash</span>
              <select value={sort} onChange={(e) => change({ sort: e.target.value === SORTS[0][0] ? '' : e.target.value, page: 1 })} className="h-16 w-full min-w-[230px] rounded-2xl border-2 border-line bg-paper px-4.5 text-[17px] font-semibold">
                {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
        </div>
        {tab === 'public'
          ? <PublicList q={q} category={params.get('category') || ''} sort={sort} page={Math.max(1, Number(params.get('page')) || 1)} onChange={(next) => change(next)} />
          : <OwnList key={tab} tab={tab} q={text} />}
      </div>
    </div>
  );
}
