/**
 * "Xatolarim" daftari (user_mistakes) — yagona joy.
 *
 *  - Savolga xato javob berilsa ochiladi. Javobsiz qolgan savol xato hisoblanmaydi: talaba uni noto'g'ri bilmaydi, ulgurmagan.
 *  - Faqat "Xatolarim" mashqida (saytda retry_wrong, Telegram quizida "Xatolarim" tanlovi) to'g'ri topilsa yopiladi.
 *  - Sanoqqa hozir yechsa bo'ladigan savollar kiradi: test o'chirilgan, yopilgan yoki savol olib tashlangan bo'lsa, u chiqmaydi.
 *
 * Baza parametr sifatida keladi: migratsiya db.ts yuklanib bo'lmasdan turib shu faylni chaqiradi.
 */

export interface MistakeKey {
  quiz_id: string;
  question_id: string;
}

/** Bir mashqda beriladigan eng ko'p savol. Tarif limiti emas: uzun ro'yxat bir o'tirishda yechilmaydi, qolgani keyingisiga o'tadi. */
export const MISTAKES_PER_SESSION = 50;

/** Hozir ochsa bo'ladigan test: `z` — quizzes, `m.user_id` — so'rayotgan odam */
export const VISIBLE = `(z.user_id = m.user_id OR ((z.status IS NULL OR z.status = 'published') AND z.visibility IN ('public', 'unlisted')))
  AND COALESCE(z.status, '') <> 'deleted'`;
const OPEN = `FROM user_mistakes m
  JOIN questions q ON q.id = m.question_id AND q.quiz_id = m.quiz_id AND COALESCE(q.needs_review, 0) = 0
  JOIN quizzes z ON z.id = m.quiz_id
  WHERE m.user_id = ? AND m.resolved_at IS NULL AND ${VISIBLE}`;

/**
 * Xato javoblarni ochadi. `since` — urinish boshlangan vaqt: o'rganish rejimida xato javob berilgan zahoti yoziladi,
 * yakunlashda o'sha savol ikkinchi marta sanalmasligi uchun.
 */
export function openMistakes(db: any, userId: string, items: MistakeKey[], since?: string | null, at?: string): void {
  if (!items.length) return;
  const stmt = db.prepare(`
    INSERT INTO user_mistakes (user_id, quiz_id, question_id, wrong_count, last_wrong_at, resolved_at)
    VALUES (?, ?, ?, 1, COALESCE(?, datetime('now')), NULL)
    ON CONFLICT (user_id, quiz_id, question_id) DO UPDATE SET
      wrong_count = wrong_count + CASE WHEN last_wrong_at >= COALESCE(?, 'z') THEN 0 ELSE 1 END,
      last_wrong_at = excluded.last_wrong_at,
      resolved_at = NULL
  `);
  for (const m of items) stmt.run(userId, m.quiz_id, m.question_id, at ?? null, since ?? null);
}

export function resolveMistakes(db: any, userId: string, items: MistakeKey[], at?: string): void {
  if (!items.length) return;
  const stmt = db.prepare(`
    UPDATE user_mistakes SET resolved_at = COALESCE(?, datetime('now'))
    WHERE user_id = ? AND quiz_id = ? AND question_id = ? AND resolved_at IS NULL
  `);
  for (const m of items) stmt.run(at ?? null, userId, m.quiz_id, m.question_id);
}

export function countOpenMistakes(db: any, userId: string): number {
  return Number(db.prepare(`SELECT COUNT(*) AS c ${OPEN}`).get(userId).c);
}

/** Yopilmagan xatolar: ko'p xato qilingani oldin, keyin eskirog'i. quizId berilmasa — barcha testlardan. */
export function listOpenMistakes(db: any, userId: string, opts: { quizId?: string; limit?: number } = {}): MistakeKey[] {
  const rows = db.prepare(`
    SELECT m.quiz_id, m.question_id ${OPEN}${opts.quizId ? ' AND m.quiz_id = ?' : ''}
    ORDER BY m.wrong_count DESC, m.last_wrong_at ASC, m.rowid ASC LIMIT ?
  `).all(...[userId, ...(opts.quizId ? [opts.quizId] : []), opts.limit ?? -1]) as any[];
  return rows.map((r) => ({ quiz_id: r.quiz_id, question_id: r.question_id }));
}

/** Testlar kesimida: { quizId: ochiq xatolar soni } */
export function openMistakesByQuiz(db: any, userId: string): Record<string, number> {
  const rows = db.prepare(`SELECT m.quiz_id AS id, COUNT(*) AS c ${OPEN} GROUP BY m.quiz_id`).all(userId) as any[];
  return Object.fromEntries(rows.map((r) => [r.id, Number(r.c)]));
}

function parse(json: unknown): any[] {
  try {
    const v = typeof json === 'string' ? JSON.parse(json) : null;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * 013-migratsiya: jadval paydo bo'lguncha yakunlangan urinishlardan daftarni tiklaydi (vaqt tartibida).
 * Eski yozuvlarda savol ID si yo'q, faqat matni bor: u holda shu testdagi bir xil matnli savol olinadi.
 */
export function backfillMistakes(db: any): void {
  const ids = db.prepare(`
    SELECT id FROM attempts WHERE COALESCE(status, 'completed') <> 'in_progress' ORDER BY COALESCE(completed_at, started_at), rowid
  `).all() as any[];
  const load = db.prepare('SELECT user_id, quiz_id, mode, wrong_questions, question_order, COALESCE(completed_at, started_at) AS at FROM attempts WHERE id = ?');
  const exists = db.prepare('SELECT id FROM questions WHERE id = ? AND quiz_id = ?');
  const byText = db.prepare('SELECT id FROM questions WHERE quiz_id = ? AND question_text = ? LIMIT 1');
  for (const { id } of ids) {
    const a = load.get(id) as any;
    const wrong = parse(a.wrong_questions);
    const found = wrong.map((w) => ({
      questionId: ((w?.question_id && exists.get(String(w.question_id), a.quiz_id)) || (w?.question && byText.get(a.quiz_id, String(w.question))) || null)?.id as string | undefined,
      answered: typeof w?.userAnswer === 'number' && w.userAnswer >= 0,
    }));
    const key = (question_id: string): MistakeKey => ({ quiz_id: a.quiz_id, question_id });
    openMistakes(db, a.user_id, found.filter((w) => w.questionId && w.answered).map((w) => key(w.questionId!)), null, a.at);
    if (a.mode === 'retry_wrong') {
      const missed = new Set(found.map((w) => w.questionId));
      const right = parse(a.question_order).map((o) => o?.id).filter((qid) => typeof qid === 'string' && !missed.has(qid));
      resolveMistakes(db, a.user_id, right.map(key), a.at);
    }
  }
}
