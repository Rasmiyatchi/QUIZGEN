import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Flag, Layers, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, useApi } from '../../lib/api';
import { loginPath } from '../../lib/return-to';
import { cn } from '../../lib/utils';
import PageLoading from '../PageLoading';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { IndexCard } from '../ui/IndexCard';
import { Menu } from '../ui/Menu';
import SectionLinks from './SectionLinks';
import { about, cardGrid, quizUrl, ReportDialog, ShareDialog, solvedText, useFork, type LibraryQuiz, type LibrarySection } from './shared';

const ALL = 'Barchasi';
const PER_PAGE = 12;

interface Data { quizzes: LibraryQuiz[]; counts: Record<string, number>; total: number; page: number; pages: number; section?: LibrarySection }
interface PublicListProps {
  q: string;
  category: string;
  sort: string;
  page: number;
  onChange: (next: { category?: string; page?: number }) => void;
  /** Faqat shu OTM va fan testlari: tortmalar va tavsiyalar chizilmaydi */
  section?: { otm: string; fan: string };
  onSection?: (section: LibrarySection) => void;
}

/** Hamma ko'radigan testlar: chapda fanlar tortmalari, o'ngda kartochkalar. */
export default function PublicList({ q, category, sort, page, onChange, section, onSection }: PublicListProps) {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const fork = useFork();
  const [data, setData] = useState<Data | null>(null);
  const [featured, setFeatured] = useState<LibraryQuiz[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [share, setShare] = useState<LibraryQuiz | null>(null);
  const [report, setReport] = useState<LibraryQuiz | null>(null);
  /** Ko'rilgan fanlar. Qidiruvda topilmagan fan yo'qolib qolmaydi, soni 0 bo'ladi */
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let on = true;
    setBusy(true);
    const params = new URLSearchParams({ sort, page: String(page), limit: String(PER_PAGE) });
    if (q) params.set('q', q);
    if (category) params.set('category', category);
    if (section) { params.set('otm', section.otm); params.set('fan', section.fan); }
    api('GET', `/api/library/public?${params}`)
      .then((d) => { if (!on) return; Object.keys(d.counts).forEach((c) => seen.current.add(c)); setData(d); setError(null); if (d.section) onSection?.(d.section); })
      .catch((e) => { if (on) setError(e); })
      .finally(() => { if (on) setBusy(false); });
    return () => { on = false; };
  }, [api, q, category, sort, page, attempt, user?.uid, section?.otm, section?.fan]);

  // Admin tavsiya qilgan testlar (server ko'p savollilarini ham qo'shib beradi, ular bu yerda kerak emas)
  useEffect(() => {
    if (section) return;
    api('GET', '/api/library/featured?limit=50').then((d) => setFeatured((d.featured || []).filter((f: LibraryQuiz) => f.is_featured).slice(0, 2))).catch(() => {});
  }, [api, Boolean(section)]);

  const guest = () => { if (user) return false; navigate(loginPath(window.location.pathname + window.location.search)); return true; };
  const save = async (quiz: LibraryQuiz) => {
    if (guest()) return;
    const set = (isSaved: boolean) => setData((d) => d && { ...d, quizzes: d.quizzes.map((x) => (x.id === quiz.id ? { ...x, isSaved } : x)) });
    set(!quiz.isSaved);
    try {
      await api(quiz.isSaved ? 'DELETE' : 'POST', `/api/library/saved/${quiz.id}`);
    } catch (e: any) {
      set(Boolean(quiz.isSaved));
      toast.error(e.message);
    }
  };

  const drawers = useMemo(() => {
    if (!data) return [];
    const names = [...new Set([...seen.current, ...(category ? [category] : [])])].sort((a, b) => (data.counts[b] || 0) - (data.counts[a] || 0) || a.localeCompare(b));
    return [{ name: ALL, count: (Object.values(data.counts) as number[]).reduce((s, n) => s + n, 0) }, ...names.map((name) => ({ name, count: data.counts[name] || 0 }))];
  }, [data, category]);

  if (error?.code === 'SECTION_NOT_FOUND') return <EmptyState title="Bu bo'limda hali yetarli test yo'q." action={<Button to="/library">Hamma testlar</Button>}>Testingizni kutubxonaga qo'shayotganda OTM va fanini yozsangiz, u shu bo'limga tushadi.</EmptyState>;
  if (error && !data) return <EmptyState title={error.offline ? 'Internet uzildi. Kutubxona yuklanmadi.' : error.message} action={<Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Qayta urinish</Button>} />;
  if (!data) return <PageLoading />;

  const card = (quiz: LibraryQuiz) => (
    <IndexCard
      key={quiz.id}
      title={<Link to={quizUrl(quiz)} className="-my-2.5 block py-2.5 hover:text-link">{quiz.title}</Link>}
      aside={`${quiz.total_questions || 0} savol`}
      note={section ? solvedText(quiz) : about(quiz)}
      actions={<>
        <Button to={`/quiz/${quiz.id}`} size="sm" className="min-h-11.5 flex-auto rounded-xl">Yechish</Button>
        {quiz.isOwn
          ? <span className="px-2 font-semibold text-ink-2">Sizniki</span>
          : <button type="button" aria-pressed={Boolean(quiz.isSaved)} onClick={() => save(quiz)} className={cn('min-h-11.5 rounded-xl border-[1.5px] px-4 font-bold', quiz.isSaved ? 'border-marker bg-marker text-on-marker' : 'border-ink/30 bg-paper hover:border-ink')}>{quiz.isSaved ? 'Saqlangan' : 'Saqlash'}</button>}
        <Menu
          label={`${quiz.title}: yana`}
          items={[
            { label: 'Kartochkalar', icon: Layers, to: `/flashcards/${quiz.id}` },
            { label: 'Ulashish', icon: Send, onSelect: () => setShare(quiz) },
            !quiz.isOwn && { label: "O'zimga nusxa olish", icon: Copy, onSelect: () => { if (!guest()) fork(quiz); } },
            !quiz.isOwn && { label: 'Shikoyat qilish', icon: Flag, danger: true, onSelect: () => { if (!guest()) setReport(quiz); } },
          ]}
        />
      </>}
    />
  );
  const active = category || ALL;

  return (
    <div className="flex flex-wrap items-start gap-x-14 gap-y-9">
      {!section && (
      <div className="flex w-full flex-col gap-9 lg:w-[290px]">
      <div role="group" aria-label="Yo'nalishlar" className="flex w-full max-w-[420px] flex-col gap-2 rounded-[18px] bg-block p-3">
        {drawers.map(({ name, count }) => {
          const on = name === active;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ category: name === ALL ? '' : name, page: 1 })}
              className={cn('grid min-h-13 w-full grid-cols-[minmax(0,1fr)_36px_minmax(30px,auto)] items-center gap-3.5 rounded-[10px] pr-4.5 pl-3.5 transition-[left] lg:min-h-15.5', on ? 'relative left-6.5 bg-marker text-on-marker shadow-[0_10px_22px_-8px_rgb(20_33_61/0.6)]' : 'bg-[color-mix(in_srgb,var(--color-pen)_28%,var(--color-paper))] text-ink')}
            >
              <span className="justify-self-start rounded-md border-[1.5px] border-ink bg-paper px-3 py-1 text-left leading-tight font-bold break-words text-ink">{name}</span>
              <span aria-hidden="true" className={cn('h-2.25 rounded-[5px]', on ? 'bg-on-marker' : 'bg-ink')} />
              <span className="text-right font-mono text-[17px] font-bold">{count}</span>
            </button>
          );
        })}
      </div>
      <SectionLinks />
      </div>
      )}

      <section aria-label="Testlar" aria-busy={busy} className={cn('w-full min-w-0 transition-opacity lg:w-auto lg:flex-1', busy && 'opacity-60')}>
        {featured.length > 0 && !q && !category && page === 1 && (
          <div className="mb-9">
            <h2 className="mb-4.5 text-[22px] font-extrabold tracking-[-0.01em]">Tavsiya qilamiz</h2>
            <div className={cardGrid}>{featured.map((f) => card(data.quizzes.find((x) => x.id === f.id) || f))}</div>
          </div>
        )}
        <h2 aria-live="polite" className="mb-4.5 text-[22px] font-extrabold tracking-[-0.01em] break-words">{section ? '' : `${active === ALL ? 'Barcha testlar' : active}: `}{data.total} ta test</h2>
        {error && (
          <p role="alert" className="mb-4.5 flex flex-wrap items-center gap-x-4 font-semibold text-red">
            {error.offline ? "Internet uzildi. Ro'yxat yangilanmadi." : error.message}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 font-bold text-link">Qayta urinish</button>
          </p>
        )}
        {data.quizzes.length ? <div className={cardGrid}>{data.quizzes.map(card)}</div> : (
          <EmptyState title="Bunday test hali yo'q." action={<Button to="/create">Fayl yuklash</Button>}>Faylingiz bo'lsa, yuklang, guruhdoshlaringizga ham asqotadi.</EmptyState>
        )}
        {data.pages > 1 && (
          <nav aria-label="Sahifalar" className="mt-7 flex flex-wrap items-center gap-4">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange({ page: page - 1 })}>Oldingi</Button>
            <span className="font-mono font-bold">{data.page} / {data.pages}</span>
            <Button variant="outline" size="sm" disabled={page >= data.pages} onClick={() => onChange({ page: page + 1 })}>Keyingi</Button>
          </nav>
        )}
      </section>
      {share && <ShareDialog quiz={share} onClose={() => setShare(null)} />}
      {report && <ReportDialog quiz={report} onClose={() => setReport(null)} />}
    </div>
  );
}
