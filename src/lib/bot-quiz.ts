/**
 * v6/F8.2 — Davom etayotgan Telegram quizining holati (bot_quizzes). Savol yuborish va natija: bot/chat-solve.ts.
 *
 * Hammasi bazada: server qayta yonsa, quiz o'sha savoldan davom etadi. Bir odamda bir vaqtda bitta quiz.
 */
import { getDatabase } from './db.ts';

export interface BotQuiz {
  attempt_id: string;
  user_id: string;
  status: 'running' | 'paused';
  current_index: number;
  message_id: number | null;
  parts_sent: number;
  missed_at: number | null;
  /** 0: vaqtsiz */
  seconds: number;
  app_only: number;
  next_at: number | null;
}

/** Server savolni yuborayotib o'chsa yoki tarmoq uzilsa, shuncha vaqtdan keyin qayta yuboriladi */
const RESEND_MS = 5000;
/** Telegram so'rovnomani o'zi yopadi. Oxirgi soniyada berilgan javob yetib kelishi uchun qo'shimcha vaqt */
const LATE_MS = 2000;

const one = (where: string, ...values: any[]) => getDatabase().prepare(`SELECT * FROM bot_quizzes WHERE ${where}`).get(...values) as unknown as BotQuiz | undefined;

export const getBotQuiz = (attemptId: string) => one('attempt_id = ?', attemptId);
export const activeBotQuiz = (userId: string) => one('user_id = ? ORDER BY created_at DESC LIMIT 1', userId);
export const dueBotQuizzes = (now = Date.now()) => getDatabase().prepare('SELECT * FROM bot_quizzes WHERE next_at <= ? ORDER BY next_at').all(now) as unknown as BotQuiz[];

/** `current`: shu savol yuborilgan. Oldingi versiyada boshlangan quiz birinchi javobida shu bilan ro'yxatga olinadi */
export function openBotQuiz(q: { attempt_id: string; user_id: string; current?: number; seconds?: number; app_only?: number }): BotQuiz {
  getDatabase().prepare('INSERT INTO bot_quizzes (attempt_id, user_id, current_index, seconds, app_only, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(q.attempt_id, q.user_id, q.current ?? 0, q.seconds ?? 0, q.app_only ?? 0, Date.now());
  return getBotQuiz(q.attempt_id)!;
}

/** Navbat `index` savolda, hali yuborilmagan. Yuborish uzilib qolsa, taymer qaytadan yuboradi */
export function pointAt(attemptId: string, index: number, partsSent = 0): void {
  getDatabase().prepare("UPDATE bot_quizzes SET status = 'running', current_index = ?, message_id = NULL, parts_sent = ?, next_at = ? WHERE attempt_id = ?")
    .run(index, partsSent, Date.now() + RESEND_MS, attemptId);
}
export function partSent(attemptId: string, parts: number): void {
  getDatabase().prepare('UPDATE bot_quizzes SET parts_sent = ?, next_at = ? WHERE attempt_id = ?').run(parts, Date.now() + RESEND_MS, attemptId);
}
/** Telegram kutishni so'radi (429) */
export function resendAt(attemptId: string, at: number): void {
  getDatabase().prepare('UPDATE bot_quizzes SET next_at = ? WHERE attempt_id = ?').run(at, attemptId);
}

/** So'rovnoma yetib bordi. false: shu orada quiz to'xtatilgan, bu savol endi kerak emas */
export function questionSent(q: BotQuiz, index: number, poll: { id: string; messageId: number }): boolean {
  const now = Date.now();
  const { changes } = getDatabase().prepare("UPDATE bot_quizzes SET message_id = ?, next_at = ? WHERE attempt_id = ? AND current_index = ? AND status = 'running'")
    .run(poll.messageId, q.seconds ? now + q.seconds * 1000 + LATE_MS : null, q.attempt_id, index);
  if (!changes) return false;
  getDatabase().prepare('INSERT OR REPLACE INTO bot_polls (poll_id, user_id, attempt_id, question_index, created_at) VALUES (?, ?, ?, ?, ?)').run(poll.id, q.user_id, q.attempt_id, index, now);
  return true;
}

export function setMissed(attemptId: string, index: number | null): void {
  getDatabase().prepare('UPDATE bot_quizzes SET missed_at = ? WHERE attempt_id = ?').run(index, attemptId);
}
export function addAppOnly(attemptId: string): void {
  getDatabase().prepare('UPDATE bot_quizzes SET app_only = app_only + 1 WHERE attempt_id = ?').run(attemptId);
}
export function pauseBotQuiz(attemptId: string, index: number): void {
  getDatabase().prepare("UPDATE bot_quizzes SET status = 'paused', current_index = ?, message_id = NULL, parts_sent = 0, missed_at = NULL, next_at = NULL WHERE attempt_id = ?").run(index, attemptId);
}

export interface BotPoll { poll_id: string; user_id: string; attempt_id: string; question_index: number; created_at: number; /** Guruhdagi jonli quiz (live_games) */ game_id: number | null }
export const getBotPoll = (pollId: string) => getDatabase().prepare('SELECT * FROM bot_polls WHERE poll_id = ?').get(pollId) as unknown as BotPoll | undefined;
/** Odamga yetib borgan savollarning o'rni, tartib bilan */
export const askedIndexes = (attemptId: string): number[] =>
  (getDatabase().prepare('SELECT DISTINCT question_index AS i FROM bot_polls WHERE attempt_id = ? ORDER BY i').all(attemptId) as any[]).map((r) => r.i);

/** Quiz tugadi: holati va so'rovnomalar ro'yxati kerak emas, natija `attempts` da */
export function closeBotQuiz(attemptId: string): void {
  getDatabase().prepare('DELETE FROM bot_quizzes WHERE attempt_id = ?').run(attemptId);
  getDatabase().prepare('DELETE FROM bot_polls WHERE attempt_id = ?').run(attemptId);
}
