/**
 * M0 — Egalik va ko'rish huquqlari (IDOR himoyasi) uchun yagona manba.
 * Barcha test bilan ishlovchi marshrutlar shu funksiyalardan foydalanishi shart.
 */
import type { QuizRecord } from './db.ts';
import { placeOf } from './places.ts';
import { shownImages } from './question-order.ts';

export interface Actor {
  uid: string;
  role?: string;
}

export function isAdminActor(user?: Actor | null): boolean {
  return Boolean(user && (user.role === 'admin' || user.role === 'superadmin'));
}

export function isQuizOwner(quiz: Pick<QuizRecord, 'user_id'>, user?: Actor | null): boolean {
  return Boolean(user && quiz.user_id === user.uid);
}

/** Testni ko'rish: egasi, admin, yoki nashr etilgan ommaviy/havola orqali ochiq test. */
export function canViewQuiz(quiz: QuizRecord, user?: Actor | null): boolean {
  if (isQuizOwner(quiz, user) || isAdminActor(user)) return true;
  if (quiz.status && quiz.status !== 'published') return false;
  const visibility = quiz.visibility || (quiz.is_public === 0 ? 'private' : 'public');
  return visibility === 'public' || visibility === 'unlisted';
}

/** Tahrirlash / o'chirish: faqat egasi (admin moderatsiyasi alohida /api/admin/* orqali). */
export function canEditQuiz(quiz: Pick<QuizRecord, 'user_id'>, user?: Actor | null): boolean {
  return isQuizOwner(quiz, user);
}

/** To'g'ri javoblarni ko'rish (yechish paytida emas): faqat egasi. */
export function canSeeAnswers(quiz: Pick<QuizRecord, 'user_id'>, user?: Actor | null): boolean {
  return isQuizOwner(quiz, user);
}

/** Klientga yuboriladigan savollar: to'g'ri javob faqat ruxsat berilsa qo'shiladi. Begonaga muallifning ID si (Telegram ID) chiqmaydi. */
export function sanitizeQuizForClient(quiz: QuizRecord, includeAnswers: boolean): QuizRecord {
  const { review_count, user_id, bundle_id, expires_at, university, subject_slug, file_mark: _mark, ...rest } = quiz;
  const place = placeOf({ university, subject_slug });
  return {
    ...rest,
    ...(place && { place }),
    ...(includeAnswers ? { user_id, bundle_id, expires_at } : {}),
    ...(includeAnswers && review_count ? { review_count } : {}),
    questions: quiz.questions?.map((q) => ({
      id: q.id,
      quiz_id: q.quiz_id,
      question: q.question,
      options: q.options,
      order_num: q.order_num,
      ...shownImages(q),
      ...(includeAnswers ? { correctAnswer: q.correctAnswer, explanation: q.explanation } : {}),
    })) as any,
  } as QuizRecord;
}
