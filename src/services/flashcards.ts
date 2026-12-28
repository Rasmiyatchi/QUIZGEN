/**
 * M7 — Flashcards: ORALIQ TAKRORLASH (Leitner qutilari). Xotirada qolganini kamroq, unutilganini ko'proq ko'rsatadi.
 * Jarayon foydalanuvchi + savol bo'yicha serverda saqlanadi (qurilmalar orasida bir xil).
 *
 * Qutilar 0..5 → keyingi takrorlashgacha oraliq: 10 daqiqa, 1, 3, 7, 14, 30 kun.
 *   again → 0-quti (10 daqiqadan keyin), hard → joyida (yarim oraliq), good → +1 quti, easy → +2 quti.
 */
import { getDatabase } from '../lib/db.ts';
import { shownImages } from '../lib/question-order.ts';
import type { WithImages } from '../../shared/media.ts';

export type Grade = 'again' | 'hard' | 'good' | 'easy';
export const GRADES: Grade[] = ['again', 'hard', 'good', 'easy'];
export const MAX_BOX = 5;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const BOX_INTERVAL_MS = [10 * MIN, 1 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];

export function nextState(box: number, grade: Grade, now: number): { box: number; dueAt: number } {
  let nb = box;
  let interval: number;
  if (grade === 'again') nb = 0;
  else if (grade === 'good') nb = Math.min(MAX_BOX, box + 1);
  else if (grade === 'easy') nb = Math.min(MAX_BOX, box + 2);
  interval = BOX_INTERVAL_MS[nb];
  if (grade === 'hard') interval = Math.max(5 * MIN, Math.round(BOX_INTERVAL_MS[nb] / 2));
  return { box: nb, dueAt: now + interval };
}

export interface Card extends WithImages {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
  box: number;
  isNew: boolean;
  dueAt: number | null;
}

export interface FlashSession {
  cards: Card[];
  stats: { total: number; due: number; fresh: number; learned: number; nextDueAt: number | null };
}

export function buildSession(userId: string, quizId: string, questions: any[], opts: { limit?: number; now?: number; newPerSession?: number } = {}): FlashSession {
  const now = opts.now ?? Date.now();
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const newCap = opts.newPerSession ?? 10;
  const rows = getDatabase().prepare('SELECT question_id, box, due_at FROM flashcard_progress WHERE user_id = ? AND quiz_id = ?').all(userId, quizId) as any[];
  const prog = new Map<string, { box: number; due_at: number }>(rows.map((r) => [r.question_id, r]));

  const all: Card[] = questions.map((q) => {
    const p = prog.get(q.id);
    return {
      id: q.id, question: q.question, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation,
      box: p ? p.box : 0, isNew: !p, dueAt: p ? p.due_at : null, ...shownImages(q),
    };
  });
  const due = all.filter((c) => !c.isNew && c.dueAt! <= now).sort((a, b) => a.dueAt! - b.dueAt!);
  const fresh = all.filter((c) => c.isNew);
  const upcoming = all.filter((c) => !c.isNew && c.dueAt! > now).sort((a, b) => a.dueAt! - b.dueAt!);

  // Avval muddati kelganlar (eng ko'p kechikkani birinchi), keyin yangi kartalar (cheklangan), bo'sh joy qolsa — yaqin kelgusi
  const cards = [...due, ...fresh.slice(0, newCap)].slice(0, limit);
  return {
    cards,
    stats: {
      total: all.length,
      due: due.length,
      fresh: fresh.length,
      learned: all.filter((c) => !c.isNew && c.box >= 3).length,
      nextDueAt: upcoming[0]?.dueAt ?? null,
    },
  };
}

export function review(userId: string, quizId: string, questionId: string, grade: Grade, now = Date.now()): { box: number; dueAt: number } {
  const db = getDatabase();
  const cur = db.prepare('SELECT box, reps, lapses FROM flashcard_progress WHERE user_id = ? AND quiz_id = ? AND question_id = ?').get(userId, quizId, questionId) as any;
  const next = nextState(cur ? cur.box : 0, grade, now);
  db.prepare(`
    INSERT INTO flashcard_progress (user_id, quiz_id, question_id, box, due_at, reps, lapses, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(user_id, quiz_id, question_id) DO UPDATE SET
      box = excluded.box, due_at = excluded.due_at, reps = reps + 1,
      lapses = lapses + ?, updated_at = excluded.updated_at
  `).run(userId, quizId, questionId, next.box, next.dueAt, grade === 'again' ? 1 : 0, now, grade === 'again' ? 1 : 0);
  return next;
}
