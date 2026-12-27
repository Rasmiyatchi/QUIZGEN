/**
 * v5/F8.2, F8.3 — Sessiya taqvimi va kunlik eslatma sozlamasi. Hamma kun va soat Toshkent bo'yicha (shared/tashkent.ts).
 */
import { generateId, getDatabase, getQuizCard } from './db.ts';
import { canViewQuiz } from './access.ts';
import { countOpenMistakes } from './mistakes.ts';
import { getPlan } from './progress.ts';
import { SQL_TASHKENT, addDays, daysBetween, monday, tashkentDay, tashkentTime } from '../../shared/tashkent.ts';

/** Bir odamda turadigan eng ko'p imtihon. Tarif limiti emas: bazani to'ldirib yuborishdan himoya. */
export const MAX_EXAMS = 40;
/** Imtihon sanasi shuncha kundan uzoq bo'lsa, odam yilni adashtirgan */
export const MAX_DAYS_AHEAD = 400;

export interface Exam { id: string; title: string; quizId: string | null; date: string; days: number }
export interface ExamInput { title: string; quizId?: string | null; date: string }

/** Bugun va undan keyingi imtihonlar, yaqini oldin. Test o'chirilgan yoki yopilgan bo'lsa imtihon qoladi, havolasi yo'qoladi. */
export function listExams(userId: string, now = Date.now()): Exam[] {
  const today = tashkentDay(now);
  const rows = getDatabase().prepare('SELECT * FROM exams WHERE user_id = ? AND exam_date >= ? ORDER BY exam_date, created_at, rowid').all(userId, today) as any[];
  return rows.map((r) => {
    const quiz = r.quiz_id ? getQuizCard(r.quiz_id) : null;
    return { id: r.id, title: r.title, quizId: quiz && canViewQuiz(quiz, { uid: userId }) ? quiz.id : null, date: r.exam_date, days: daysBetween(today, r.exam_date) };
  });
}

type Saved = { ok: true; id: string } | { ok: false; status: number; error: string };

function check(userId: string, { quizId, date }: ExamInput, now: number): Saved | null {
  const days = daysBetween(tashkentDay(now), date);
  if (days < 0) return { ok: false, status: 400, error: "Bu kun o'tib ketgan. Bugun yoki undan keyingi kunni tanlang." };
  if (days > MAX_DAYS_AHEAD) return { ok: false, status: 400, error: 'Sana juda uzoq. Yilini tekshiring.' };
  const quiz = quizId ? getQuizCard(quizId) : null;
  if (quizId && !(quiz && canViewQuiz(quiz, { uid: userId }))) return { ok: false, status: 404, error: 'Test topilmadi yoki yopiq.' };
  return null;
}

export function addExam(userId: string, input: ExamInput, now = Date.now()): Saved {
  const bad = check(userId, input, now);
  if (bad) return bad;
  const db = getDatabase();
  const upcoming = Number((db.prepare('SELECT COUNT(*) AS c FROM exams WHERE user_id = ? AND exam_date >= ?').get(userId, tashkentDay(now)) as any).c);
  if (upcoming >= MAX_EXAMS) return { ok: false, status: 400, error: "Taqvim to'lgan. Keraksiz imtihonni o'chirib, qayta qo'shing." };
  const id = generateId();
  db.prepare('INSERT INTO exams (id, user_id, title, quiz_id, exam_date) VALUES (?, ?, ?, ?, ?)').run(id, userId, input.title, input.quizId || null, input.date);
  return { ok: true, id };
}

const NOT_MINE: Saved = { ok: false, status: 404, error: 'Imtihon topilmadi.' };

export function updateExam(userId: string, id: string, input: ExamInput, now = Date.now()): Saved {
  const bad = check(userId, input, now);
  if (bad) return bad;
  const r = getDatabase().prepare('UPDATE exams SET title = ?, quiz_id = ?, exam_date = ? WHERE id = ? AND user_id = ?').run(input.title, input.quizId || null, input.date, id, userId);
  return Number(r.changes) ? { ok: true, id } : NOT_MINE;
}

export function deleteExam(userId: string, id: string): Saved {
  return Number(getDatabase().prepare('DELETE FROM exams WHERE id = ? AND user_id = ?').run(id, userId).changes) ? { ok: true, id } : NOT_MINE;
}

/** Shu haftada test yakunlangan kunlar (taqvimdagi ko'k kataklar) */
export function solvedDays(userId: string, now = Date.now()): string[] {
  const from = monday(tashkentDay(now));
  // Kun boshlanishi bazada UTC turadi: oldingi kundan qidirib, Toshkent kuniga aylantirilgach kesiladi
  const rows = getDatabase().prepare(`
    SELECT DISTINCT date(completed_at, '${SQL_TASHKENT}') AS day FROM attempts
    WHERE user_id = ? AND status IN ('completed', 'expired') AND completed_at >= ? ORDER BY day
  `).all(userId, addDays(from, -1)) as any[];
  return rows.map((r) => r.day as string).filter((d) => d >= from);
}

// ---------- Kunlik eslatma ----------

/** Bitta eslatmadagi savollar */
export const REMINDER_QUESTIONS = 10;
const DEFAULT_TIME = '09:00';

export interface Reminder { enabled: boolean; time: string; count: number; /** Imtihon rejasi bor: xabar xatolar emas, reja haqida bo'ladi */ plan: boolean; /** Keyingisi qachon: 0 — bugun, 1 — ertaga */ next: 0 | 1 }

export function getReminder(userId: string, now = Date.now()): Reminder {
  const row = getDatabase().prepare('SELECT enabled, send_at, last_sent_on FROM reminders WHERE user_id = ?').get(userId) as any;
  const time = row?.send_at ?? DEFAULT_TIME;
  const today = tashkentDay(now);
  return { enabled: Boolean(row?.enabled), time, count: Math.min(REMINDER_QUESTIONS, countOpenMistakes(getDatabase(), userId)), plan: getPlan(userId, now) !== null, next: row?.last_sent_on === today || time <= tashkentTime(now) ? 1 : 0 };
}

/** Bugungi vaqti o'tib ketgan bo'lsa, birinchi xabar ertaga boradi: yoqish bilan darhol xabar tushmaydi. */
export function setReminder(userId: string, enabled: boolean, time: string, now = Date.now()): Reminder {
  const passed = time <= tashkentTime(now) ? tashkentDay(now) : null;
  getDatabase().prepare(`
    INSERT INTO reminders (user_id, enabled, send_at, last_sent_on) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled, send_at = excluded.send_at, last_sent_on = COALESCE(excluded.last_sent_on, last_sent_on)
  `).run(userId, enabled ? 1 : 0, time, passed);
  return getReminder(userId, now);
}
