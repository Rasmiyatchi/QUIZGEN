import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Flag, Loader2, MessageSquarePlus, Sparkles, ThumbsUp } from 'lucide-react';
import { optionName, textBeside, hasImages, type WithImages } from '../../shared/media';
import { cleanNote, NOTE_MAX, NOTE_REASONS, noteProblem } from '../../shared/notes';
import { useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { field } from './ui/field';
import { Choice } from './ui/Picture';

/** Server javobi: GET /api/questions/:id/notes, GET /api/questions/notes?attempt= */
export interface Note { id: string; text: string; votes: number; voted: boolean; mine: boolean; byOwner: boolean; reported: boolean; hidden: boolean }
interface Mark { option: number | null; status: 'open' | 'kept' }
interface Explanation { text: string; suggested?: string; unsure?: true }
interface HelpInfo { notes: Note[]; total: number; mark?: Mark }
export interface ResultNotes { questions: Record<string, HelpInfo>; ai: boolean; /** Hozir ketayotgan imtihonda turgan savollar soni */ waiting: number; own: string[]; deleted: string[] }

interface Question extends WithImages { id?: string; quiz_id?: string; question: string; options: string[]; correctAnswer: number; explanation?: string }

const action = 'flex min-h-11 items-center gap-2 text-left font-bold text-link hover:underline';
const quote = 'border-l-4 border-pen/40 pl-3.5';

/** Bitta izoh va "Foydali" tugmasi */
function NoteView({ note, onChange, onEdit, canReport = true }: { note: Note; onChange: (n: Note) => void; onEdit?: () => void; canReport?: boolean }) {
  const api = useApi();
  const toast = useToast();
  const [reporting, setReporting] = useState(false);
  const vote = async () => {
    const next = !note.voted;
    onChange({ ...note, voted: next, votes: note.votes + (next ? 1 : -1) });
    try {
      const d = await api('PUT', `/api/questions/notes/${note.id}/useful`, { useful: next });
      onChange({ ...note, voted: d.voted, votes: d.votes });
    } catch (e: any) {
      onChange(note);
      toast.error(e.message);
    }
  };
  return (
    <div className={cn(quote, 'mt-2')}>
      <p className="text-sm font-semibold text-ink-3">{note.mine ? 'Sizning izohingiz' : note.byOwner ? 'Test egasining izohi' : 'Talaba izohi'}{note.hidden && '. Shikoyat tushgani uchun yashirilgan, administrator tekshiradi'}</p>
      <p className="break-words text-ink">{note.text}</p>
      <div className="flex flex-wrap items-center gap-x-5 print:hidden">
        {note.mine
          ? <>{note.votes > 0 && <span className="text-ink-3">{note.votes} kishiga foydali</span>}{onEdit && <button type="button" onClick={onEdit} className={action}>O'zgartirish</button>}</>
          : (
            <button type="button" aria-pressed={note.voted} onClick={vote} className={action}>
              <ThumbsUp className={cn('size-4.5', note.voted && 'fill-current')} aria-hidden="true" />Foydali{note.votes > 0 && `: ${note.votes}`}
            </button>
          )}
        {!note.mine && canReport && (note.reported ? <span className="text-ink-3">Shikoyat yuborilgan</span> : <button type="button" onClick={() => setReporting(true)} className="min-h-11 text-ink-3 hover:underline">Shikoyat</button>)}
      </div>
      {reporting && <ComplaintDialog note={note} onClose={() => setReporting(false)} onDone={() => { setReporting(false); onChange({ ...note, reported: true }); }} />}
    </div>
  );
}

function ComplaintDialog({ note, onClose, onDone }: { note: Note; onClose: () => void; onDone: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [reason, setReason] = useState<string>(NOTE_REASONS[0][0]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      toast.info((await api('POST', `/api/questions/notes/${note.id}/report`, { reason })).message);
      onDone();
    } catch (e: any) {
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Izoh ustidan shikoyat" onClose={onClose} actions={<><Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button><Button size="sm" loading={busy} onClick={send}>Yuborish</Button></>}>
      <p className="break-words">«{note.text}»</p>
      <label className="mt-4 block font-semibold text-ink">Sabab
        <select value={reason} onChange={(e) => setReason(e.target.value)} className={cn(field, 'mt-1.5 min-h-12 font-normal')}>
          {NOTE_REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </Dialog>
  );
}

function NoteDialog({ q, mine, onClose, onSaved }: { q: Question; mine?: Note; onClose: () => void; onSaved: (notes: Note[]) => void }) {
  const api = useApi();
  const toast = useToast();
  const [text, setText] = useState(mine?.text ?? '');
  const [busy, setBusy] = useState<'save' | 'drop' | null>(null);
  const [error, setError] = useState('');
  const send = async (kind: 'save' | 'drop') => {
    const problem = kind === 'save' && noteProblem(cleanNote(text));
    if (problem) return setError(problem);
    setBusy(kind);
    try {
      const d = await api(kind === 'save' ? 'PUT' : 'DELETE', `/api/questions/${q.id}/note`, kind === 'save' ? { text } : undefined);
      toast.success(kind === 'save' ? 'Izoh saqlandi.' : "Izoh o'chirildi.");
      onSaved(d.notes);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };
  return (
    <Dialog
      title={mine ? "Izohni o'zgartirish" : 'Izoh yozish'}
      onClose={onClose}
      actions={<>
        {mine && <Button variant="quiet" size="sm" className="mr-auto text-red" loading={busy === 'drop'} disabled={busy !== null} onClick={() => send('drop')}>O'chirish</Button>}
        <Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button>
        <Button size="sm" loading={busy === 'save'} disabled={busy !== null} onClick={() => send('save')}>Saqlash</Button>
      </>}
    >
      <p className="line-clamp-3 break-words">{textBeside(q.question, q.images)}</p>
      <label className="mt-4 block font-semibold text-ink">Qoidasi qanday eslab qolinadi?
        <textarea value={text} onChange={(e) => { setText(e.target.value); setError(''); }} maxLength={NOTE_MAX} rows={4} aria-invalid={Boolean(error)} aria-describedby="izoh-qoida" className={cn(field, 'mt-1.5 font-normal')} />
      </label>
      <p id="izoh-qoida" className="flex justify-between gap-4 text-[15px]"><span>Shu testni yechganlar ko'radi.{mine && mine.votes > 0 && " Matn o'zgarsa, «Foydali» belgilari o'chadi."}</span><span className="shrink-0 font-mono">{text.length} / {NOTE_MAX}</span></p>
      {error && <p role="alert" className="mt-2 font-semibold text-red">{error}</p>}
    </Dialog>
  );
}

function WrongDialog({ q, attemptId, mark, own, onClose, onSaved }: { q: Question; attemptId: string; mark?: Mark; own: boolean; onClose: () => void; onSaved: (mark?: Mark) => void }) {
  const api = useApi();
  const toast = useToast();
  const [option, setOption] = useState<number | null | undefined>(mark?.option);
  const [busy, setBusy] = useState<'save' | 'drop' | null>(null);
  const send = async (kind: 'save' | 'drop') => {
    setBusy(kind);
    try {
      const d = await api(kind === 'save' ? 'PUT' : 'DELETE', `/api/questions/${q.id}/wrong-answer`, kind === 'save' ? { attemptId, option } : undefined);
      toast.success(kind === 'drop' ? 'Belgi olib tashlandi.' : own ? 'Belgilandi. Javobni tekshirish sahifasida tuzatasiz.' : 'Test egasiga yetkaziladi.');
      onSaved(d.mark);
    } catch (e: any) {
      toast.error(e.message);
      setBusy(null);
    }
  };
  const small = 'min-h-12 rounded-btn border-[1.5px] py-1.5 text-base';
  return (
    <Dialog
      title="Qaysi variant to'g'ri?"
      onClose={onClose}
      className="w-[min(520px,calc(100vw-24px))]"
      actions={<>
        {mark && <Button variant="quiet" size="sm" className="mr-auto text-red" loading={busy === 'drop'} disabled={busy !== null} onClick={() => send('drop')}>Belgini olish</Button>}
        <Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button>
        <Button size="sm" loading={busy === 'save'} disabled={busy !== null || option === undefined} onClick={() => send('save')}>Belgilash</Button>
      </>}
    >
      <p className="line-clamp-4 break-words">{textBeside(q.question, q.images)}</p>
      <p className="mt-2 break-words">Testda belgilangan: <b className="text-green">{optionName(q, q.correctAnswer)}</b></p>
      <div role="group" aria-label="Sizningcha to'g'ri variant" className="mt-4 flex flex-col gap-2 text-ink">
        {q.options.map((o, k) => k !== q.correctAnswer && <Choice key={k} text={o} images={q.optionImages?.[k]} letter={String.fromCharCode(65 + k)} state={option === k ? 'selected' : 'idle'} onSelect={() => setOption(k)} className={small} />)}
        <Choice text="To'g'ri javob variantlarda yo'q" letter="–" state={option === null ? 'selected' : 'idle'} onSelect={() => setOption(null)} className={small} />
      </div>
      <p className="mt-4 text-[15px]">{own ? "Bu sizning testingiz: javobni tekshirish sahifasida o'zingiz tuzatasiz." : "Test egasi ko'rib chiqadi. Javob o'zi o'zgarmaydi, natijangiz ham."}</p>
    </Dialog>
  );
}

/** AI izohi: bosilgandagina so'raladi */
function useExplain(q: Question) {
  const api = useApi();
  const toast = useToast();
  const [state, setState] = useState<{ busy?: boolean; got?: Explanation; paywall?: string }>({});
  const load = async () => {
    setState({ busy: true });
    try {
      setState({ got: (await api('POST', `/api/questions/${q.id}/explain`)).explanation });
    } catch (e: any) {
      setState(e.paywall ? { paywall: e.message } : {});
      if (!e.paywall) toast.error(e.message);
    }
  };
  return { ...state, load };
}
function AiButton({ ai }: { ai: ReturnType<typeof useExplain> }) {
  if (ai.got || ai.paywall) return null;
  return (
    <button type="button" onClick={ai.load} disabled={ai.busy} aria-busy={ai.busy || undefined} className={action}>
      {ai.busy ? <Loader2 className="size-4.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4.5" aria-hidden="true" />}{ai.busy ? 'AI yozyapti…' : 'AI izoh'}
    </button>
  );
}
function AiText({ q, ai }: { q: Question; ai: ReturnType<typeof useExplain> }) {
  const { got, paywall } = ai;
  return (
    <div aria-live="polite">
      {paywall && <p className="mt-2 text-ink-2">{paywall} <Link to="/pricing" className="inline-flex min-h-11 items-center font-bold text-link underline">Tariflar</Link></p>}
      {got && (
        <div className={cn(quote, 'mt-2')}>
          {got.suggested !== undefined && <p className="font-bold break-words text-ink">Faylda «{optionName(q, q.correctAnswer)}» belgilangan, lekin «{got.suggested}» to'g'ri bo'lishi mumkin. Darslikdan tekshiring.</p>}
          {got.unsure && <p className="font-bold text-ink">AI bu savolda aniq javob topolmadi. Darslikdan tekshiring.</p>}
          <p className="break-words text-ink">{got.text}</p>
          <p className="text-sm text-ink-3">AI yozgan, xato bo'lishi mumkin.</p>
        </div>
      )}
    </div>
  );
}

/** Natija sahifasidagi izohlar va belgilar. Kelguncha ham, kelmasa ham sahifa ishlayveradi. */
export function useResultNotes(attemptId: string | undefined, on: boolean): ResultNotes | null {
  const api = useApi();
  const [data, setData] = useState<ResultNotes | null>(null);
  useEffect(() => {
    if (!on || !attemptId) return;
    let live = true;
    api('GET', `/api/questions/notes?attempt=${attemptId}`).then((d) => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [api, attemptId, on]);
  return data;
}

/** Natijadagi bitta savol ostida: eng foydali izoh, "Izoh yozish", "Javob xato" va AI izohi */
export function QuestionHelp({ q, attemptId, all }: { q: Question; attemptId: string; all: ResultNotes | null }) {
  const api = useApi();
  const toast = useToast();
  const [info, setInfo] = useState<HelpInfo>({ notes: [], total: 0 });
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'note' | 'wrong' | null>(null);
  const ai = useExplain(q);
  const given = all?.questions[q.id!];
  useEffect(() => { if (given) setInfo(given); }, [given]);

  const { notes, total, mark } = info;
  const mine = notes.find((n) => n.mine);
  const own = Boolean(all?.own.includes(q.quiz_id!));
  const change = useCallback((n: Note) => setInfo((s) => ({ ...s, notes: s.notes.map((x) => (x.id === n.id ? n : x)) })), []);
  const showAll = async () => {
    try {
      const d = await api('GET', `/api/questions/${q.id}/notes`);
      setInfo((s) => ({ ...s, notes: d.notes, total: d.notes.length }));
      setOpen(true);
    } catch (e: any) { toast.error(e.message); }
  };
  const shown = open ? notes : notes.slice(0, 1);
  return (
    <div className="text-base">
      {shown.map((n) => <NoteView key={n.id} note={n} onChange={change} onEdit={() => setDialog('note')} />)}
      <AiText q={q} ai={ai} />
      <div className="mt-1 flex flex-wrap items-center gap-x-5 print:hidden">
        {total > shown.length && <button type="button" onClick={showAll} className={action}>Yana {total - shown.length} ta izoh</button>}
        {!mine && <button type="button" onClick={() => setDialog('note')} className={action}><MessageSquarePlus className="size-4.5" aria-hidden="true" />Izoh yozish</button>}
        {all?.ai && !q.explanation && !notes.some((n) => !n.hidden) && !hasImages(q) && <AiButton ai={ai} />}
        {mark?.status === 'kept'
          ? <span className="text-ink-3">Test egasi javobni tekshirgan, o'zgartirmagan.</span>
          : !all?.deleted.includes(q.quiz_id!) && (
            <button type="button" aria-pressed={Boolean(mark)} onClick={() => setDialog('wrong')} className={cn(action, 'text-ink-2')}>
              <Flag className={cn('size-4.5', mark && 'fill-current')} aria-hidden="true" />{mark ? 'Xato deb belgilagansiz' : 'Javob xato'}
            </button>
          )}
        {mark?.status === 'open' && own && <Link to={`/review/${q.quiz_id}?q=${q.id}`} className={action}>Javobni tuzatish</Link>}
      </div>
      {dialog === 'note' && <NoteDialog q={q} mine={mine} onClose={() => setDialog(null)} onSaved={(list) => { setDialog(null); setInfo((s) => ({ ...s, notes: list, total: list.length })); setOpen(true); }} />}
      {dialog === 'wrong' && <WrongDialog q={q} attemptId={attemptId} mark={mark} own={own} onClose={() => setDialog(null)} onSaved={(next) => { setDialog(null); setInfo((s) => ({ ...s, mark: next })); }} />}
    </div>
  );
}

/** O'rganish rejimi va kartochkada: javob ochilgach, eng foydali bitta izoh yoki AI izohi. Hech biri bo'lmasa, joy egallamaydi. */
export function AnswerNote({ q, className }: { q: Question; className?: string }): ReactNode {
  const api = useApi();
  const [best, setBest] = useState<Note | null>(null);
  const [canAsk, setCanAsk] = useState(false);
  const ai = useExplain(q);
  useEffect(() => {
    let live = true;
    api('GET', `/api/questions/${q.id}/notes`).then((d) => { if (!live) return; setBest(d.notes.find((n: Note) => !n.hidden) ?? null); setCanAsk(d.ai); }).catch(() => {});
    return () => { live = false; };
  }, [api, q.id]);
  if (!best && !canAsk) return null;
  return (
    <div className={cn('text-left text-base', className)}>
      {best ? <NoteView note={best} onChange={setBest} canReport={false} /> : <><AiText q={q} ai={ai} /><AiButton ai={ai} /></>}
    </div>
  );
}
