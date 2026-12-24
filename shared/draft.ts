/**
 * Test qoralamasi: fayldan o'qilgan savollar (server, bot va klient uchun umumiy).
 * Javobi noaniq savollar alohida ro'yxatda (`review`) keladi; `position` fayldagi o'rnini saqlaydi.
 */
export interface DraftQuestion {
  question: string;
  options: string[];
  /** -1: javob hali belgilanmagan (needsReview) */
  correctAnswer: number;
  explanation?: string;
  needsReview?: boolean;
  reviewReason?: 'none' | 'multiple';
  sourceText?: string;
}

export type ReviewDraft = DraftQuestion & { position: number };

/** Noaniq savollarni fayldagi o'rniga qo'yib, bitta ro'yxat qaytaradi. */
export function mergeDraft(questions: DraftQuestion[], review: ReviewDraft[] = []): DraftQuestion[] {
  const out = [...questions];
  for (const { position, ...q } of [...review].sort((a, b) => a.position - b.position)) out.splice(position, 0, q);
  return out;
}

export const REVIEW_REASON_TEXT: Record<'none' | 'multiple', string> = {
  none: "To'g'ri javob belgilanmagan",
  multiple: "Bir nechta javob belgilangan",
};
