import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import OwnList from '../components/library/OwnList';
import PublicList from '../components/library/PublicList';
import SearchBar, { useFilters } from '../components/library/SearchBar';
import PageLoading from '../components/PageLoading';

type Tab = 'public' | 'mine' | 'saved';
const TABS: [Tab, string][] = [['public', 'Hamma testlar'], ['saved', 'Saqlanganlarim'], ['mine', 'Mening testlarim']];
const TITLES: Record<Tab, string> = { public: 'Balki kimdir allaqachon yuklagandir', saved: 'Saqlangan testlar', mine: 'Mening testlarim' };

/** /library — mehmonga ham ochiq. */
export default function Library() {
  const { user, loading } = useAuth();
  const filters = useFilters();
  const { q, category, sort, page, change } = filters;
  const wanted = filters.params.get('tab');
  // Mehmon faqat hammaga ochiq testlarni ko'radi
  const tab: Tab = user && (wanted === 'mine' || wanted === 'saved') ? wanted : 'public';

  if (loading) return <PageLoading />;
  if (wanted === 'recent' && user) return <Navigate to="/history" replace />;

  return (
    <div className="min-h-page bg-page">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
        {user && (
          <nav aria-label="Ro'yxatlar" className="mb-6 flex flex-wrap gap-2">
            {TABS.map(([id, label]) => (
              <Link key={id} to={id === 'public' ? '/library' : `/library?tab=${id}`} aria-current={tab === id ? 'page' : undefined} className={cn('flex min-h-11 items-center rounded-xl px-4 font-bold', tab === id ? 'bg-block text-on-block' : 'bg-pen-soft hover:bg-pen/15')}>{label}</Link>
            ))}
          </nav>
        )}
        <h1 className={cn('max-w-[900px] font-extrabold text-balance', tab === 'public' ? 'text-[clamp(36px,5vw,68px)] leading-[1.04] tracking-[-0.032em]' : 'text-[clamp(32px,3.6vw,50px)] leading-[1.08] tracking-[-0.028em]')}>{TITLES[tab]}</h1>
        <SearchBar filters={filters} sorted={tab === 'public'} placeholder={tab === 'public' ? 'Test, fan yoki OTM, masalan: falsafa' : 'Fan yoki test nomi, masalan: falsafa'} />
        {tab === 'public'
          ? <PublicList q={q} category={category} sort={sort} page={page} onChange={(next) => change(next)} />
          : <OwnList key={tab} tab={tab} q={filters.text} />}
      </div>
    </div>
  );
}
