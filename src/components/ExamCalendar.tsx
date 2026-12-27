import { useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useApi } from '../lib/api';
import { levelText, type Dashboard, type Exam, type Row } from '../lib/dashboard';
import { cn } from '../lib/utils';
import { addDays, examDayText, monday } from '../../shared/tashkent';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { field } from './ui/field';

const WEEK = ['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'];
/** Taqvimda shuncha kun: shu haftaning dushanbasidan to'rt hafta */
const DAYS = 28;
/** Ro'yxatda darhol ko'rinadigani */
const SHOWN = 4;
/** Eng uzoq sana (server: planner.ts MAX_DAYS_AHEAD) */
const MAX_AHEAD = 400;

interface ExamsProps {
  exams: Exam[];
  /** Toshkent bo'yicha bugun, serverdan */
  today: string;
  /** Imtihonga bog'lash mumkin bo'lgan testlar */
  quizzes: Row[];
  onChange: (exams: Exam[]) => void;
}

/** Taqvimda muhrlangan kun: burchakdagi belgi. `today` — sariq katakda ham ko'rinsin */
export function DaySeal({ today }: { today?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="absolute -top-1.5 -right-1 size-4.5">
      <path d="M1 1h14v14h-14z" className={cn('stroke-paper', today ? 'fill-pen' : 'fill-marker')} strokeWidth={1.5} />
      <path d="M4.5 8.3l2.4 2.4 4.6-5" fill="none" className={today ? 'stroke-on-pen' : 'stroke-on-marker'} strokeWidth={2} />
    </svg>
  );
}

/** Kabinetdagi "Sessiya taqvimi" (docs/design, 10) */
export function CalendarCard({ solved, sealed, streak, level, ...exams }: ExamsProps & { solved: string[]; sealed: string[]; streak: number; level?: Dashboard['level'] }) {
  const first = monday(exams.today);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(first, i));
  const marked = new Set(exams.exams.map((e) => e.date));
  return (
    <section aria-labelledby="taqvim" className="rounded-card border border-line bg-paper p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="taqvim" className="text-[21px] font-extrabold tracking-[-0.01em]">Sessiya taqvimi</h2>
        {streak > 1 && <span className="font-semibold text-ink-2">{streak} kun ketma-ket</span>}
      </div>
      {/* Kunlar rasm sifatida: imtihon sanalari pastdagi ro'yxatda matn bilan bor */}
      <div role="img" aria-label={`To'rt haftalik taqvim. Shu haftada ${solved.length} kun test yechgansiz.${sealed.length ? ` Muhrlangan kunlar: ${sealed.length}.` : ''}`}>
        <div className="grid grid-cols-7 gap-1.25 pb-2 text-center text-sm font-semibold text-ink-3">{WEEK.map((d) => <span key={d}>{d}</span>)}</div>
        <div className="grid grid-cols-7 gap-1.25">
          {days.map((day) => {
            const exam = marked.has(day);
            return (
              <span
                key={day}
                className={cn(
                  'relative flex h-10 items-center justify-center rounded-[9px] font-mono text-[15px] font-bold',
                  day === exams.today ? 'bg-marker text-on-marker' : solved.includes(day) ? 'bg-pen text-on-pen' : exam ? 'text-red' : 'bg-line/45 text-ink-3',
                )}
              >
                {Number(day.slice(8))}
                {sealed.includes(day) && <DaySeal today={day === exams.today} />}
                {exam && (
                  <svg viewBox="0 0 48 44" fill="none" preserveAspectRatio="none" className="absolute -inset-1 size-[calc(100%+8px)] text-red">
                    <path d="M10 12C18 1 42 3 44 20 46 38 14 44 6 30 1 18 14 5 30 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                )}
              </span>
            );
          })}
        </div>
      </div>
      {level && <p className="mt-4 text-[15px] text-ink-2">{levelText(level)}</p>}
      <ExamList className="mt-4.5" {...exams} />
    </section>
  );
}

/** Imtihonlar ro'yxati: har satr tahrirlanadi, oxirgisi yangi sana qo'shadi */
export function ExamList({ exams, today, quizzes, onChange, className }: ExamsProps & { className?: string }) {
  const [editing, setEditing] = useState<Exam | 'new' | null>(null);
  const [all, setAll] = useState(false);
  const row = 'flex min-h-12 w-full items-center gap-3 border-t border-line py-2.5 text-left';
  return (
    <>
      <ul className={className}>
        {(all ? exams : exams.slice(0, SHOWN)).map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => setEditing(e)} className={cn(row, 'hover:underline')}>
              <span className="min-w-0 flex-1 leading-snug"><b className="break-words text-ink">{e.title}</b><span className="block text-ink-2">{examDayText(e.date)}</span></span>
              <Pencil className="size-4.5 shrink-0 text-ink-3" aria-hidden="true" /><span className="sr-only">O'zgartirish</span>
            </button>
          </li>
        ))}
        {!all && exams.length > SHOWN && <li><button type="button" onClick={() => setAll(true)} className={cn(row, 'font-bold text-link')}>Yana {exams.length - SHOWN} ta imtihon</button></li>}
        <li><button type="button" onClick={() => setEditing('new')} className={cn(row, 'font-bold text-link')}><Plus className="size-5 shrink-0" aria-hidden="true" />Imtihon sanasini qo'shish</button></li>
      </ul>
      {editing && <ExamDialog exam={editing === 'new' ? null : editing} today={today} quizzes={quizzes} onClose={() => setEditing(null)} onSaved={(list) => { setEditing(null); onChange(list); }} />}
    </>
  );
}

