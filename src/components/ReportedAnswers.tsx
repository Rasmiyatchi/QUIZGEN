import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Flag } from 'lucide-react';
import { textBeside, type WithImages } from '../../shared/media';
import { useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { Button } from './ui/Button';
import { Choice, Pictures } from './ui/Picture';
import { Ticket } from './ui/Ticket';

/** Yechganlar "Javob xato" degan savol (GET /api/quizzes/:id/review, `reported`) */
export interface Reported extends WithImages {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  /** Fayldagi o'rni, 1 dan */
  position: number;
  /** suggested[k]: k-variantni to'g'ri deganlar soni */
  suggested: number[];
  /** To'g'risi variantlarda yo'q deganlar */
  none: number;
  people: number;
}

/** Test egasiga: qaysi savolda nechta odam boshqa variantni to'g'ri degan. Javobni egasi o'zi tuzatadi yoki qoldiradi. */
export default function ReportedAnswers({ quizId, list, onDecided }: { quizId: string; list: Reported[]; onDecided: (id: string, answer: number) => void }) {
  const api = useApi();
  const toast = useToast();
  const wanted = useSearchParams()[0].get('q');
  const [at, setAt] = useState(() => Math.max(0, list.findIndex((q) => q.id === wanted)));
  /** Shu sahifada qaror qilinganlari: savol → javob */
  const [decided, setDecided] = useState<Record<string, number>>({});
  /** Javobi kutilayotgan so'rovlar: "Tuzatildi" faqat saqlangandan keyin yoziladi */
  const [saving, setSaving] = useState(0);
  const q = list[at];
  const now = decided[q.id] ?? q.correctAnswer;
  const done = q.id in decided;
  const next = list.map((_, i) => (at + 1 + i) % list.length).find((i) => i !== at && !(list[i].id in decided));

  const decide = async (answer: number) => {
    const before = { ...decided };
    setDecided((d) => ({ ...d, [q.id]: answer }));
    setSaving((n) => n + 1);
    try {
      await api('PATCH', `/api/quizzes/${quizId}/questions/${q.id}/answer`, { correctAnswer: answer });
      onDecided(q.id, answer);
    } catch (e: any) {
      setDecided(before);
      toast.error(e.offline ? 'Internet uzildi, javob saqlanmadi. Yana bir marta bosing.' : e.message);
    } finally {
      setSaving((n) => n - 1);
    }
  };
  return (
    <section aria-label="Javobi xato deyilgan savollar" className="mt-9 flex max-w-[760px] flex-col gap-4">
      {list.length > 1 && (
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-0.5">
          {list.map((x, i) => (
            <button key={x.id} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={cn('min-h-11.5 rounded-xl border-[1.5px] px-4.5 font-bold', i === at ? 'border-block bg-block text-on-block' : x.id in decided ? 'border-green-line/60 bg-green-soft text-green' : 'border-line bg-paper')}>
              {x.position}-savol{x.id in decided && <><Check className="ml-1.5 inline size-4" strokeWidth={3} aria-hidden="true" /><span className="sr-only">, ko'rilgan</span></>}
            </button>
          ))}
        </div>
      )}
      <Ticket tone="soft" title={<span className="flex items-center gap-3 text-base font-bold"><Flag className="size-5 shrink-0" strokeWidth={2.3} aria-hidden="true" />{q.position}-savol: {q.people} kishi javobni xato dedi</span>}>
        <h2 className="text-[clamp(21px,2vw,26px)] leading-[1.3] font-bold tracking-[-0.01em] text-balance break-words whitespace-pre-wrap">{textBeside(q.question, q.images)}</h2>
        <Pictures key={q.id} images={q.images} alt="Savol rasmi" className="mt-4" />
        <div className="mt-5.5 flex flex-col gap-2.5">
          {q.options.map((o, k) => (
            <Choice key={`${q.id}-${k}`} text={o} images={q.optionImages?.[k]} letter={String.fromCharCode(65 + k)} state={k === now ? 'correct' : 'idle'} pressed={k === now} onSelect={() => { if (k !== now) decide(k); }} aside={q.suggested[k] > 0 && `${q.suggested[k]} kishi`} className="min-h-14.5 rounded-[14px]" />
          ))}
        </div>
        {q.none > 0 && <p className="mt-3 text-ink-2">{q.none} kishi: to'g'ri javob variantlarda yo'q. Variantni muharrirda o'zgartirasiz.</p>}
        <div className="mt-5.5 flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
          <span aria-live="polite" className="text-ink-2">{!done ? "To'g'ri variantni bosing yoki hozirgisini qoldiring." : saving > 0 ? 'Saqlanmoqda…' : now === q.correctAnswer ? 'Javob joyida qoldi.' : "Tuzatildi. Avvalgi natijalar o'zgarmadi."}</span>
          {!done ? <Button variant="outline" size="sm" className="min-h-12 rounded-xl px-5" onClick={() => decide(q.correctAnswer)}>Hozirgi javob to'g'ri</Button>
            : next !== undefined && <Button variant="outline" size="sm" className="min-h-12 rounded-xl border-pen px-5 text-link" onClick={() => setAt(next)}>Keyingi savol</Button>}
        </div>
      </Ticket>
    </section>
  );
}
