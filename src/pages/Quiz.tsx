import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Flag, Shuffle } from 'lucide-react';
import { ApiError, useApi } from '../lib/api';
import { readProgress, useAttemptProgress } from '../lib/attempt-progress';
import { cn } from '../lib/utils';
import { useClosingConfirmation, useHaptic } from '../tma/hooks';
import QuizView from '../tma/QuizView';
import { isTma } from '../tma/sdk';
import PageLoading from '../components/PageLoading';
import { useToast } from '../components/Toast';
import { AnswerOption, type AnswerState } from '../components/ui/AnswerOption';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { QuestionMap, type MapCell } from '../components/ui/QuestionMap';
import { Ticket } from '../components/ui/Ticket';

type Mode = 'study' | 'exam' | 'retry_wrong';
interface Question { question: string; options: string[] }
interface Feedback { isCorrect: boolean; correctAnswer: number; explanation?: string }
interface Run {
  id: string;
  mode: Mode;
  title: string;
  questions: Question[];
  /** O'rganish: oldin adashgan savollarining o'rni */
  mistaken: number[];
  /** Shu qurilma soati bo'yicha tugash vaqti, ms. null — vaqt chegarasi yo'q */
  endsAt: number | null;
  /** Vaqt hisobi shu paytdan (avval sarflangani ayirilgan) */
  startedAt: number;
}
interface StartOptions { mode: Mode; shuffle?: boolean; restart?: boolean }

