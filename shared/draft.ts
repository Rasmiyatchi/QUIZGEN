/**
 * Test qoralamasi: fayldan o'qilgan savollar (server, bot va klient uchun umumiy).
 * Javobi noaniq savollar alohida ro'yxatda (`review`) keladi; `position` fayldagi o'rnini saqlaydi.
 */
import { hasImages, type WithImages } from './media.ts';

/** none: javob belgisi yo'q, multiple: bir nechta belgi, image va formula: rasm yoki formula matnga o'tmagan */
export type ReviewReason = 'none' | 'multiple' | 'image' | 'formula';

export interface DraftQuestion extends WithImages {
  question: string;
  options: string[];
  /** -1: javob hali belgilanmagan (needsReview) */
  correctAnswer: number;
  explanation?: string;
  needsReview?: boolean;
  reviewReason?: ReviewReason;
  sourceText?: string;
}

export type ReviewDraft = DraftQuestion & { position: number };

/** Noaniq savollarni fayldagi o'rniga qo'yib, bitta ro'yxat qaytaradi. */
export function mergeDraft(questions: DraftQuestion[], review: ReviewDraft[] = []): DraftQuestion[] {
  const out = [...questions];
  for (const { position, ...q } of [...review].sort((a, b) => a.position - b.position)) out.splice(position, 0, q);
  return out;
}

export const REVIEW_REASON_TEXT: Record<ReviewReason, string> = {
  none: "To'g'ri javob belgilanmagan",
  multiple: "Bir nechta javob belgilangan",
  image: "Savolda rasm bor, u testga o'tmaydi",
  formula: "Savoldagi formula to'liq o'qilmadi",
};
/** Rasm yoki formula sabab to'xtagan savolda to'g'ri javob ma'lum bo'lishi mumkin: egasi uni shundayligicha qabul qiladi */
export const isMediaReason = (reason?: string | null): reason is 'image' | 'formula' => reason === 'image' || reason === 'formula';
export const ACCEPT_TEXT = { image: 'Rasmsiz ham tushunarli', formula: 'Formulasiz ham tushunarli' };

/** Rasm fayldan olingan, lekin Word'dagidan boshqacha ko'rinishi yoki joyi boshqa bo'lishi mumkin: egasi solishtiradi */
const placed = (q: Pick<DraftQuestion, 'reviewReason'> & WithImages) => q.reviewReason === 'image' && hasImages(q);
export const reasonOf = (q: Pick<DraftQuestion, 'reviewReason'> & WithImages) => (placed(q) ? "Rasmni Word'dagisi bilan solishtiring" : REVIEW_REASON_TEXT[q.reviewReason || 'none']);
export const acceptText = (q: Pick<DraftQuestion, 'reviewReason'> & WithImages) => (placed(q) ? "Rasm to'g'ri turibdi" : ACCEPT_TEXT[q.reviewReason === 'formula' ? 'formula' : 'image']);

export interface ReviewCounts { answer: number; image: number; formula: number }
export function countReasons(questions: { needsReview?: boolean; reviewReason?: string | null }[]): ReviewCounts {
  const c: ReviewCounts = { answer: 0, image: 0, formula: 0 };
  for (const q of questions) if (q.needsReview) c[isMediaReason(q.reviewReason) ? q.reviewReason : 'answer']++;
  return c;
}
/** Yuklash natijasidagi qatorlar: "8 ta savolda rasm bor, ularni tekshiring." */
export const mediaLines = ({ image, formula }: Pick<ReviewCounts, 'image' | 'formula'>): string[] => [
  ...(image ? [`${image} ta savolda rasm bor, ularni tekshiring.`] : []),
  ...(formula ? [`${formula} ta savolda formula to'liq o'qilmadi, ularni tekshiring.`] : []),
];
export const mediaNotes = (questions: { needsReview?: boolean; reviewReason?: string | null }[]) => mediaLines(countReasons(questions));
export const PDF_IMAGES_NOTE = "Bu PDF'da rasm bor. Rasm testga o'tmaydi, savollarni ko'zdan kechiring.";
