import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useMaxUploadMb } from '../lib/upload-limit';
import { useI18n } from '../lib/i18n';
import { useToast } from '../components/Toast';
import { useTelegramMainButton } from '../lib/tma-hooks';
import { triggerHaptic } from '../lib/telegram-tma';
import { FileText, ClipboardPaste, Sparkles, PenLine, Loader2, Plus, Trash2, Check, ArrowRight, ArrowLeft, Link2, Send, UploadCloud } from 'lucide-react';
import { cn } from '../lib/utils';
import AddToLibrary from '../components/AddToLibrary';
import { mergeDraft, type DraftQuestion } from '../../shared/draft';

/**
 * /create — ustа (bot bilan bir xil oqim): Manba → Tekshirish → Sozlamalar → Nashr.
 * Parser/AI serverda; bu yerda faqat qoralama tahriri. Nashr: POST /api/quizzes (QuizCreationService.publish).
 */
type Step = 'source' | 'review' | 'settings' | 'done';
type Method = 'file' | 'text' | 'ai' | 'manual';
type Visibility = 'private' | 'unlisted' | 'public';

/** correctAnswer = -1: javob hali belgilanmagan */
type Q = DraftQuestion;
const isOpen = (q: Q) => !!q.needsReview && q.correctAnswer < 0;
interface Report { totalFound: number; validQuestions: number; needsReviewCount: number; warnings: string[] }

const blankQ = (): Q => ({ question: '', options: ['', '', '', ''], correctAnswer: 0 });
const STEPS: Step[] = ['source', 'review', 'settings', 'done'];

export default function CreateQuiz() {
  const [params] = useSearchParams();
  const reviewId = params.get('review');
  return reviewId ? <AnswerReview key={reviewId} quizId={reviewId} /> : <CreateWizard />;
}

/** Fayldagi noaniqlik sababi va asl matni */
function ReviewNote({ reason, source }: { reason?: 'none' | 'multiple'; source?: string }) {
  const { t } = useI18n();
  return (
    <div className="mb-3 rounded-xl border border-marker bg-marker-soft px-3 py-2 text-sm text-ink">
      <span className="font-bold">{t(`create.review.${reason || 'none'}`)}</span>
      {source && (
        <details className="mt-1 text-ink-2">
          <summary className="cursor-pointer text-ink-3">{t('create.review.source')}</summary>
          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-sm">{source}</pre>
        </details>
      )}
    </div>
  );
}

