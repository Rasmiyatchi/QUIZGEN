/**
 * Urinishdagi savol va variantlar tartibi (attempts.question_order).
 *
 * Yangi format:  [{ "id": "<question_id>", "perm": [2, 0, 3, 1] }] — perm[k]: talaba ko'rgan k-variantning asl indeksi.
 * Eski format:   [4, 0, 2] — savollarning testdagi indekslari, variantlar asl tartibda (migratsiyasiz o'qiladi).
 *
 * Klient, baholash, natija va bot bir xil tartibni ko'rishi uchun hammasi shu yerdagi resolveOrder() dan foydalanadi:
 * javob indeksi ham, to'g'ri javob ham doim TALABA KO'RGAN tartibda.
 */
import crypto from 'node:crypto';
import type { QuestionRecord } from './db.ts';
import type { Img, WithImages } from '../../shared/media.ts';

export interface OrderItem {
  id: string;
  perm: number[];
}
export type QuestionOrder = OrderItem[] | number[];

export interface AskedQuestion {
  /** Savolning testdagi indeksi; savol keyin o'chirilgan bo'lsa -1 */
  index: number;
  question: QuestionRecord | null;
  options: string[];
  correct: number;
  images?: Img[];
  /** Talaba ko'rgan tartibda, `options` bilan bir xil */
  optionImages?: Img[][];
}

const identity = (n: number) => Array.from({ length: n }, (_, i) => i);

export function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Yangi urinish tartibi. shuffle: savollar va har bir savol variantlari aralashadi. */
export function buildOrder(questions: QuestionRecord[], shuffle = false): OrderItem[] {
  const items = questions.map((q) => {
    const perm = identity(q.options.length);
    return { id: String(q.id), perm: shuffle ? shuffled(perm) : perm };
  });
  return shuffle ? shuffled(items) : items;
}

function isPermutation(perm: unknown, n: number): perm is number[] {
  return Array.isArray(perm) && perm.length === n && new Set(perm).size === n && perm.every((v) => Number.isInteger(v) && v >= 0 && v < n);
}

/** perm[k]: ko'rsatilgan k-variant testda nechanchi. Savol tartibda yo'q yoki eski bo'lsa, asl tartib */
export function optionPerm(order: QuestionOrder | undefined | null, questionId: string, optionCount: number): number[] {
  const item = (order as (OrderItem | number)[] | undefined)?.find((o): o is OrderItem => typeof o !== 'number' && o.id === questionId);
  return isPermutation(item?.perm, optionCount) ? item!.perm : identity(optionCount);
}

/** Urinishdagi har bir savol: testdagi indeksi (-1: o'chirilgan) va variantlari ko'rsatilgan tartib */
function* asked(questions: QuestionRecord[], order: QuestionOrder | undefined | null, byId = indexById(questions)): Generator<{ index: number; perm: number[] }> {
  const items: (OrderItem | number)[] = order?.length ? order : identity(questions.length);
  for (const item of items) {
    const index = typeof item === 'number' ? item : byId.get(item.id) ?? -1;
    const n = questions[index]?.options.length;
    // Urinish boshlangandan keyin variantlar soni tahrirlangan bo'lsa, eski perm mos kelmaydi — asl tartib
    yield n === undefined ? { index: -1, perm: [] } : { index, perm: typeof item !== 'number' && isPermutation(item.perm, n) ? item.perm : identity(n) };
  }
}
const indexById = (questions: QuestionRecord[]) => new Map(questions.map((q, i) => [String(q.id), i]));

export function resolveOrder(questions: QuestionRecord[], order: QuestionOrder | undefined | null): AskedQuestion[] {
  return [...asked(questions, order)].map(({ index, perm }) => {
    const question = questions[index];
    if (!question) return { index: -1, question: null, options: [], correct: -1 };
    return {
      index, question, options: perm.map((k) => question.options[k]), correct: perm.indexOf(question.correctAnswer),
      images: question.images, optionImages: question.optionImages && perm.map((k) => question.optionImages![k] ?? []),
    };
  });
}

/** Savol nechta odamga tushgan, nechtasi javobsiz qoldirgan va testdagi har bir variantni nechtasi tanlagan */
export interface Tally { asked: number; blank: number; chosen: number[] }

/** Ko'p urinishning javoblarini savollar bo'yicha yig'adi: add() har urinish uchun, tallies testdagi savollar tartibida */
export function answerTally(questions: QuestionRecord[]) {
  const byId = indexById(questions);
  const tallies: Tally[] = questions.map((q) => ({ asked: 0, blank: 0, chosen: q.options.map(() => 0) }));
  const add = (order: QuestionOrder | null, given: (number | null)[]) => {
    let i = 0;
    for (const { index, perm } of asked(questions, order, byId)) {
      const shown = given[i++];
      const t = tallies[index];
      if (!t) continue;
      t.asked++;
      const option = typeof shown === 'number' ? perm[shown] : undefined;
      if (option === undefined) t.blank++; else t.chosen[option]++;
    }
  };
  return { tallies, add };
}

/** Javobga qo'shiladigan rasmlar. Rasmi yo'q savolda bu maydonlar bo'lmaydi */
export const shownImages = ({ images, optionImages }: WithImages): WithImages => ({ ...(images && { images }), ...(optionImages && { optionImages }) });

/** Klientga yuboriladigan savol: to'g'ri javob va izohsiz. */
export function publicQuestion(a: AskedQuestion, i: number) {
  return {
    id: a.question?.id,
    quiz_id: a.question?.quiz_id,
    question: a.question?.question ?? 'Bu savol testdan olib tashlangan.',
    options: a.options,
    order_num: i,
    ...shownImages(a),
  };
}
