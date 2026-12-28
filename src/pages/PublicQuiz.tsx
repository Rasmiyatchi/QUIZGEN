import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Layers } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { dayText } from '../lib/format';
import { cn } from '../lib/utils';
import { ShareDialog } from '../components/library/shared';
import BackLink from '../components/BackLink';
import Notebook from '../components/Notebook';
import { placeText, type QuizPlace } from '../components/PlaceFields';
import PageLoading from '../components/PageLoading';
import ShareQuiz from '../components/ShareQuiz';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Ticket } from '../components/ui/Ticket';

interface Quiz {
  id: string;
  title: string;
  slug?: string;
  category?: string;
  subject?: string;
  visibility: 'public' | 'private' | 'unlisted';
  total_questions?: number;
  time_limit_minutes?: number;
  author_name?: string;
  created_at?: string;
  /** Egasi belgilagan bo'lsa: OTM va fan */
  place?: QuizPlace | null;
  /** Faqat egasi va administratorga keladi */
  user_id?: string;
}
interface Entry { first_name: string; score: number; total: number; percentage: number; time_spent_seconds?: number; isMe: boolean }

const clock = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** /q/:slug — havola bilan ochiladigan test: mehmon ham ko'radi, yechish uchun kiradi. Pastda test reytingi. */
export default function PublicQuiz() {
  const { slug = '' } = useParams();
  const { user, loading: authLoading } = useAuth();
  const api = useApi();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [board, setBoard] = useState<Entry[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [share, setShare] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { quiz: q } = await api('GET', `/api/quizzes/slug/${encodeURIComponent(slug)}`);
      setQuiz(q);
      // Reyting kelmasa ham test ochilaveradi
      api('GET', `/api/quizzes/${q.id}/leaderboard?limit=10`).then((d) => setBoard(d.leaderboard || [])).catch(() => {});
    } catch (e) { setError(e as ApiError); }
  }, [api, slug]);
  // Egasi o'z yopiq testini ko'rishi uchun avval sessiya aniqlanadi
  useEffect(() => { if (!authLoading) load(); }, [load, authLoading, user?.uid]);

  if (error) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        {error.offline
          ? <EmptyState title={error.message} action={<Button onClick={load}>Qayta urinish</Button>} />
          : <EmptyState title={error.status === 403 ? 'Bu test yopiq.' : 'Bunday test topilmadi.'} action={<Button to="/library">Kutubxonani ochish</Button>}>{error.status === 403 ? "Uni faqat egasi ko'radi. Undan havola orqali ochib qo'yishni so'rang." : "Egasi uni o'chirgan yoki havola to'liq nusxalanmagan."}</EmptyState>}
      </div>
    );
  }
  if (!quiz) return <PageLoading />;

  const count = quiz.total_questions || 0;
  const isOwn = Boolean(user) && quiz.user_id === user?.uid;
  const facts = [placeText(quiz.place) || quiz.category || quiz.subject, quiz.author_name && `yuklagan: ${quiz.author_name}`, dayText(quiz.created_at)].filter(Boolean).join(', ');
  return (
    <div className="min-h-page bg-page bg-grid-paper">
      <div className="mx-auto max-w-[1120px] px-[clamp(16px,3vw,40px)] pt-5 pb-14 md:pt-8">
        <BackLink to="/library" className="mb-3">Kutubxona</BackLink>
        <div className="flex flex-wrap items-start gap-x-12 gap-y-9">
          <Ticket title="Test" aside={`${count} savol`} className="w-full lg:w-auto lg:flex-[1.25_1_480px]">
            <h1 className="text-[clamp(28px,3.6vw,44px)] leading-[1.1] font-extrabold tracking-[-0.025em] text-balance break-words">{quiz.title}</h1>
            {facts && <p className="mt-3 break-words text-ink-2">{facts}</p>}
            <p className="mt-1 text-ink-2">{quiz.time_limit_minutes ? `Imtihon vaqti ${quiz.time_limit_minutes} daqiqa.` : "Vaqt chegarasi yo'q."}</p>
            {count > 0 ? (
              <div className="mt-7 flex flex-wrap gap-3">
                <Button size="lg" to={`/quiz/${quiz.id}`}>Yechishni boshlash</Button>
                <Button size="lg" variant="outline" to={`/flashcards/${quiz.id}`}><Layers className="size-5" aria-hidden="true" />Kartochkalar</Button>
              </div>
            ) : <p className="mt-6 font-semibold">Bu testda hali tayyor savol yo'q.</p>}
            {!user && count > 0 && <p className="mt-4 text-ink-3">Yechish uchun Telegram orqali kirasiz, parol kerak emas.</p>}
            <div className="mt-4 flex flex-wrap gap-x-7">
              {!isOwn && quiz.visibility !== 'private' && <button type="button" onClick={() => setShare(true)} className="min-h-11 font-bold text-link hover:underline">Guruhdoshga yuborish</button>}
              {quiz.place?.path && <Link to={quiz.place.path} className="flex min-h-11 items-center font-bold text-link hover:underline">Shu fandan boshqa testlar</Link>}
            </div>
          </Ticket>

          <section aria-labelledby="reyting" className="w-full min-w-0 rounded-[22px] border border-line bg-paper px-5 pt-6 pb-3 sm:px-7 lg:w-auto lg:flex-[1_1_360px]">
            <h2 id="reyting" className="mb-3 text-[22px] font-extrabold">Test reytingi</h2>
            {!board.length ? <p className="border-t border-line py-4 text-ink-2">Hali hech kim yechmagan. Birinchi natija sizniki bo'lishi mumkin.</p> : (
              <ol>
                {board.map((e, i) => (
                  <li key={i} className={cn('flex items-center gap-3.5 border-t border-line py-3', e.isMe && '-mx-3 rounded-xl border-transparent bg-marker-soft px-3')}>
                    <span className="w-6 shrink-0 text-right font-mono font-bold text-ink-3">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{e.first_name}{e.isMe && ' (siz)'}</span>
                    <span className="font-mono text-ink-3 max-sm:hidden" title="Sarflangan vaqt">{clock(e.time_spent_seconds)}</span>
                    <span className="font-mono font-bold whitespace-nowrap">{e.score} / {e.total}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
        {user && count > 0 && <Notebook ids={[quiz.id]} hideEmpty className="mt-9 rounded-[22px] border border-line bg-paper p-5 sm:p-7" />}
        {isOwn && count > 0 && <div className="mt-9"><ShareQuiz quiz={quiz} onChange={(visibility, place) => setQuiz((q) => q && { ...q, visibility, place })} /></div>}
      </div>
      {share && <ShareDialog quiz={quiz} onClose={() => setShare(false)} />}
    </div>
  );
}
