/** Tahrirdagi savollar: "Yangi test" va muharrir uchun umumiy holat va tekshiruvlar. */
import { useCallback, useRef, useState } from 'react';
import { isMediaReason, type DraftQuestion } from '../../../shared/draft';

export interface EditableQuestion extends DraftQuestion {
  /** Ro'yxatdagi doimiy belgi: savol o'chirilsa ham boshqalarining maydonlari almashib ketmaydi */
  key: string;
  /** Bazadagi savol. Yangisida yo'q */
  id?: string;
}
export type Change = (q: EditableQuestion) => EditableQuestion;

let serial = 0;
export const editable = (q: DraftQuestion & { id?: string }): EditableQuestion => ({ ...q, key: q.id || `yangi${++serial}` });
export const MAX_OPTIONS = 6;

/** Tekshirilmagan savol (javobi noaniq, rasmi yoki formulasi o'tmagan): shundayligicha ham saqlanadi, keyin tuzatiladi */
export const isOpen = (q: DraftQuestion) => Boolean(q.needsReview) && (q.correctAnswer < 0 || isMediaReason(q.reviewReason));

export function problemOf(q: DraftQuestion): string | null {
  if (!q.question.trim()) return 'savol matnini yozing';
  if (q.options.filter((o) => o.trim()).length < 2) return 'kamida ikkita variant yozing';
  return isOpen(q) || q.options[q.correctAnswer]?.trim() ? null : "to'g'ri javobning harfini bosing";
}

/** Serverga yuboriladigan shakl: bo'sh variantlar tushib qoladi, to'g'ri javob o'rni shunga qarab suriladi */
export function cleaned(q: EditableQuestion): DraftQuestion {
  const kept = q.options.map((text, i) => ({ text: text.trim(), i })).filter((o) => o.text);
  const base = { question: q.question.trim(), options: kept.map((o) => o.text), correctAnswer: kept.findIndex((o) => o.i === q.correctAnswer), explanation: q.explanation };
  return isOpen(q) ? { ...base, needsReview: true, reviewReason: q.reviewReason, sourceText: q.sourceText?.slice(0, 4000) } : base;
}

export function goToQuestion(key: string) {
  const card = document.getElementById(`savol-${key}`);
  card?.scrollIntoView({ block: 'center' });
  card?.querySelector('textarea')?.focus({ preventScroll: true });
}

export function useQuestions() {
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [removed, setRemoved] = useState<{ question: EditableQuestion; at: number } | null>(null);
  const list = useRef(questions);
  list.current = questions;

  const edit = useCallback((key: string, change: Change) => setQuestions((qs) => qs.map((q) => (q.key === key ? change(q) : q))), []);
  const remove = useCallback((key: string) => {
    const at = list.current.findIndex((q) => q.key === key);
    if (at < 0) return;
    setRemoved({ question: list.current[at], at });
    setQuestions((qs) => qs.filter((q) => q.key !== key));
  }, []);
  const undo = () => {
    if (!removed) return;
    setQuestions((qs) => [...qs.slice(0, removed.at), removed.question, ...qs.slice(removed.at)]);
    setRemoved(null);
    window.requestAnimationFrame(() => goToQuestion(removed.question.key));
  };
  const add = () => {
    const q = editable({ question: '', options: ['', '', '', ''], correctAnswer: -1 });
    setQuestions((qs) => [...qs, q]);
    window.requestAnimationFrame(() => goToQuestion(q.key));
  };
  const load = useCallback((qs: (DraftQuestion & { id?: string })[]) => { setRemoved(null); setQuestions(qs.map(editable)); }, []);

  const at = questions.findIndex((q) => problemOf(q));
  const problem = at < 0 ? null : { key: questions[at].key, text: `${at + 1}-savol: ${problemOf(questions[at])}` };
  return { questions, removed, problem, load, edit, remove, undo, add };
}
