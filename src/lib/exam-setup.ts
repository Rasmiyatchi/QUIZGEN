/**
 * v6/F1 — Imtihonga savol tanlash. Faqat serverda: tanlangani question_order ga yoziladi, qolgani resolveOrder bilan ishlaydi.
 */
import { shuffled } from './question-order.ts';
import type { ExamSetup } from '../../shared/exam.ts';

/** Muddat tugagandan keyin ham oxirgi javoblarni qabul qilish uchun qo'shimcha vaqt */
export const FINISH_GRACE_MS = 30_000;

/**
 * Savol shu odamga necha marta tushgani: { savolId: son }. Tashlab ketilgan (o'chirilgan) urinish sanalmaydi.
 * Tugamagan Telegram quizida faqat yuborilgan savollar sanaladi: 1000 tasidan 5 tasi so'ralgan bo'lishi mumkin.
 */
export function seenCounts(db: any, userId: string, quizIds: string[]): Map<string, number> {
  const rows = db.prepare(`
    SELECT json_extract(o.value, '$.id') AS id, COUNT(*) AS n
    FROM attempts a JOIN json_each(a.question_order) o LEFT JOIN bot_quizzes b ON b.attempt_id = a.id
    WHERE a.user_id = ? AND a.question_order IS NOT NULL AND (b.attempt_id IS NULL OR o.key <= b.current_index)
      AND (a.quiz_id IN (SELECT value FROM json_each(?)) OR a.scope IN ('bundle', 'mistakes'))
    GROUP BY 1
  `).all(userId, JSON.stringify(quizIds)) as any[];
  return new Map(rows.filter((r) => r.id !== null).map((r) => [String(r.id), Number(r.n)]));
}

/** Oraliq: 1 dan, ikkala chekkasi ham kiradi. Oraliq testdan tashqarida bo'lsa, bo'sh ro'yxat. */
export const inRange = <T>(all: T[], { from, to }: ExamSetup): T[] => (from || to ? all.slice((from ?? 1) - 1, to) : all);

/**
 * Savollar: `count` ta, `pick` bo'yicha. Ko'pi bor bo'lsa ham xato emas, borining hammasi olinadi.
 *  - random: tasodifiy.
 *  - unseen: eng kam tushgani oldin. Shuning uchun hamma savol bir martadan tushmaguncha hech biri takrorlanmaydi.
 *  - weak: yopilmagan xatolar oldin (`wrong` tartibida: ko'p adashilgani birinchi), qolgani tasodifiy.
 */
export function pickQuestions<T extends { id?: string }>(
  pool: T[],
  { count = pool.length, pick = 'random' }: ExamSetup,
  history: { seen?: Map<string, number>; wrong?: string[] } = {},
): T[] {
  if (count >= pool.length) return pool;
  const mixed = shuffled(pool);
  if (pick === 'random') return mixed.slice(0, count);
  const order = new Map<string, number>(pick === 'weak' ? history.wrong?.map((id, i) => [id, i]) : history.seen);
  const last = pick === 'weak' ? Infinity : 0;
  const rank = (q: T) => order.get(String(q.id)) ?? last;
  // sort barqaror: darajasi teng savollar tasodifiy tartibda qoladi
  return mixed.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b))).slice(0, count);
}
