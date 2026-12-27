import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Layers, Printer, Send, Trophy } from 'lucide-react';
import { ApiError, useApi } from '../lib/api';
import ResultView from '../tma/ResultView';
import { READY, sectionsOf } from '../tma/sections';
import { isTma } from '../tma/sdk';
import { shareInTelegram } from '../tma/share';
import BackLink from '../components/BackLink';
import PageLoading from '../components/PageLoading';
import { ReminderNote } from '../components/Reminder';
import { RoomPlace, type Place } from '../components/RoomPlace';
import TemporaryNote from '../components/TemporaryNote';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ScoreCircle } from '../components/ui/ScoreCircle';
import { percentText } from '../../shared/percent';

/** GET /api/attempts/:id javobi (server bazadagi nomlarni beradi) */
interface Attempt {
  id: string;
  quiz_id: string;
  /** bundle — bir nechta test birga */
  scope: 'quiz' | 'mistakes' | 'bundle';
  mode: 'exam' | 'study' | 'retry_wrong';
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds: number;
  answers_given: number[];
  /** Hamma savol emas yoki vaqti ko'proq: test reytingiga kirmaydi */
  partial?: true;
  setup?: { quizIds?: string[] };
  room_id?: string;
}
interface Question { id?: string; question: string; options: string[]; correctAnswer: number; explanation?: string; /** Fayldagi o'rni, 1 dan */ position: number }
interface Quiz { id: string; title: string; slug?: string; visibility?: string; ticket?: number | null; /** Vaqtincha saqlangan test shu paytda o'chadi, ms */ expires_at?: number; questions: Question[] }

/** Baho so'zi: 12 tadan 10 ta va 7 ta chegarasi foizda */
const verdict = (percent: number) => (percent >= READY ? 'Imtihonga tayyorsiz' : percent >= 58 ? 'Yaxshi, ozgina qoldi' : 'Yana bir aylanib chiqing');
/** Uzun natija halqadan chiqib ketmasin: belgilar soni bo'yicha o'lcham */
const SCORE_SIZE: Record<number, string> = { 5: 'text-[64px]', 6: 'text-[54px]', 7: 'text-[46px]', 8: 'text-[40px]', 9: 'text-[36px]' };
const duration = (s: number) => [s >= 3600 && `${Math.floor(s / 3600)} soat`, s >= 60 && `${Math.floor((s % 3600) / 60)} daqiqa`, s < 3600 && `${s % 60} soniya`].filter(Boolean).join(' ');

