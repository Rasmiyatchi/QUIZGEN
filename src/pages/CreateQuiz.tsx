import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, FileText, ListPlus, PenLine, Sparkles } from 'lucide-react';
import { countReasons, mediaLines, mediaNotes, mergeDraft } from '../../shared/draft';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { useAppConfig } from '../lib/app-config';
import { splitOf, type FileDraft } from '../lib/upload';
import { cn } from '../lib/utils';
import { useBackButton, useHaptic, useMainButton } from '../tma/hooks';
import FileDrop, { type FileDropHandle } from '../components/FileDrop';
import FormatGuide from '../components/FormatGuide';
import GateNotice from '../components/GateNotice';
import QuestionList from '../components/editor/QuestionList';
import QuizFields, { EMPTY_META, type QuizMeta } from '../components/editor/QuizFields';
import SaveBar from '../components/editor/SaveBar';
import { placeBody } from '../components/PlaceFields';
import { cleaned, goToQuestion, isOpen, useQuestions } from '../components/editor/questions';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { field } from '../components/ui/field';

type Method = 'file' | 'text' | 'ai' | 'manual';
const METHODS: [Method, string, typeof FileText][] = [['file', 'Fayldan', FileText], ['text', 'Matndan', ListPlus], ['ai', 'AI yordamida', Sparkles], ['manual', "O'zim yozaman", PenLine]];
const COUNTS = [5, 10, 20, 30, 50];