/** /create?review=<testId>: saqlangan testdagi javobi noaniq savollar. Har bir javob darhol saqlanadi. */
function AnswerReview({ quizId }: { quizId: string; key?: React.Key }) {
  const { authFetch } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [quiz, setQuiz] = useState<any>(null);
  const [items, setItems] = useState<{ id: string; question: string; options: string[]; reviewReason?: 'none' | 'multiple'; sourceText?: string }[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    authFetch(`/api/quizzes/${quizId}/review`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || t('common.error'));
        if (alive) { setQuiz(d.quiz); setItems(d.questions); }
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [quizId]);

  const mark = async (questionId: string, correctAnswer: number) => {
    setSaving(questionId);
    try {
      const r = await authFetch(`/api/quizzes/${quizId}/questions/${questionId}/answer`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correctAnswer }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || t('common.error'));
      setAnswers((a) => ({ ...a, [questionId]: correctAnswer }));
      setQuiz((q: any) => ({ ...q, total_questions: d.total_questions }));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(null);
    }
  };

  const left = items.filter((q) => answers[q.id] === undefined).length;

  return (
    <div className="max-w-3xl mx-auto w-full px-4 pt-4 pb-28 space-y-4">
      <h1 className="text-2xl font-extrabold text-ink">{t('create.review.title')}</h1>
      {error && <p className="text-base text-red" role="alert">{error}</p>}
      {!quiz && !error && <Loader2 className="w-6 h-6 animate-spin text-ink-3" aria-label={t('common.loading')} />}
      {quiz && (
        <>
          <p className="text-base text-ink-2">{quiz.title} · {t('common.questions', { n: quiz.total_questions })}</p>
          <p className="text-sm font-bold text-ink" role="status">{left > 0 ? t('create.review.left', { n: left }) : t('create.review.empty')}</p>
          {items.map((q, i) => (
            <div key={q.id} className="bg-paper border rounded-card p-5 sm:p-6 border-line">
              <span className="text-sm font-bold text-link">{i + 1} / {items.length}</span>
              <p className="text-sm font-bold text-ink my-2 whitespace-pre-wrap">{q.question}</p>
              <ReviewNote reason={q.reviewReason} source={q.sourceText} />
              <div className="space-y-2">
                {q.options.map((o, k) => (
                  <button key={k} onClick={() => mark(q.id, k)} disabled={saving === q.id} aria-pressed={answers[q.id] === k} className={cn('w-full flex items-center gap-3 p-2.5 rounded-xl border text-left text-sm disabled:opacity-60', answers[q.id] === k ? 'bg-green-soft border-green-line/40 text-ink' : 'border-line hover:border-pen text-ink-2')}>
                    <span className={cn('w-7 h-7 rounded-lg text-sm font-bold shrink-0 flex items-center justify-center', answers[q.id] === k ? 'bg-green-solid text-on-pen' : 'bg-desk text-ink-3')}>{String.fromCharCode(65 + k)}</span>
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {quiz.total_questions > 0 && <Link to={`/quiz/${quiz.id}`} className="px-5 py-3 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm min-h-11">{t('create.open')}</Link>}
            <Link to="/library?tab=mine" className="px-5 py-3 rounded-btn bg-paper border border-line text-ink-2 font-bold text-sm min-h-11">{t('nav.library')}</Link>
          </div>
        </>
      )}
    </div>
  );
}

function CreateWizard() {
  const { authFetch } = useAuth();
  const maxMb = useMaxUploadMb();
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('source');
  const [method, setMethod] = useState<Method>('file');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiCount, setAiCount] = useState(10);
  const [questions, setQuestions] = useState<Q[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Umumiy');
  const [categories, setCategories] = useState<string[]>(['Umumiy']);
  const [time, setTime] = useState(0);
  const [visibility, setVisibility] = useState<Visibility>('unlisted');
  const [created, setCreated] = useState<any>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch('/api/categories').then((r) => r.json()).then((d) => d.categories && setCategories(d.categories)).catch(() => {});
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, []);

  const fail = (e: any, fallback = t('common.error')) => toast.error(e?.message || fallback);

  const gotoReview = (qs: Q[], rep: Report | null, suggested?: string) => {
    setQuestions(qs);
    setReport(rep);
    if (suggested && !title) setTitle(suggested);
    setStep('review');
  };

  // ---------- 1) Manba ----------
  const readSource = async () => {
    setBusy(true);
    try {
      if (method === 'manual') return gotoReview([blankQ()], null);

      if (method === 'text') {
        const res = await authFetch('/api/drafts/text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || t('common.error'));
        return gotoReview(mergeDraft(d.questions, d.review), d.report);
      }

      if (method === 'file') {
        if (!file) return toast.error(t('create.file.hint'));
        const fd = new FormData();
        fd.append('file', file);
        const res = await authFetch('/api/drafts/file', { method: 'POST', body: fd });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || t('common.error'));
        return gotoReview(mergeDraft(d.questions, d.review), d.report, d.suggestedTitle);
      }

      // AI: fon vazifasi + polling
      const res = await authFetch('/api/ai/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: aiPrompt, count: aiCount }) });
      const d = await res.json();
      if (res.status === 402) { toast.info(d.error || t('paywall.quota')); navigate('/pricing'); return; }
      if (!res.ok) throw new Error(d.error || t('common.error'));
      const jobId = d.job.id as string;
      const started = Date.now();
      await new Promise<void>((resolve, reject) => {
        const tick = async () => {
          try {
            const r = await authFetch(`/api/ai/jobs/${jobId}`);
            const j = (await r.json()).job;
            if (j?.status === 'done') { gotoReview(j.questions, { totalFound: j.questions.length + (j.dropped || 0), validQuestions: j.questions.length, needsReviewCount: 0, warnings: [...(j.notice ? [j.notice] : []), ...(j.dropped ? [`${j.dropped} ta yaroqsiz/takror savol tashlandi`] : [])] }); return resolve(); }
            if (j?.status === 'failed') return reject(new Error(j.error || t('common.error')));
            if (Date.now() - started > 180_000) return reject(new Error('AI javob bermadi (vaqt tugadi). Kvota qaytarildi.'));
            pollRef.current = setTimeout(tick, 1500);
          } catch (e) { reject(e); }
        };
        tick();
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // ---------- 2) Tekshirish (tahrirlash) ----------
  const updateQ = (i: number, patch: Partial<Q>) => setQuestions((qs) => qs.map((q, k) => (k === i ? { ...q, ...patch } : q)));
  const updateOpt = (i: number, o: number, v: string) => setQuestions((qs) => qs.map((q, k) => (k === i ? { ...q, options: q.options.map((x, m) => (m === o ? v : x)) } : q)));
  const addOpt = (i: number) => setQuestions((qs) => qs.map((q, k) => (k === i && q.options.length < 6 ? { ...q, options: [...q.options, ''] } : q)));
  const removeOpt = (i: number, o: number) =>
    setQuestions((qs) => qs.map((q, k) => {
      if (k !== i || q.options.length <= 2) return q;
      const options = q.options.filter((_, m) => m !== o);
      // To'g'ri variant o'chirilsa, javob qaytadan belgilanadi: birinchi variant jimgina tanlanmaydi
      const correctAnswer = q.correctAnswer === o ? -1 : q.correctAnswer > o ? q.correctAnswer - 1 : q.correctAnswer;
      return { ...q, options, correctAnswer };
    }));

  const cleaned = useMemo(
    () => questions.map((q) => {
      const opts = q.options.map((o) => o.trim());
      const keep = opts.map((o, i) => (o ? i : -1)).filter((i) => i >= 0);
      const base = { question: q.question.trim(), options: keep.map((i) => opts[i]), correctAnswer: keep.indexOf(q.correctAnswer), explanation: q.explanation };
      return isOpen(q) ? { ...base, needsReview: true, reviewReason: q.reviewReason, sourceText: q.sourceText?.slice(0, 4000) } : base;
    }),
    [questions]
  );
  const openCount = questions.filter(isOpen).length;
  const firstInvalid = cleaned.findIndex((q) => !q.question || q.options.length < 2 || (q.correctAnswer < 0 && !('needsReview' in q)));

  const toSettings = () => {
    if (cleaned.length === 0) return toast.error(t('create.noQuestions'));
    if (firstInvalid >= 0) return toast.error(`${firstInvalid + 1}-savol to'liq emas (matn, kamida 2 variant va to'g'ri javob kerak)`);
    setStep('settings');
  };

  // ---------- 3) Nashr ----------
  const publish = async () => {
    setBusy(true);
    try {
      const res = await authFetch('/api/quizzes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim() || undefined, category, timeLimitMinutes: time, visibility, questions: cleaned, sourceType: method === 'ai' ? 'gemini' : method === 'manual' ? 'manual' : 'hemis' }),
      });
      const d = await res.json();
      if (res.status === 402) { toast.info(d.error || t('toast.paywall')); if (d.paywall) navigate('/pricing'); return; }
      if (!res.ok) throw new Error(d.details?.[0]?.message || d.error || t('common.error'));
      triggerHaptic('notification', 'success');
      if (d.truncated) toast.info(`Tarif chegarasi: faqat ${d.maxQuestions} ta savol saqlandi.`);
      setCreated(d.quiz);
      setStep('done');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const shareUrl = created ? `${window.location.origin}/q/${created.slug || created.id}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(shareUrl); toast.success(t('common.copied')); } catch { toast.info(shareUrl); } };

  // Telegram Mini App: pastdagi asosiy tugma joriy bosqichning amalini bajaradi
  const answerable = (created?.total_questions || 0) > 0;
  const reviewPath = `/create?review=${created?.id}`;
  const main = step === 'source' ? { text: t('create.parse'), fn: readSource, ok: !busy }
    : step === 'review' ? { text: t('common.next'), fn: toSettings, ok: true }
    : step === 'settings' ? { text: t('common.publish'), fn: publish, ok: !busy }
    : answerable ? { text: t('create.open'), fn: () => navigate(`/quiz/${created?.id}`), ok: true }
    : { text: t('create.review.title'), fn: () => navigate(reviewPath), ok: true };
  useTelegramMainButton({ text: main.text, visible: true, disabled: !main.ok, loading: busy, onClick: main.fn });

  const card = 'bg-paper border rounded-card p-5 sm:p-6 border-line';
  const inputCls = 'w-full bg-paper border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink focus:border-pen';
  const stepIdx = STEPS.indexOf(step);

  return (
    <div className="max-w-3xl mx-auto w-full px-4 pt-4 pb-28">
      <h1 className="text-2xl font-extrabold text-ink mb-4">{t('create.title')}</h1>

      <ol className="flex items-center gap-2 mb-6" aria-label="Bosqichlar">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2 flex-1">
            <span className={cn('w-7 h-7 rounded-full text-sm font-bold flex items-center justify-center shrink-0', i < stepIdx ? 'bg-green-solid text-on-pen' : i === stepIdx ? 'bg-pen text-on-pen' : 'bg-desk text-ink-3')} aria-current={i === stepIdx ? 'step' : undefined}>
              {i < stepIdx ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className={cn('text-sm font-bold hidden sm:block', i === stepIdx ? 'text-ink' : 'text-ink-3')}>{t(`create.step.${s}`)}</span>
            {i < STEPS.length - 1 && <span className="h-px bg-desk flex-1" />}
          </li>
        ))}
      </ol>

      {step === 'source' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2" role="tablist">
            {([['file', FileText], ['text', ClipboardPaste], ['ai', Sparkles], ['manual', PenLine]] as [Method, any][]).map(([m, Icon]) => (
              <button key={m} role="tab" aria-selected={method === m} onClick={() => setMethod(m)} className={cn('p-3 rounded-btn border text-sm font-bold flex items-center gap-2 text-left transition-colors', method === m ? 'bg-pen-soft border-pen text-ink' : 'bg-paper border-line text-ink-2 hover:border-pen')}>
                <Icon className="w-4 h-4 shrink-0" /> {t(`create.method.${m}`)}
              </button>
            ))}
          </div>

          <div className={card}>
            {method === 'file' && (
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-line hover:border-pen rounded-btn py-10 cursor-pointer text-center">
                <UploadCloud className="w-8 h-8 text-link" />
                <span className="text-sm font-bold text-ink-2">{file ? file.name : t('create.file.hint')}</span>
                <span className="text-sm text-ink-3">.docx · .txt · .pdf{maxMb ? ` · ${maxMb} MB` : ''}</span>
                <input type="file" accept=".docx,.txt,.pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </label>
            )}
            {method === 'text' && <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder={t('create.text.hint')} className={cn(inputCls, 'font-mono text-sm')} aria-label={t('create.text.hint')} />}
            {method === 'ai' && (
              <div className="space-y-3">
                <textarea value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} rows={6} placeholder={t('create.ai.hint')} className={inputCls} aria-label={t('create.ai.hint')} />
                <label className="text-sm font-bold text-ink-3 flex items-center gap-3">
                  {t('create.ai.count')}
                  <select value={aiCount} onChange={(e) => setAiCount(Number(e.target.value))} className="bg-paper border border-line rounded-lg px-2 py-1 text-ink">
                    {[5, 10, 20, 30, 50].map((n) => <option key={n} value={n} className="bg-paper">{n}</option>)}
                  </select>
                </label>
              </div>
            )}
            {method === 'manual' && <p className="text-base text-ink-3">{t('create.review.hint')}</p>}
          </div>

          <button onClick={readSource} disabled={busy || (method === 'text' && text.trim().length < 10) || (method === 'ai' && aiPrompt.trim().length < 3)} className="w-full py-3.5 rounded-btn bg-pen hover:opacity-90 disabled:opacity-50 text-on-pen font-bold text-sm flex items-center justify-center gap-2">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> {method === 'ai' ? t('create.ai.running') : t('common.loading')}</> : <>{t('create.parse')} <ArrowRight className="w-4 h-4" /></>}
          </button>
        </div>
      )}

      {step === 'review' && (
        <div className="space-y-4">
          {report && (
            <div className="rounded-btn border border-line bg-paper p-4 text-sm space-y-1" role="status">
              <div className="font-extrabold text-green">{t('create.report.read', { n: report.validQuestions })}</div>
              {report.needsReviewCount > 0 && <div className="font-bold text-ink">{t('create.report.unsure', { n: report.needsReviewCount })}</div>}
              {report.warnings.slice(0, 5).map((w, i) => <div key={i} className="text-ink-3">• {w}</div>)}
            </div>
          )}
          <p className="text-sm text-ink-3">{t('create.review.hint')}</p>

          {questions.map((q, i) => (
            <div key={i} className={cn(card, (firstInvalid === i || isOpen(q)) && 'border-marker')}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-bold text-link">{i + 1} / {questions.length}</span>
                <button onClick={() => setQuestions((qs) => qs.filter((_, k) => k !== i))} aria-label={t('common.remove')} className="text-red hover:text-red p-1"><Trash2 className="w-4 h-4" /></button>
              </div>
              <textarea value={q.question} onChange={(e) => updateQ(i, { question: e.target.value })} rows={2} className={cn(inputCls, 'mb-3 resize-none')} aria-label={`${i + 1}-savol`} />
              {isOpen(q) && <ReviewNote reason={q.reviewReason} source={q.sourceText} />}
              <div className="space-y-2">
                {q.options.map((o, k) => (
                  <div key={k} className={cn('flex items-center gap-2 p-1.5 rounded-xl border', q.correctAnswer === k ? 'bg-green-soft border-green-line/40' : 'border-line')}>
                    <button onClick={() => updateQ(i, { correctAnswer: k })} aria-pressed={q.correctAnswer === k} aria-label={`${String.fromCharCode(65 + k)} — to'g'ri javob`} className={cn('w-7 h-7 rounded-lg text-sm font-bold shrink-0', q.correctAnswer === k ? 'bg-green-solid text-on-pen' : 'bg-desk text-ink-3')}>{String.fromCharCode(65 + k)}</button>
                    <input value={o} onChange={(e) => updateOpt(i, k, e.target.value)} className="flex-1 bg-transparent text-sm text-ink" aria-label={`${String.fromCharCode(65 + k)} variant`} />
                    {q.options.length > 2 && <button onClick={() => removeOpt(i, k)} aria-label={t('common.remove')} className="text-ink-3 hover:text-red px-1"><Trash2 className="w-3.5 h-3.5" /></button>}
                  </div>
                ))}
                {q.options.length < 6 && <button onClick={() => addOpt(i)} className="text-sm font-bold text-link hover:text-link flex items-center gap-1"><Plus className="w-3 h-3" /> variant</button>}
              </div>
            </div>
          ))}

          <button onClick={() => setQuestions((qs) => [...qs, blankQ()])} className="w-full py-3 border-2 border-dashed border-line hover:border-pen rounded-btn text-sm font-bold text-ink-2 hover:text-ink flex items-center justify-center gap-2"><Plus className="w-4 h-4" /> {t('create.addQuestion')}</button>

          {openCount > 0 && <p className="text-sm text-ink" role="status">{t('create.review.later', { n: openCount })}</p>}

          <div className="flex gap-2">
            <button onClick={() => setStep('source')} className="px-5 py-3 rounded-btn bg-paper border border-line text-ink-2 text-sm font-bold flex items-center gap-2 min-h-11"><ArrowLeft className="w-4 h-4" /> {t('common.back')}</button>
            <button onClick={toSettings} className="flex-1 py-3 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center justify-center gap-2">{t('common.next')} <ArrowRight className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {step === 'settings' && (
        <div className="space-y-4">
          <div className={cn(card, 'space-y-4')}>
            <label className="block text-sm font-bold text-ink-3">{t('create.name')}
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={`Test (${cleaned.length})`} className={cn(inputCls, 'mt-1')} />
            </label>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm font-bold text-ink-3">{t('create.category')}
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={cn(inputCls, 'mt-1')}>
                  {categories.map((c) => <option key={c} value={c} className="bg-paper">{c}</option>)}
                </select>
              </label>
              <label className="block text-sm font-bold text-ink-3">{t('create.time')}
                <input type="number" min={0} max={600} value={time} onChange={(e) => setTime(Math.max(0, Math.min(600, parseInt(e.target.value) || 0)))} className={cn(inputCls, 'mt-1')} />
              </label>
            </div>
          </div>

          <fieldset className={card}>
            <legend className="text-sm font-bold text-ink-2 px-1">{t('create.visibility')}</legend>
            <div className="grid gap-2 mt-2">
              {(['private', 'unlisted', 'public'] as Visibility[]).map((v) => (
                <label key={v} className={cn('flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm font-bold', visibility === v ? 'bg-pen-soft border-pen text-ink' : 'border-line text-ink-2')}>
                  <input type="radio" name="visibility" checked={visibility === v} onChange={() => setVisibility(v)} className="accent-pen" />
                  {t(`vis.${v}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex gap-2">
            <button onClick={() => setStep('review')} className="px-5 py-3 rounded-btn bg-paper border border-line text-ink-2 text-sm font-bold flex items-center gap-2 min-h-11"><ArrowLeft className="w-4 h-4" /> {t('common.back')}</button>
            <button onClick={publish} disabled={busy} className="flex-1 py-3 rounded-btn bg-green-solid hover:opacity-90 disabled:opacity-60 text-on-pen font-bold text-sm flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} {t('common.publish')}
            </button>
          </div>
        </div>
      )}

      {step === 'done' && created && (
        <div className={cn(card, 'text-center space-y-4')}>
          <div className="w-14 h-14 rounded-full bg-green-soft border border-green-line/40 text-green flex items-center justify-center mx-auto"><Check className="w-7 h-7" /></div>
          <h2 className="text-xl font-extrabold text-ink">{t('create.published')}</h2>
          <p className="text-base text-ink-2">{created.title} · {t('common.questions', { n: created.total_questions })}</p>
          {created.visibility !== 'private' ? (
            <div className="flex items-center gap-2 bg-paper border border-line rounded-xl px-3 py-2 text-sm text-ink-2 break-all text-left">
              <Link2 className="w-4 h-4 shrink-0 text-link" /> <span className="flex-1">{shareUrl}</span>
              <button onClick={copy} className="font-bold text-link shrink-0">{t('common.copy')}</button>
            </div>
          ) : <p className="text-sm text-ink-3">{t('vis.private')}</p>}
          {created.review_count > 0 && <Link to={reviewPath} className="block text-sm font-bold text-ink underline">{t('create.review.fix', { n: created.review_count })}</Link>}
          <div className="flex flex-wrap gap-2 justify-center">
            {answerable && <button onClick={() => navigate(`/quiz/${created.id}`)} className="px-5 py-3 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm min-h-11">{t('create.open')}</button>}
            {created.visibility !== 'private' && (
              <a href={`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(created.title)}`} target="_blank" rel="noreferrer" className="px-5 py-3 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center gap-2 min-h-11"><Send className="w-4 h-4" /> {t('create.openChat')}</a>
            )}
            <Link to="/library" className="px-5 py-3 rounded-btn bg-paper border border-line text-ink-2 font-bold text-sm min-h-11">{t('nav.library')}</Link>
          </div>
          {answerable && <AddToLibrary quizId={created.id} visibility={created.visibility} onChange={(v) => setCreated((c: any) => ({ ...c, visibility: v }))} />}
        </div>
      )}
    </div>
  );
}
