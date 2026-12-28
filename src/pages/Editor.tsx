import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { downloadExport, type ExportFormat } from '../lib/download';
import BackLink from '../components/BackLink';
import PageLoading from '../components/PageLoading';
import Paywall from '../components/Paywall';
import { placeBody, placeDraft } from '../components/PlaceFields';
import { useToast } from '../components/Toast';
import QuestionList from '../components/editor/QuestionList';
import QuizFields, { EMPTY_META, type QuizMeta } from '../components/editor/QuizFields';
import SaveBar from '../components/editor/SaveBar';
import { cleaned, goToQuestion, problemOf, useQuestions, type EditableQuestion } from '../components/editor/questions';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';

const FORMATS: Record<string, string> = { txt: 'HEMIS .txt', docx: 'Word', xlsx: 'Excel', json: 'JSON' };
interface Snapshot { meta: QuizMeta; questions: EditableQuestion[] }
type Status = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** /editor/:quizId — savollarni tuzatish. O'zgarish 1,5 soniyadan keyin o'zi saqlanadi. */
export default function Editor() {
  const { quizId = '' } = useParams();
  const { user, authFetch } = useAuth();
  const api = useApi();
  const toast = useToast();
  const [access, setAccess] = useState<{ editor: boolean; formats: string[] } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [openCount, setOpenCount] = useState(0);
  const [meta, setMeta] = useState<QuizMeta>(EMPTY_META);
  const [status, setStatus] = useState<Status>('idle');
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [savedAt, setSavedAt] = useState('');
  const [exporting, setExporting] = useState('');
  const [strict, setStrict] = useState(false);
  const list = useQuestions();
  const { questions } = list;

  const latest = useRef<Snapshot>({ meta, questions });
  latest.current = { meta, questions };
  /** Serverdagi oxirgi holat. null: test hali ochilmagan */
  const saved = useRef<Snapshot | null>(null);
  /** Shu yerda qo'shilgan savollarga serverda berilgan ID lar */
  const ids = useRef(new Map<string, string>());
  const running = useRef<Promise<boolean> | null>(null);
  const changed = () => Boolean(saved.current) && (saved.current!.meta !== latest.current.meta || saved.current!.questions !== latest.current.questions);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { entitlements: { entitlements: can } } = await api('GET', '/api/subscriptions/status');
      if (can.editor) {
        const { quiz } = await api('GET', `/api/quizzes/${quizId}`);
        if (quiz.user_id !== user?.uid) throw new ApiError('', 403);
        saved.current = null; // yuklangan holat o'zgarish emas
        list.load(quiz.questions || []);
        setMeta({ title: quiz.title, category: quiz.category || quiz.subject || 'Umumiy', time: quiz.time_limit_minutes || 0, visibility: quiz.visibility || 'private', place: placeDraft(quiz.place) });
        setOpenCount(quiz.review_count || 0);
      }
      setAccess({ editor: can.editor, formats: can.export_formats });
    } catch (e) { setError(e as ApiError); }
  }, [api, quizId, user?.uid, list.load]);
  // Faqat test yoki odam almashganda: sessiya yangilansa, yozilayotgan matn ustidan qayta yuklanmaydi
  useEffect(() => { setAccess(null); load(); }, [quizId, user?.uid]);

  /** Bir vaqtda bitta so'rov. Kutish paytidagi yangi o'zgarish keyingi safar ketadi. */
  const persist = useCallback(() => {
    running.current ??= (async () => {
      const now = latest.current, old = saved.current;
      if (!old || !changed()) return true;
      if (!now.meta.title.trim() || !now.questions.length || now.questions.some(problemOf)) return false;
      setStatus('saving');
      try {
        const { title, category, visibility, time, place } = now.meta;
        if (category !== old.meta.category || visibility !== old.meta.visibility || place !== old.meta.place) await api('PATCH', `/api/quizzes/${quizId}/settings`, { category, visibility, ...placeBody(place) });
        const edited = now.questions !== old.questions;
        const { quiz } = await api('PUT', `/api/quizzes/${quizId}`, {
          title: title.trim(), timeLimitMinutes: time,
          ...(edited && { questions: now.questions.map((q) => ({ ...cleaned(q), id: ids.current.get(q.key) ?? q.id })) }),
        });
        if (edited) now.questions.forEach((q, i) => ids.current.set(q.key, quiz.questions[i].id));
        saved.current = now;
        setFailure(null);
        setSavedAt(new Date().toLocaleTimeString('uz', { hour: '2-digit', minute: '2-digit', hour12: false }));
        setStatus(changed() ? 'dirty' : 'saved');
        return true;
      } catch (e) {
        setFailure(e as ApiError);
        setStatus('error');
        return false;
      }
    })().finally(() => { running.current = null; });
    return running.current;
  }, [api, quizId]);
  const save = useCallback(async () => { await running.current; return persist(); }, [persist]);

  useEffect(() => {
    if (!access?.editor) return;
    saved.current ??= latest.current;
    if (!changed()) return;
    setStatus((s) => (s === 'saving' ? s : 'dirty'));
    const id = window.setTimeout(save, 1500);
    return () => window.clearTimeout(id);
  }, [meta, questions, access]);

  useEffect(() => {
    if (status !== 'error' || !failure?.offline) return;
    const id = window.setInterval(save, 5000);
    window.addEventListener('online', save);
    return () => { window.clearInterval(id); window.removeEventListener('online', save); };
  }, [status, failure, save]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (changed()) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    // Boshqa sahifaga o'tilsa, kutib turgan o'zgarish darhol ketadi
    return () => { window.removeEventListener('beforeunload', warn); if (changed()) save(); };
  }, [save]);

  if (error) {
    const own = error.status !== 403 && error.status !== 404;
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <EmptyState title={own ? error.message : error.status === 403 ? 'Bu testni faqat egasi tahrirlaydi.' : 'Bunday test topilmadi.'} action={own ? <Button onClick={load}>Qayta urinish</Button> : <Button to="/library?tab=mine">Testlarimni ochish</Button>} />
      </div>
    );
  }
  if (!access) return <PageLoading />;
  if (!access.editor) {
    return (
      <Paywall feature="editor" title="Test muharriri" back={{ to: '/library?tab=mine', label: 'Testlarimga qaytish' }}>
        Savol matnini tuzatasiz, yangi savol qo'shasiz va testni Word, Excel yoki HEMIS faylida yuklab olasiz.
      </Paywall>
    );
  }

  const missing = !meta.title.trim() ? 'Test nomini yozing.' : !questions.length ? 'Kamida bitta savol kerak.' : '';
  const submit = () => {
    setStrict(true);
    if (list.problem) goToQuestion(list.problem.key); else save();
  };
  const download = async (format: string) => {
    setExporting(format);
    // Faylga oxirgi o'zgarish ham tushsin
    if (changed() && !(await save())) toast.error("Avval to'ldirilmagan joylarni to'ldiring: o'zgarishlar hali saqlanmagan.");
    else {
      const r = await downloadExport(authFetch, quizId, format as ExportFormat, meta.title || 'test');
      if (!r.ok) toast.error(r.message || "Fayl tayyor bo'lmadi. Qayta urinib ko'ring.");
    }
    setExporting('');
  };
  const state = missing ? <span className="font-bold text-red">{missing}</span>
    : status === 'error' ? <span role="alert" className="font-semibold text-red">{failure?.offline ? 'Internet uzildi. Sahifani yopmang, ulanishi bilan saqlaymiz.' : `Saqlanmadi. ${failure?.data?.details?.[0]?.message || failure?.message}`}</span>
    : { idle: "O'zgarishlar o'zi saqlanadi.", dirty: "O'zgardi, hozir saqlanadi.", saving: 'Saqlanmoqda…', saved: `Saqlandi, ${savedAt}` }[status as Exclude<Status, 'error'>];

  return (
    <div className="bg-desk">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-5 md:pt-8">
        <BackLink to="/library?tab=mine">Testlarim</BackLink>
        <h1 className="mt-1 text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em]">Testni tahrirlash</h1>
        {openCount > 0 && (
          <p className="mt-5 flex flex-wrap items-center gap-x-4 rounded-card bg-marker-soft px-5 py-2.5">
            <span>{openCount} ta savol tekshirilmagan, ular bu ro'yxatda ko'rinmaydi.</span>
            <Link to={`/review/${quizId}`} className="flex min-h-11 items-center font-bold text-link underline">Tekshirish</Link>
          </p>
        )}
        <div className="mt-7 grid items-start gap-x-10 gap-y-8 max-lg:grid-cols-[minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside aria-label="Test haqida" className="rounded-card border border-line bg-paper p-5 lg:sticky lg:top-24">
            <QuizFields value={meta} onChange={(next) => setMeta((m) => ({ ...m, ...next }))} />
            {access.formats.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <h2 className="font-semibold">Yuklab olish</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {access.formats.map((f) => <Button key={f} variant="outline" size="sm" loading={exporting === f} disabled={Boolean(exporting)} onClick={() => download(f)}>{exporting !== f && <Download className="size-4.5" aria-hidden="true" />}{FORMATS[f] || f}</Button>)}
                </div>
              </div>
            )}
          </aside>
          <QuestionList questions={questions} strict={strict} onEdit={list.edit} onRemove={list.remove} onAdd={list.add} />
        </div>
      </div>
      <SaveBar problem={status === 'dirty' ? list.problem : null} undo={list.removed && { at: list.removed.at, onUndo: list.undo }} action={<Button loading={status === 'saving'} disabled={Boolean(missing)} onClick={submit}>Saqlash</Button>}>{state}</SaveBar>
    </div>
  );
}