const MODES = ['exam', 'study', 'retry_wrong'];
// Server har javobga umumiy gap qo'shadi, izoh sifatida faqat muallif yozgani ko'rsatiladi
const PLAIN = new Set(["To'g'ri javob!", "Noto'g'ri javob."]);

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(mm).padStart(2, '0')}` : mm}:${String(s % 60).padStart(2, '0')}`;
};
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** /quiz/:quizId — bitta test. /mistakes — barcha testlardagi yopilmagan xatolar birga (quizId yo'q). */
export default function Quiz() {
  const { quizId } = useParams();
  const [params] = useSearchParams();
  const urlMode = params.get('mode');
  const urlAttempt = params.get('attemptId');
  /** Kunlik eslatma havolasi: /mistakes?n=10 */
  const limit = Number(params.get('n')) || undefined;
  const navigate = useNavigate();
  const api = useApi();
  const toast = useToast();
  const haptic = useHaptic();

  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [flags, setFlags] = useState<boolean[]>([]);
  const [feedback, setFeedback] = useState<Record<number, Feedback>>({});
  const [checking, setChecking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [confirmFinish, setConfirmFinish] = useState(false);
  /** Javoblar bor paytda rejim almashtirish yoki aralashtirish tasdiqni kutadi */
  const [pending, setPending] = useState<StartOptions | null>(null);
  /** Oldingi safar "Yakunlash" bosilgan, internet yo'qligi uchun yuborilmagan */
  const [resumeFinish, setResumeFinish] = useState(false);

  const live = useRef({ answers, flags, at, run });
  live.current = { answers, flags, at, run };
  const progress = useAttemptProgress({
    attemptId: run?.id ?? null,
    sync: run?.mode !== 'study',
    snapshot: () => ({ answers: live.current.answers, flags: live.current.flags, at: live.current.at, seconds: live.current.run ? Math.max(0, Math.round((Date.now() - live.current.run.startedAt) / 1000)) : 0 }),
    onFinished: (id) => navigate(`/result/${id}`, { replace: true }),
    onError: (message) => toast.error(message),
  });
  const { touch, store } = progress;

  /** Serverdan kelgan urinishni ekranga qo'yadi. Shu qurilmada yuborilmay qolgan javoblar ustidan qo'shiladi. */
  const show = useCallback(({ attempt, questions, feedback: given = {}, mistaken = [] }: { attempt: any; questions: Question[]; feedback?: Record<number, Feedback>; mistaken?: number[] }) => {
    const local = readProgress(attempt.id, questions.length);
    const saved: (number | null)[] = attempt.answers_given || [];
    const filled = questions.map((_, i) => (local?.dirty && local.answers[i] >= 0 ? local.answers[i] : saved[i] ?? -1));
    setAnswers(filled);
    setFlags(questions.map((_, i) => Boolean(local?.flags?.[i])));
    // Boshqa qurilmada boshlangan test birinchi javobsiz savoldan davom etadi
    setAt(Math.min(Math.max(0, local?.at ?? filled.indexOf(-1)), questions.length - 1));
    setFeedback(given);
    setNow(Date.now());
    setRun({
      id: attempt.id,
      mode: attempt.mode || 'exam',
      // Rejim sarlavhada alohida yozilgan
      title: (attempt.quiz_title || 'Test').replace(/ \(Xatolar ustida ishlash\)$/, ''),
      questions,
      mistaken,
      endsAt: typeof attempt.time_left_seconds === 'number' ? Date.now() + attempt.time_left_seconds * 1000 : null,
      startedAt: Date.now() - (attempt.time_spent_seconds || 0) * 1000,
    });
    setResumeFinish(Boolean(local?.finishing));
    if (local?.dirty && !local.finishing) touchAfterLoad.current = true;
  }, []);
  const touchAfterLoad = useRef(false);
  useEffect(() => {
    if (!run) return;
    if (touchAfterLoad.current) { touchAfterLoad.current = false; touch(); }
  }, [run, touch]);
  useEffect(() => { if (resumeFinish) { setResumeFinish(false); finishNow(); } }, [resumeFinish]);

  const create = useCallback((options: StartOptions) => api('POST', '/api/attempts', quizId ? { quizId, ...options } : { scope: 'mistakes', mode: 'retry_wrong', limit }), [api, quizId, limit]);

  const load = useCallback(async (alive: () => boolean) => {
    setError(null);
    setRun(null);
    try {
      // 1. Aniq urinish (masalan, natija sahifasidan "Xatolarni yechish")
      if (urlAttempt) {
        const d = await api('GET', `/api/attempts/${urlAttempt}`).catch((e: ApiError) => { if (e.offline) throw e; return null; });
        if (!alive()) return;
        if (d?.attempt && d.attempt.status !== 'in_progress') return navigate(`/result/${urlAttempt}`, { replace: true });
        if (d?.quiz) return show({ ...d, questions: d.quiz.questions });
      }
      // 2. Tugallanmagan urinish davom etadi. Havoladagi rejim boshqa bo'lsa ham, javoblar bor urinish yo'qotilmaydi.
      const requested = MODES.includes(urlMode || '') ? (urlMode as Mode) : null;
      const active = await api('GET', `/api/attempts/active/${quizId || 'mistakes'}`);
      if (!alive()) return;
      if (active.expiredAttempt) return navigate(`/result/${active.expiredAttempt.id}`, { replace: true });
      if (active.hasActive) {
        const started = (active.attempt.answers_given || []).some((a: number | null) => typeof a === 'number' && a >= 0) || readProgress(active.attempt.id, active.questions.length)?.dirty;
        // Imtihon yarmida turibdi, foydalanuvchi esa xatolarni so'radi: ikkalasi ham saqlanadi
        if (quizId && requested === 'retry_wrong' && active.attempt.mode !== 'retry_wrong') {
          const made = await create({ mode: 'retry_wrong' });
          if (alive()) show(made);
          return;
        }
        if (started || (quizId && (!requested || requested === active.attempt.mode))) return show(active);
      }
      // 3. Yangi urinish
      const made = await create({ mode: requested || 'exam', restart: true });
      if (alive()) show(made);
    } catch (e) {
      if (alive()) setError(e as ApiError);
    }
  }, [api, create, navigate, quizId, show, urlAttempt, urlMode]);
  useEffect(() => {
    let on = true;
    load(() => on);
    return () => { on = false; };
  }, [quizId, urlAttempt]);

  useClosingConfirmation(run !== null);

  useEffect(() => {
    if (!run) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [run]);

  const finishNow = () => { setConfirmFinish(false); progress.finish(); };

  const left = run?.endsAt == null ? null : Math.max(0, Math.ceil((run.endsAt - now) / 1000));
  const timeUp = left === 0;
  // Vaqt tugadi: javoblar kutib o'tirmasdan yuboriladi
  useEffect(() => { if (timeUp) { setPending(null); finishNow(); } }, [timeUp]);

  const total = run?.questions.length ?? 0;
  const go = (index: number) => {
    if (index < 0 || index >= total || index === at) return;
    setAt(index);
    moved.current = true;
    // Uzun savolda sahifa pastda qolgan bo'lsa, yangi savol boshidan ko'rinsin
    window.requestAnimationFrame(() => { if ((card.current?.getBoundingClientRect().top ?? 0) < 0) card.current?.scrollIntoView({ block: 'start' }); });
  };
  const card = useRef<HTMLElement>(null);
  // Joy va belgi React holati yangilangach yoziladi. Telegram tugmasidan kelgan bosishda setTimeout erta ishlab, eski joyni yozardi.
  const moved = useRef(false);
  useEffect(() => { if (moved.current) { moved.current = false; store(); } }, [at, flags, store]);

  const pick = async (option: number) => {
    if (!run || checking || progress.closing || timeUp || option >= run.questions[at].options.length) return;
    const index = at;
    if (run.mode !== 'study') {
      if (answers[index] === option) return;
      setAnswers((a) => a.map((v, i) => (i === index ? option : v)));
      haptic.select();
      return touch();
    }
    if (answers[index] !== -1) return;
    // O'rganish: javobni server tekshiradi va shu so'rovda saqlaydi
    setChecking(true);
    setAnswers((a) => a.map((v, i) => (i === index ? option : v)));
    try {
      const d = await api('POST', `/api/attempts/${run.id}/answer`, { questionIndex: index, chosenOption: option });
      haptic.notify(d.isCorrect ? 'success' : 'error');
      setFeedback((f) => ({ ...f, [index]: { isCorrect: d.isCorrect, correctAnswer: d.correctAnswer, explanation: d.explanation } }));
    } catch (e: any) {
      if (e.status === 409) return navigate(`/result/${run.id}`, { replace: true });
      // Tekshirilmagan javob "xato" bo'lib ko'rinmasin: tanlov bekor bo'ladi, qayta bosish mumkin
      setAnswers((a) => a.map((v, i) => (i === index ? -1 : v)));
      toast.error(e.offline ? 'Internet uzildi, javob tekshirilmadi. Ulanish tiklangach qayta bosing.' : e.message);
    } finally {
      setChecking(false);
    }
  };
  const flag = () => { setFlags((f) => f.map((v, i) => (i === at ? !v : v))); moved.current = true; };

  const begin = async (options: StartOptions) => {
    setPending(null);
    try {
      show(await create({ ...options, restart: true }));
    } catch (e: any) {
      toast.error(e.message);
    }
  };
  const done = useMemo(() => answers.filter((a) => a !== -1).length, [answers]);
  const askStart = (options: StartOptions) => (done ? setPending(options) : begin(options));
  const askFinish = () => (done < total ? setConfirmFinish(true) : finishNow());

  // Klaviatura. Tugma joylashuvi bo'yicha (e.code): kirill harfli klaviaturada ham ishlaydi.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!run || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open]')) return;
    const letter = /^Key([A-E])$/.exec(e.code)?.[1];
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (letter) pick(letter.charCodeAt(0) - 65);
    else if (digit) pick(Number(digit) - 1);
    else if (e.code === 'KeyF') flag();
    else if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (!e.repeat || e.key.startsWith('Arrow')) keys.current(e); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // Uzun xaritada joriy savol doim ko'rinib tursin (sahifa siljimaydi)
  const map = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = map.current;
    const cell = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !cell || box.scrollHeight <= box.clientHeight) return;
    const [b, c] = [box.getBoundingClientRect(), cell.getBoundingClientRect()];
    if (c.top < b.top + 8 || c.bottom > b.bottom - 8) box.scrollTop += c.top - b.top - (box.clientHeight - c.height) / 2;
  }, [at, run]);

  if (error) return <Problem error={error} mixed={!quizId} onRetry={() => load(() => true)} />;
  if (!run) return <PageLoading />;

  const { mode, questions } = run;
  const study = mode === 'study';
  const current = questions[at];
  const mine = answers[at];
  const shown = study ? feedback[at] : undefined;
  const cells: MapCell[] = answers.map((a, i) => ({ flagged: flags[i], state: a === -1 ? 'empty' : study && feedback[i] ? (feedback[i].isCorrect ? 'correct' : 'wrong') : 'answered' }));
  const last = at === total - 1;
  const spent = Math.max(0, Math.floor((now - run.startedAt) / 1000));

  const stateOf = (k: number): AnswerState => {
    if (shown) return k === shown.correctAnswer ? 'correct' : k === mine ? 'wrong' : 'idle';
    return k === mine ? 'selected' : 'idle';
  };
  const hint = shown
    ? shown.isCorrect ? "To'g'ri." : `Xato. To'g'ri javob: ${current.options[shown.correctAnswer]}. Savol «Xatolarim»ga tushdi.`
    : study ? (mine === -1 ? 'Javobni tanlang, natija darhol chiqadi.' : 'Tekshirilmoqda…')
    : mine === -1 ? "To'g'ri javoblar yakunda ochiladi." : "Yakunlaguncha javobni almashtirsangiz bo'ladi.";
  const note = shown?.explanation && !PLAIN.has(shown.explanation) ? shown.explanation : null;

  const page = isTma() ? (
    <QuizView
      title={run.title} mode={mode} question={current} at={at} total={total} done={done} cells={cells} mine={mine}
      stateOf={stateOf} revealed={Boolean(shown)} checking={checking} hint={hint} note={note} flagged={flags[at]}
      mistaken={run.mistaken.includes(at)} offline={progress.state === 'offline'}
      time={study ? null : { text: clock(left ?? spent), low: left !== null && left <= 60 }}
      onPick={pick} onGo={go} onFlag={flag} onFinish={askFinish} onStart={quizId ? askStart : undefined}
    />
  ) : (
    <div className="flex min-h-app flex-col bg-desk bg-grid-paper pb-safe">
      <header className="border-b border-line bg-paper pt-safe">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-[clamp(16px,3vw,44px)] py-3.5">
          <Link to="/" className="flex min-h-11 max-w-full min-w-0 items-center gap-2 font-bold text-link sm:max-w-[34%]" title={run.title}>
            <ChevronLeft className="size-5 shrink-0" strokeWidth={2.4} aria-hidden="true" /><span className="truncate">{run.title}</span>
          </Link>
          {mode === 'retry_wrong'
            ? <span className="rounded-btn bg-red-soft px-4 py-2.5 font-bold text-red">Xatolar ustida ishlash</span>
            : (
              <div role="group" aria-label="Rejim" className="flex gap-1 rounded-btn bg-pen-soft p-1">
                {(['exam', 'study'] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => mode !== m && askStart({ mode: m })} className={cn('min-h-11 rounded-[11px] px-5 font-bold transition-colors', mode === m ? 'bg-block text-on-block' : 'text-ink-2 hover:text-ink')}>
                    {m === 'exam' ? 'Imtihon' : "O'rganish"}
                  </button>
                ))}
              </div>
            )}
          <div className="flex items-center gap-5">
            {!study && (
              <span role="timer" aria-label={left === null ? 'Sarflangan vaqt' : 'Qolgan vaqt'} className={cn('font-mono text-[22px] font-bold', left !== null && left <= 60 && 'text-red')}>{clock(left ?? spent)}</span>
            )}
            <Button variant="outline" size="sm" className="min-h-11.5 rounded-xl border-ink px-5" onClick={askFinish}>Yakunlash</Button>
          </div>
        </div>
      </header>

      {progress.state !== 'ok' && (
        <p role="status" className="border-b border-marker bg-marker-soft px-[clamp(16px,3vw,44px)] py-3 font-semibold">
          {progress.state === 'offline'
            ? 'Internet uzildi. Javoblaringiz saqlangan, ulanishi bilan yuboramiz.'
            : <>Kirish muddati tugadi. Javoblaringiz shu qurilmada saqlangan. <Link to={`/login?next=${encodeURIComponent(location.pathname)}`} className="text-link underline">Qayta kiring</Link></>}
        </p>
      )}

      <div className="mx-auto flex w-full max-w-[1240px] grow flex-wrap content-start items-start gap-x-15 gap-y-8 px-[clamp(16px,3vw,44px)] pt-11 pb-10 lg:content-center">
        <aside aria-label="Savollar" className="order-2 w-full max-w-[340px] lg:order-none lg:max-w-[300px] lg:flex-[1_1_250px]">
          <div className="flex items-baseline justify-between"><h2 className="text-lg font-extrabold">Savollar</h2><span className="font-mono font-bold">{done} / {total}</span></div>
          <div ref={map} className="-mx-2 mt-1.5 max-h-[min(420px,60vh)] overflow-y-auto p-2">
            <QuestionMap cells={cells} current={at} onSelect={go} className="grid-cols-4 gap-2" />
          </div>
          <div className="mt-4 border-t-2 border-dashed border-ink/25 pt-4 text-[15px] leading-[1.9] text-ink-2">
            <div className="pointer-coarse:hidden">
              <div>Javob: <kbd className="font-mono font-bold">A B C D</kbd></div>
              <div>Keyingi yoki oldingi: <kbd className="font-mono font-bold">→ ←</kbd></div>
              <div>Belgilab qo'yish: <kbd className="font-mono font-bold">F</kbd></div>
            </div>
            {quizId && mode !== 'retry_wrong' && (
              <button type="button" onClick={() => askStart({ mode, shuffle: true })} className="mt-1 flex min-h-11 items-center gap-2 font-bold text-link"><Shuffle className="size-4.5" aria-hidden="true" />Savollarni aralashtirish</button>
            )}
          </div>
        </aside>

        <section ref={card} aria-label={`${at + 1}-savol, jami ${total} ta`} className="w-full min-w-0 scroll-mt-4 lg:w-auto lg:flex-[3_1_520px]">
          <Ticket
            title={`${at + 1}-savol`}
            aside={(
              <button type="button" aria-pressed={flags[at]} onClick={flag} className="flex min-h-11 items-center gap-2 px-1 font-sans font-bold">
                <Flag className={cn('size-4.5', flags[at] && 'fill-current')} strokeWidth={2.3} aria-hidden="true" />{flags[at] ? 'Belgilandi' : 'Belgilash'}
              </button>
            )}
          >
            <h1 className={cn('min-h-[2.5em] leading-tight font-bold tracking-[-0.015em] break-words whitespace-pre-wrap', current.question.length > 180 ? 'text-xl sm:text-2xl' : 'text-[clamp(24px,2.4vw,34px)] text-balance')}>{current.question}</h1>
            <div className="mt-7 grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-3">
              {current.options.map((o, k) => (
                <AnswerOption key={`${at}-${k}`} letter={String.fromCharCode(65 + k)} state={stateOf(k)} pressed={k === mine} onSelect={shown ? undefined : () => pick(k)}>{o}</AnswerOption>
              ))}
            </div>
            <div aria-live="polite" className="mt-7 min-h-6.5 text-[17px] text-ink-2">
              <p>{hint}</p>
              {note && <p className="mt-2 border-l-4 border-pen/40 pl-3.5 text-ink">{note}</p>}
            </div>
          </Ticket>
          <div className="mt-6.5 flex justify-between gap-3.5">
            <Button variant="outline" onClick={() => go(at - 1)} disabled={at === 0}>Oldingi</Button>
            <Button className="px-8.5" onClick={() => (last ? askFinish() : go(at + 1))}>{last ? 'Yakunlash' : 'Keyingi'}</Button>
          </div>
        </section>
      </div>
    </div>
  );

  return (
    <>
      {page}
      {confirmFinish && (
        <Dialog
          title="Testni yakunlaysizmi?"
          onClose={() => setConfirmFinish(false)}
          actions={<><Button variant="outline" size="sm" onClick={() => setConfirmFinish(false)}>Davom etish</Button><Button size="sm" onClick={finishNow}>Yakunlash</Button></>}
        >
          {total - done} ta savolga javob bermadingiz. Ular natijada javobsiz bo'lib hisoblanadi.
        </Dialog>
      )}
      {pending && (
        <Dialog
          title="Boshidan boshlaysizmi?"
          onClose={() => setPending(null)}
          actions={<><Button variant="outline" size="sm" onClick={() => setPending(null)}>Bekor qilish</Button><Button size="sm" onClick={() => begin(pending)}>Boshidan boshlash</Button></>}
        >
          {pending.shuffle ? 'Savol va variantlar aralashadi.' : `${pending.mode === 'study' ? "O'rganish" : 'Imtihon'} rejimiga o'tasiz.`} Bu urinishdagi {done} ta javob o'chadi.
        </Dialog>
      )}
      {progress.closing && (
        <Dialog title={timeUp ? 'Vaqt tugadi' : progress.closing === 'waiting' ? 'Internet uzildi' : 'Natija hisoblanyapti'}>
          <p role="status">{progress.closing === 'waiting' ? 'Javoblaringiz saqlangan, ulanishi bilan yuboramiz. Sahifani yopmang.' : 'Javoblaringiz yuborilyapti.'}</p>
        </Dialog>
      )}
    </>
  );
}

function Problem({ error, mixed, onRetry }: { error: ApiError; mixed: boolean; onRetry: () => void }) {
  const state = error.offline ? <EmptyState title={error.message} action={<Button onClick={onRetry}>Qayta urinish</Button>} />
    : error.paywall ? <EmptyState title="Xatolarni alohida yechish pullik tarifda ochiladi." action={<Button to="/pricing">Tariflarni ko'rish</Button>}>Testning o'zini bepul qayta yechsangiz ham bo'ladi.</EmptyState>
    : error.code === 'NO_WRONG_QUESTIONS' ? <EmptyState title="Takrorlanadigan xato qolmadi." action={<Button to={mixed ? '/library' : '/'}>Yangi test yechish</Button>} />
    : <EmptyState title={error.status === 404 ? 'Bu test topilmadi.' : error.message} action={<Button to="/">Daftarimga qaytish</Button>} />;
  return <div className="mx-auto max-w-[640px] px-4 py-16">{state}</div>;
}