function ExamDialog({ exam, today, quizzes, onClose, onSaved }: { exam: Exam | null; today: string; quizzes: Row[]; onClose: () => void; onSaved: (exams: Exam[]) => void }) {
  const api = useApi();
  const [title, setTitle] = useState(exam?.title ?? '');
  const [date, setDate] = useState(exam?.date ?? '');
  const [quizId, setQuizId] = useState(exam?.quizId ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  useEffect(() => setError(''), [title, date, quizId]);
  const options = quizzes.filter((q) => q.total > 0);

  const send = async (what: 'save' | 'delete') => {
    if (what === 'save' && !title.trim()) return setError('Fan nomini yozing.');
    if (what === 'save' && !date) return setError('Imtihon sanasini tanlang.');
    setBusy(what);
    try {
      const url = exam ? `/api/exams/${exam.id}` : '/api/exams';
      const d = what === 'delete' ? await api('DELETE', url) : await api(exam ? 'PUT' : 'POST', url, { title: title.trim(), date, quizId: quizId || null });
      onSaved(d.exams);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };
  /** Fan nomi bo'sh bo'lsa, test nomi olinadi */
  const pick = (id: string) => {
    setQuizId(id);
    if (!title.trim()) setTitle(options.find((q) => q.id === id)?.title.slice(0, 80) ?? '');
  };

  return (
    <Dialog title={exam ? 'Imtihonni o\'zgartirish' : 'Yangi imtihon'} onClose={busy ? undefined : onClose}>
      <form onSubmit={(e) => { e.preventDefault(); send('save'); }}>
        <label className="mt-3 block font-semibold text-ink">Fan nomi
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoComplete="off" placeholder="Lotin tili" className={cn(field, 'mt-1.5 min-h-12')} />
        </label>
        <label className="mt-4 block font-semibold text-ink">Imtihon sanasi
          <input type="date" value={date} min={today} max={addDays(today, MAX_AHEAD)} onChange={(e) => setDate(e.target.value)} className={cn(field, 'mt-1.5 min-h-12')} />
        </label>
        {(options.length > 0 || exam?.quizId) && (
          <label className="mt-4 block font-semibold text-ink">Shu fanning testi, bo'lsa
            <select value={quizId} onChange={(e) => pick(e.target.value)} className={cn(field, 'mt-1.5 min-h-12')}>
              <option value="">Tanlanmagan</option>
              {exam?.quizId && !options.some((q) => q.id === exam.quizId) && <option value={exam.quizId}>Avval tanlangan test</option>}
              {options.map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}
            </select>
          </label>
        )}
        <p role="alert" className={cn('font-semibold text-red', error && 'mt-4')}>{error}</p>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          {exam && <button type="button" disabled={busy !== null} onClick={() => send('delete')} className="mr-auto min-h-11 font-bold text-red hover:underline disabled:opacity-50">O'chirish</button>}
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={onClose}>Yopish</Button>
          <Button type="submit" size="sm" loading={busy === 'save'} disabled={busy !== null}>Saqlash</Button>
        </div>
      </form>
    </Dialog>
  );
}