export default function Result() {
  const { resultId } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const toast = useToast();
  const [data, setData] = useState<{ attempt: Attempt; quiz: Quiz; /** Shu testning guruh xonasidagi o'rin */ room?: (Place & { id: string }) | null } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api('GET', `/api/attempts/${resultId}`);
      if (d.attempt.status === 'in_progress') {
        const { id, quiz_id, scope } = d.attempt;
        return navigate(`${scope === 'mistakes' ? '/mistakes' : `/quiz/${quiz_id}`}?attemptId=${id}`, { replace: true });
      }
      if (!d.quiz) throw new ApiError("Bu test o'chirilgan.", 410);
      setData(d);
    } catch (e) {
      setError(e as ApiError);
    }
  }, [api, navigate, resultId]);
  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <EmptyState title={error.status === 404 ? 'Bu natija topilmadi.' : error.message} action={error.offline ? <Button onClick={load}>Qayta urinish</Button> : <Button to="/">Daftarimga qaytish</Button>} />
      </div>
    );
  }
  if (!data) return <PageLoading />;

  const { attempt, quiz, room } = data;
  const mixed = attempt.scope === 'mistakes';
  const together = attempt.scope === 'bundle';
  const rows = quiz.questions.map((q, i) => ({ q, n: i + 1, mine: attempt.answers_given[i] ?? -1 }));
  const wrong = rows.filter((r) => r.mine !== r.q.correctAnswer);
  const visible = showAll ? rows : wrong;
  // Sozlama bilan yechilgan imtihon boshlash oynasidan qaytadan tuziladi: oxirgi tanlov u yerda turadi
  const again = mixed ? '/mistakes'
    : attempt.room_id && attempt.partial ? `/quiz/${attempt.quiz_id}?mode=exam&room=${attempt.room_id}`
    : together ? `/quiz/${attempt.quiz_id}?with=${(attempt.setup?.quizIds || []).slice(1).join(',')}`
    : attempt.partial ? `/quiz/${attempt.quiz_id}`
    : `/quiz/${attempt.quiz_id}?mode=${attempt.mode === 'study' ? 'study' : 'exam'}`;
  const shared = !mixed && !together && quiz.slug && quiz.visibility && quiz.visibility !== 'private';

  // Shu urinishdagi xato va javobsiz savollardan yangi urinish
  const retryWrong = async () => {
    setStarting(true);
    try {
      const d = await api('POST', '/api/attempts', { ...(together ? { scope: 'bundle' } : { quizId: attempt.quiz_id }), mode: 'retry_wrong', retryWrongFromAttemptId: attempt.id, restart: true });
      navigate(`/quiz/${attempt.quiz_id}?mode=retry_wrong&attemptId=${d.attempt.id}`);
    } catch (e: any) {
      setStarting(false);
      if (e.paywall) { toast.info(e.message); navigate('/pricing'); } else toast.error(e.message);
    }
  };
  const share = async () => {
    const url = shared ? `${window.location.origin}/q/${quiz.slug}` : window.location.origin;
    const text = `«${quiz.title}» testidan ${attempt.total} tadan ${attempt.score} ta topdim.`;
    if (isTma()) return shareInTelegram(api, { kind: 'attempt', id: attempt.id }, { url, text });
    if (navigator.share) { navigator.share({ text, url }).catch(() => {}); return; }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast.success('Natija matni nusxalandi.');
    } catch {
      toast.error("Nusxalab bo'lmadi.");
    }
  };
  const quiet = 'flex min-h-11 items-center gap-2 font-bold text-link hover:underline';

  const list = (
    <section aria-label="Savollar" className="w-full min-w-0 rounded-[22px] border border-line bg-paper px-5 pt-6.5 pb-3.5 sm:px-7.5 lg:w-auto lg:flex-[2_1_460px]">
      <h2 className="mb-3 text-[22px] leading-snug font-extrabold">{showAll ? `Hamma savollar: ${rows.length}` : wrong.length ? `Qaytariladigan savollar: ${wrong.length}` : "Xato yo'q"}</h2>
      <ol>
        {visible.map(({ q, n, mine }) => {
          const right = mine === q.correctAnswer;
          return (
            <li key={n} className="border-t border-line py-4 break-inside-avoid">
              <div className="flex gap-3">
                {showAll && <span className="shrink-0 font-mono font-bold text-ink-3">{n}</span>}
                <div className="min-w-0">
                  <p className="text-[17px] leading-normal font-bold break-words whitespace-pre-wrap">{q.question}</p>
                  <p className="mt-1 flex flex-wrap gap-x-5 gap-y-0.5 break-words">
                    {!right && <span className="min-w-0 text-red line-through"><span className="sr-only">Sizning javobingiz: </span>{mine === -1 ? 'javobsiz' : q.options[mine]}</span>}
                    <span className="min-w-0 font-bold text-green"><span className="sr-only">To'g'ri javob: </span>{q.options[q.correctAnswer]}</span>
                  </p>
                  {q.explanation && <p className="mt-2 border-l-4 border-pen/40 pl-3.5 text-ink-2">{q.explanation}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {wrong.length < rows.length && (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className="flex min-h-13 w-full items-center border-t border-line font-bold text-link print:hidden">
          {showAll ? "Faqat xatolarni ko'rsatish" : `To'g'ri topilgan ${rows.length - wrong.length} tasini ham ko'rsatish`}
        </button>
      )}
    </section>
  );
  if (isTma()) {
    return (
      <ResultView
        title={quiz.title} ticket={quiz.ticket} score={attempt.score} total={attempt.total} percent={attempt.percentage} seconds={attempt.time_spent_seconds || 0}
        verdict={verdict(attempt.percentage)} wrong={wrong.length} mixed={mixed} starting={starting}
        sections={mixed || together || attempt.partial || attempt.mode === 'retry_wrong' ? [] : sectionsOf(rows.map((r) => ({ position: r.q.position, right: r.mine === r.q.correctAnswer })))}
        again={again} onAgain={() => navigate(again)} onRepeat={retryWrong} onShare={share}
        room={room}
        links={{ flashcards: mixed || together ? undefined : `/flashcards/${attempt.quiz_id}`, ranking: shared ? `/q/${quiz.slug}` : undefined }}
      >
        {quiz.expires_at && <TemporaryNote expiresAt={quiz.expires_at} />}
        {list}
      </ResultView>
    );
  }

  return (
    <div className="min-h-page bg-grid-paper print:bg-none">
      <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-start gap-x-18 gap-y-10 px-[clamp(16px,3vw,44px)] pt-8 pb-12 md:pt-14">
        <section aria-label="Natija" className="w-full max-w-[420px] lg:sticky lg:top-24 lg:flex-[1_1_320px]">
          <BackLink to="/" className="mb-4">{quiz.title}</BackLink>
          <ScoreCircle
            value={<span className={SCORE_SIZE[`${attempt.score}/${attempt.total}`.length]}>{attempt.score}/{attempt.total}</span>}
            label={`Natija: ${attempt.total} tadan ${attempt.score} ta to'g'ri`}
          />
          <h1 className="mt-3.5 text-[34px] leading-[1.15] font-extrabold tracking-[-0.02em] text-balance">{verdict(attempt.percentage)}</h1>
          <p className="mt-2 text-ink-2">{percentText(attempt.percentage, attempt.score)} foiz, {duration(attempt.time_spent_seconds || 0)}</p>
          {room && <div className="mt-5"><RoomPlace room={room} percent={attempt.percentage} /></div>}
          <div className="mt-6.5 flex flex-wrap gap-3 print:hidden">
            <Button to={again}>{mixed ? 'Qolgan xatolarni yechish' : 'Qaytadan yechish'}</Button>
            {!mixed && wrong.length > 0 && <Button variant="outline" loading={starting} onClick={retryWrong}>Xatolarni yechish</Button>}
            <Button variant="outline" to="/">Daftarga qaytish</Button>
          </div>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 print:hidden">
            {!mixed && !together && <Link to={`/flashcards/${attempt.quiz_id}`} className={quiet}><Layers className="size-5" aria-hidden="true" />Kartochkalar</Link>}
            {shared && <Link to={`/q/${quiz.slug}`} className={quiet}><Trophy className="size-5" aria-hidden="true" />Test reytingi</Link>}
            <button type="button" onClick={share} className={quiet}><Send className="size-5" aria-hidden="true" />Ulashish</button>
            <button type="button" onClick={() => window.print()} className={quiet}><Printer className="size-5" aria-hidden="true" />Chop etish</button>
          </div>
          {quiz.expires_at && <TemporaryNote expiresAt={quiz.expires_at} className="mt-5" />}
          <ReminderNote className="mt-5" />
        </section>

        {list}
      </div>
    </div>
  );
}
