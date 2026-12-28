/** Tahrirdagi savollar: "Yangi test" va muharrir uchun umumiy holat va tekshiruvlar. */
import { useCallback, useRef, useState } from 'react';
import { isMediaReason, type DraftQuestion } from '../../../shared/draft';
import { markedText, textBeside, type Img } from '../../../shared/media';

export interface EditableQuestion extends DraftQuestion {
  /** Ro'yxatdagi doimiy belgi: savol o'chirilsa ham boshqalarining maydonlari almashib ketmaydi */
  key: string;
  /** Bazadagi savol. Yangisida yo'q */
  id?: string;
}
export type Change = (q: EditableQuestion) => EditableQuestion;

let serial = 0;
/** Rasmi ko'rinib turgan joyda matndagi [rasm] belgisi yashiriladi, saqlashda qaytadi (cleaned) */
export const editable = (q: DraftQuestion & { id?: string }): EditableQuestion => ({
  ...q, key: q.id || `yangi${++serial}`, question: textBeside(q.question, q.images), options: q.options.map((o, i) => textBeside(o, q.optionImages?.[i])),
});
export const MAX_OPTIONS = 6;

/** Tekshirilmagan savol (javobi noaniq, rasmi yoki formulasi o'tmagan): shundayligicha ham saqlanadi, keyin tuzatiladi */
export const isOpen = (q: DraftQuestion) => Boolean(q.needsReview) && (q.correctAnswer < 0 || isMediaReason(q.reviewReason));

const optionText = (q: DraftQuestion, i: number) => markedText((q.options[i] ?? '').trim(), q.optionImages?.[i]);

export function problemOf(q: DraftQuestion): string | null {
  if (!markedText(q.question.trim(), q.images)) return 'savol matnini yozing';
  if (q.options.filter((_, i) => optionText(q, i)).length < 2) return 'kamida ikkita variant yozing';
  return isOpen(q) || optionText(q, q.correctAnswer) ? null : "to'g'ri javobning harfini bosing";
}

/** Savolning (slot = null) yoki variantning rasmlarini almashtiradi. */
export function changeImages(q: EditableQuestion, slot: number | null, change: (list: Img[]) => Img[]): EditableQuestion {
  const list = change((slot === null ? q.images : q.optionImages?.[slot]) || []);
  const next = slot === null
    ? { ...q, images: list, question: textBeside(q.question, list) }
    : { ...q, options: q.options.map((o, i) => (i === slot ? textBeside(o, list) : o)), optionImages: q.options.map((_, i) => (i === slot ? list : q.optionImages?.[i] || [])) };
  // Fayldan olinmagan rasm o'rniga o'zi rasm qo'ydi: faqat javobi noma'lum bo'lsa tekshirish qoladi
  if (!q.needsReview || q.reviewReason !== 'image' || !list.length) return next;
  return q.correctAnswer < 0 ? { ...next, reviewReason: 'none' } : { ...next, needsReview: false };
}

/** Serverga yuboriladigan shakl: bo'sh variantlar tushib qoladi, to'g'ri javob o'rni shunga qarab suriladi */
export function cleaned(q: EditableQuestion): DraftQuestion {
  const kept = q.options.map((_, i) => ({ text: optionText(q, i), i })).filter((o) => o.text);
  const base = {
    question: markedText(q.question.trim(), q.images), options: kept.map((o) => o.text), correctAnswer: kept.findIndex((o) => o.i === q.correctAnswer), explanation: q.explanation,
    // Bo'sh ro'yxat ham yuboriladi: berilmasa, server eski rasmni joyida qoldiradi
    images: q.images || [], optionImages: kept.map((o) => q.optionImages?.[o.i] || []),
  };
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