/** /create — yangi test: savollar manbasi, keyin (kerak bo'lsa) tahrir va saqlash. */
export default function CreateQuiz() {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const haptic = useHaptic();
  const config = useAppConfig();
  const { subscription, refreshSubscription } = useAuth();
  const [method, setMethod] = useState<Method>('file');
  const [checkFirst, setCheckFirst] = useState(false);
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError | null>(null);
  /** Savollar o'qilgan: tahrir ochiq */
  const [draft, setDraft] = useState<{ source: string; notes: string[] } | null>(null);
  const [editing, setEditing] = useState(false);
  const [strict, setStrict] = useState(false);
  const [meta, setMeta] = useState<QuizMeta>(EMPTY_META);
  const list = useQuestions();
  const drop = useRef<FileDropHandle>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const open = useCallback((source: string, questions: Parameters<typeof list.load>[0], notes: string[] = [], title = '') => {
    list.load(questions);
    setDraft({ source, notes });
    setMeta((m) => ({ ...m, title: m.title || title }));
    setStrict(false);
    setProblem(null);
    setEditing(true);
    window.scrollTo(0, 0);
  }, [list.load]);
  const onDraft = useCallback((d: FileDraft) => {
    // Rasm va formula soni sahifaning o'zida sanaladi: egasi tuzatgan sari kamayib boradi
    const rest = d.notice?.replace(mediaNotes(d.questions).join(' '), '').trim();
    open(d.source, d.questions, rest ? [rest] : [], d.title);
  }, [open]);

  useEffect(() => {
    if (!editing) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editing]);

  const attempt = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try { await work(); } catch (e) { if (alive.current) setProblem(e as ApiError); } finally { if (alive.current) setBusy(false); }
  };

  const readText = () => attempt(async () => {
    const d = await api('POST', '/api/drafts/text', { text });
    // Noaniq savolning sababi o'z kartasida yozilgan
    const notes = (d.report?.warnings || []).filter((w: string) => !w.includes("qo'lda tekshirish kerak")).slice(0, 5);
    open('hemis', mergeDraft(d.questions, d.review), notes);
  });

  const askAi = () => attempt(async () => {
    const { job: { id } } = await api('POST', '/api/ai/jobs', { prompt: topic, count });
    const until = Date.now() + 180_000;
    while (alive.current && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1500));
      const job = await api('GET', `/api/ai/jobs/${id}`).then((d) => d.job, (e: ApiError) => { if (!e.offline) throw e; });
      if (job?.status === 'failed') throw new ApiError(job.error || "AI savol tuza olmadi. Birozdan keyin qayta urinib ko'ring.", 400);
      if (job?.status === 'done') return alive.current ? open('gemini', job.questions, [job.notice, job.dropped && `${job.dropped} ta takror yoki yaroqsiz savol olib tashlandi.`].filter(Boolean)) : undefined;
    }
    if (alive.current) throw new ApiError("AI hali javob bermadi. Birozdan keyin qayta urinib ko'ring.", 504);
  });

  const unread = countReasons(list.questions.filter(isOpen));
  const save = () => {
    if (!list.questions.length) return toast.info('Kamida bitta savol kerak.');
    if (list.problem) { setStrict(true); return goToQuestion(list.problem.key); }
    return attempt(async () => {
      const d = await api('POST', '/api/quizzes', { title: meta.title.trim() || undefined, category: meta.category, timeLimitMinutes: meta.time, visibility: meta.visibility, questions: list.questions.map(cleaned), sourceType: draft?.source, temporary: true, ...placeBody(meta.place) });
      haptic.notify('success');
      const split = splitOf(d);
      if (d.notice && !split) toast.info(d.notice);
      navigate(`/review/${d.quiz.id}`, { replace: true, state: { split } });
    });
  };

  const aiOff = config?.hasGeminiKey === false;
  const start = { file: () => drop.current?.pick(), text: readText, ai: askAi, manual: () => { open('manual', []); list.add(); } }[method];
  const canStart = { file: true, text: text.trim().length >= 10, ai: !aiOff && topic.trim().length >= 3, manual: true }[method];
  const startText = { file: 'Fayl tanlash', text: 'Savollarga ajratish', ai: 'Savol tuzish', manual: 'Birinchi savolni yozish' }[method];
  const backToSource = () => { setProblem(null); setEditing(false); };
  // Fayl oynasini faqat sahifaning o'zidagi bosish ochadi, Telegram tugmasi emas: u yerda FileDrop'ning tugmasi qoladi
  const hasStart = method !== 'file' && !(method === 'ai' && aiOff);
  // Obuna so'ralganda ekranda bitta asosiy tugma: "A'zo bo'ldim". U to'xtagan ishni o'zi davom ettiradi
  const gated = problem?.code === 'SUBSCRIBE';
  const native = useMainButton(gated ? null : editing ? { text: 'Testni saqlash', loading: busy, onClick: save }
    : hasStart ? { text: startText, disabled: !canStart, loading: busy, onClick: start } : null);
  useBackButton(editing ? backToSource : null);

  const failure = problem && (gated ? (
    <GateNotice key={problem.message} action="create" channels={problem.data.channels} onJoined={editing ? save : start} />
  ) : (
    <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-1">
      <p className="font-semibold text-red">{problem.data?.details?.[0]?.message || problem.message}</p>
      {problem.paywall && <Link to="/pricing" className="flex min-h-11 items-center font-bold text-link underline">Tariflarni ko'rish</Link>}
    </div>
  ));

  if (editing) {
    const read = draft?.source === 'manual' ? 'Savollarni yozing' : `${list.questions.length} savol ${draft?.source === 'gemini' ? 'tuzildi' : "o'qildi"}`;
    return (
      <div className="bg-desk">
        <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-5 md:pt-8">
          <button type="button" onClick={backToSource} className="flex min-h-11 tma:hidden items-center gap-2 font-bold text-link"><ChevronLeft className="size-5" strokeWidth={2.4} aria-hidden="true" />Boshqa manba</button>
          <h1 className="mt-1 text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em] text-balance">{read}</h1>
          {mediaLines(unread).map((l) => <p key={l} className="mt-2.5 text-lg text-ink-2">{l}</p>)}
          {unread.answer > 0 && <p className="mt-2.5 text-lg text-ink-2">{unread.answer} tasida to'g'ri javob aniq emas. Hozir belgilasangiz ham, saqlab keyin tuzatsangiz ham bo'ladi.</p>}
          {draft?.notes.map((n) => <p key={n} className="mt-1.5 text-ink-2">{n}</p>)}
          <div className="mt-7 grid items-start gap-x-10 gap-y-8 max-lg:grid-cols-[minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)]">
            <aside aria-label="Test haqida" className="rounded-card border border-line bg-paper p-5 lg:sticky lg:top-24"><QuizFields isNew value={meta} onChange={(next) => setMeta((m) => ({ ...m, ...next }))} /></aside>
            <QuestionList questions={list.questions} strict={strict} onEdit={list.edit} onRemove={list.remove} onAdd={list.add} />
          </div>
        </div>
        <SaveBar problem={strict ? list.problem : null} undo={list.removed && { at: list.removed.at, onUndo: list.undo }} action={!native && !gated && <Button loading={busy} onClick={save} className="max-sm:w-full">Testni saqlash</Button>}>
          {failure || <span className={native ? 'block py-2' : 'max-sm:hidden'}>Hali saqlanmagan: sahifani yopsangiz, savollar yo'qoladi.</span>}
        </SaveBar>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1000px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
      <h1 className="text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em]">Yangi test</h1>
      <div role="group" aria-label="Savollar qayerdan olinadi" className="mt-6 grid grid-cols-2 gap-2 md:grid-cols-4">
        {METHODS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={method === id} disabled={busy} onClick={() => { setMethod(id); setProblem(null); if (id === 'ai') refreshSubscription(); }} className={cn('flex min-h-14 items-center gap-2.5 rounded-xl px-4 text-left leading-tight font-bold', method === id ? 'bg-block text-on-block' : 'bg-pen-soft hover:bg-pen/15')}>
            <Icon className="size-5 shrink-0" aria-hidden="true" />{label}
          </button>
        ))}
      </div>

      <div className="mt-6 flex flex-col gap-5">
        {method === 'file' && (
          <>
            <FileDrop ref={drop} primary className="sm:min-h-44" onDraft={checkFirst ? onDraft : undefined} />
            <label className="flex min-h-11 w-fit items-center gap-3 font-semibold"><input type="checkbox" checked={checkFirst} onChange={(e) => setCheckFirst(e.target.checked)} className="size-5.5 shrink-0 accent-pen" />Saqlashdan oldin savollarni o'zim ko'rib chiqaman</label>
          </>
        )}
        {method === 'text' && (
          <label className="block font-semibold">Savollar matni
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} placeholder={'1. Savol matni?\nA) birinchi variant\nB) ikkinchi variant\nJavob: B'} className={cn(field, 'mt-1.5 font-mono text-[15px] leading-relaxed')} />
          </label>
        )}
        {method === 'ai' && (aiOff
          ? <EmptyState title="AI yordami hozircha yoqilmagan." action={<Button onClick={() => setMethod('file')}>Fayl yuklash</Button>}>Tayyor savollaringiz bo'lsa, faylini yuklang yoki matnini qo'ying.</EmptyState>
          : (
            <>
              <label className="block font-semibold">Mavzu yoki konspekt matni
                <textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={8} maxLength={120_000} placeholder="Masalan: yurak qisqarishi, sistola va diastola, yurak sikli bosqichlari" className={cn(field, 'mt-1.5')} />
              </label>
              <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 font-semibold">Nechta savol
                <select value={count} onChange={(e) => setCount(Number(e.target.value))} className={cn(field, 'min-h-12 w-28')}>{COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}</select>
                <span className="font-normal text-ink-2">Bugun yana {subscription.ai_tests_remaining} marta tuzsa bo'ladi.</span>
              </label>
              <p className="text-ink-2">AI adashishi mumkin. Saqlashdan oldin savol va javoblarni o'qib chiqing.</p>
            </>
          ))}
        {method === 'manual' && <p className="max-w-[60ch] text-lg text-ink-2">Savolni yozasiz, variantlarini kiritasiz va to'g'risining harfini bosasiz. Keyin yana savol qo'shasiz.</p>}

        {failure}
        {busy && method === 'ai' && <p role="status" className="text-ink-2">AI savollarni tuzyapti. Sahifani yopmang.</p>}
        {hasStart && !native && !gated && <Button size="lg" loading={busy} disabled={!canStart} onClick={start} className="w-full sm:w-fit">{startText}</Button>}
        {draft && list.questions.length > 0 && !busy && <button type="button" onClick={() => setEditing(true)} className="min-h-11 w-fit font-bold text-link">Boshlangan testga qaytish, {list.questions.length} savol</button>}
        {(method === 'file' || method === 'text') && <FormatGuide />}
      </div>
    </div>
  );
}
