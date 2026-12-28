/**
 * v6/F4 — Katak daftar, imtihongacha reja, kunlik vazifalar va muhrlar. Hammasi yakunlangan urinishlardan hisoblanadi.
 *
 *  - Daftar: har savol bitta katak. Javobsiz qolgan savol ko'rilgan hisoblanmaydi.
 *  - Reja: eng yaqin, testi bog'langan imtihon uchun. Kunlik son: (ko'rilmagan + oxirgi javobi xato) / qolgan kun. Imtihon kuni yangi savol berilmaydi.
 *    Kun boshidagi reja birinchi yakunlangan urinishda yozib qo'yiladi: savol yechgan sari bugungi son kamayib ketmaydi.
 *  - Asosiy XP birinchi marta to'lgan katak uchun. Bir testni bir kunda qayta-qayta yechib XP yig'ib bo'lmaydi.
 *  - Eski urinishlar odamning daftari birinchi kerak bo'lganda yoki fon ishida vaqt tartibida yoziladi (attempts.counted).
 */
import { fileParts, getDatabase, getQuizCard, currentStreak, getUser, type AttemptRecord } from './db.ts';
import { getEffectiveEntitlements, inTransaction } from './entitlements.ts';
import { listExams } from './planner.ts';
import { shuffled } from './question-order.ts';
import { ASK_FROM, MAX_TOGETHER } from '../../shared/exam.ts';
import { CELL, cellState, DRILL_SIZE, groupGoal, GROUP_STEPS, STREAK_MIN, type Plan, type Task } from '../../shared/progress.ts';
import { SEAL_MIN_QUESTIONS, SEALS, type SealId } from '../../shared/seals.ts';
import { dayStart, tashkentDay } from '../../shared/tashkent.ts';
import { reportError } from './error-report.ts';

/** Birinchi marta to'lgan katak */
export const XP_CELL = 5;
/** Yangi testda birinchi qadam */
export const XP_FIRST = 15;

/** Testlar ro'yxatidagi hamma tayyor savol, daftardagi tartibda: `j` — test, `q` — savol, `p` — shu odamning katagi */
const CELLS = `
  FROM json_each(?) j JOIN questions q ON q.quiz_id = j.value AND COALESCE(q.needs_review, 0) = 0
  LEFT JOIN question_progress p ON p.user_id = ? AND p.quiz_id = q.quiz_id AND p.question_id = q.id`;
const IN_ORDER = 'ORDER BY j.key, q.order_num, q.rowid';

/** Bitta daftar varag'i: butun fayl. Birovning testida yoki bo'linmagan testda faqat o'zi */
export function notebookIds(userId: string, quizId: string): string[] {
  const quiz = getQuizCard(quizId);
  if (!quiz?.bundle_id || quiz.user_id !== userId) return [quizId];
  const parts = fileParts(quiz).filter((p) => p.total_questions).slice(0, MAX_TOGETHER).map((p) => p.id);
  return parts.length ? parts : [quizId];
}

// ---------- Daftar ----------

/** Keyingi holat: xato javob 0 ga tushiradi, to'g'risi faqat boshqa Toshkent kunida oshiradi */
export function nextStreak(prev: { streak: number; last_at: number } | null, right: boolean, at: number): number {
  if (!right) return 0;
  if (!prev?.streak) return 1;
  return tashkentDay(prev.last_at) < tashkentDay(at) ? prev.streak + 1 : prev.streak;
}

export interface Gain { answered: number; filled: number; xp: number; fresh: number; wrong: number; again: number; inPlan: number }

interface Row { id: string; user_id: string; quiz_id: string; question_order: string | null; answers_given: string | null; wrong_questions: string | null; at: number }
const ROW = "SELECT id, user_id, quiz_id, question_order, answers_given, wrong_questions, CAST(strftime('%s', COALESCE(completed_at, started_at)) AS INTEGER) * 1000 AS at FROM attempts";
const DONE = "COALESCE(status, 'completed') <> 'in_progress'";

function list(json: string | null): any[] {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Urinishda javob berilgan savollar. Eski yozuvda savol raqami bo'lmasa, qaysi savolligi noma'lum: o'tkazib yuboriladi */
function answersOf(row: Row): Map<string, boolean> {
  const wrong = new Set(list(row.wrong_questions).map((w) => String(w?.question_id)));
  const given = list(row.answers_given);
  return new Map(list(row.question_order).flatMap((o, i) => (typeof o?.id === 'string' && typeof given[i] === 'number' && given[i] >= 0 ? [[o.id, !wrong.has(o.id)] as [string, boolean]] : [])));
}

/** Bitta yakunlangan urinishni daftarga yozadi. `planned` — rejaga kiradigan testlar */
function apply(row: Row, planned?: Set<string>): Gain {
  const db = getDatabase();
  const answers = answersOf(row);
  const gain: Gain = { answered: answers.size, filled: 0, xp: 0, fresh: 0, wrong: 0, again: 0, inPlan: 0 };
  const day = tashkentDay(row.at);
  if (answers.size) {
    const known = db.prepare('SELECT 1 FROM question_progress WHERE user_id = ? AND quiz_id = ? LIMIT 1').get(row.user_id, row.quiz_id);
    const cells = db.prepare(`
      SELECT q.id, q.quiz_id, p.streak, p.last_at, p.filled_in FROM json_each(?) j JOIN questions q ON q.id = j.value
      LEFT JOIN question_progress p ON p.user_id = ? AND p.quiz_id = q.quiz_id AND p.question_id = q.id
    `).all(JSON.stringify([...answers.keys()]), row.user_id) as any[];
    const save = db.prepare(`
      INSERT INTO question_progress (user_id, quiz_id, question_id, seen, right_count, wrong_count, streak, last_at, filled_in) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, quiz_id, question_id) DO UPDATE SET seen = seen + 1, right_count = right_count + excluded.right_count,
        wrong_count = wrong_count + excluded.wrong_count, streak = excluded.streak, last_at = excluded.last_at, filled_in = excluded.filled_in
    `);
    for (const c of cells) {
      const right = answers.get(c.id)!;
      const prev = c.last_at === null ? null : { streak: Number(c.streak), last_at: Number(c.last_at) };
      const streak = nextStreak(prev, right, row.at);
      const filled = streak > 1 && (prev?.streak ?? 0) < 2;
      if (filled) {
        gain.filled++;
        if (!c.filled_in) gain.xp += XP_CELL;
      }
      if (planned?.has(c.quiz_id)) {
        gain.inPlan++;
        if (!prev) gain.fresh++;
        else if (tashkentDay(prev.last_at) < day) gain.again++;
        if (prev?.streak === 0 && right) gain.wrong++;
      }
      save.run(row.user_id, c.quiz_id, c.id, right ? 1 : 0, right ? 0 : 1, streak, row.at, filled ? row.id : c.filled_in);
    }
    if (cells.length && !known) gain.xp += XP_FIRST;
    db.prepare(`
      INSERT INTO study_days (user_id, day, answered, filled) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, day) DO UPDATE SET answered = answered + excluded.answered, filled = filled + excluded.filled
    `).run(row.user_id, day, gain.answered, gain.filled);
  }
  db.prepare('UPDATE attempts SET counted = 1 WHERE id = ?').run(row.id);
  return gain;
}

/** Daftarga hali yozilmagan eski urinishlar, vaqt tartibida. Qaytaradi: yozilgani. XP qayta berilmaydi, u o'z vaqtida berilgan. */
export function catchUp(userId: string, { except = '', limit = -1 }: { except?: string; limit?: number } = {}): number {
  const rows = getDatabase().prepare(`${ROW} WHERE user_id = ? AND counted = 0 AND ${DONE} AND id <> ? ORDER BY at, rowid LIMIT ?`).all(userId, except, limit) as any[];
  if (rows.length) inTransaction(() => { for (const r of rows) apply(r); });
  return rows.length;
}

/** Fon ishi: bir qadamda bitta odamning bir nechta urinishi. false — hammasi yozilgan */
export function catchUpStep(limit = 5): boolean {
  const next = getDatabase().prepare(`SELECT user_id AS id FROM attempts WHERE counted = 0 AND ${DONE} LIMIT 1`).get() as any;
  if (!next) return false;
  catchUp(next.id, { limit });
  return true;
}

/** Yangilanishdan keyin bir marta: qadamlar orasida server boshqa so'rovlarga javob beradi. Qaytaradi: to'xtatish. */
export function startCatchUp(pauseMs = 100): () => void {
  let timer: NodeJS.Timeout;
  let steps = 0;
  const step = () => {
    try {
      if (catchUpStep()) { steps++; timer = setTimeout(step, pauseMs); } else if (steps) console.log(`[Daftar] eski urinishlar yozildi, ${steps} qadam`);
    } catch (e: any) { reportError('Fon ishi: daftar', e); }
  };
  timer = setTimeout(step, 5000);
  return () => clearTimeout(timer);
}

/** Har savolga bitta raqam (shared/progress.ts CELL). fresh — shu urinishda to'lgan kataklar o'rni */
export function getNotebook(userId: string, quizIds: string[], attemptId?: string): { total: number; cells: string; fresh: number[] } {
  catchUp(userId);
  const rows = getDatabase().prepare(`SELECT p.streak, p.filled_in ${CELLS} ${IN_ORDER}`).all(JSON.stringify(quizIds), userId) as any[];
  return {
    total: rows.length,
    cells: rows.map((r) => CELL[cellState(r.streak)]).join(''),
    fresh: attemptId ? rows.flatMap((r, i) => (r.filled_in === attemptId && r.streak > 1 ? [i] : [])) : [],
  };
}

/** Katak bosilganda: savol matni va shu odamning tarixi. Variantlar va to'g'ri javob yuborilmaydi */
export function getCell(userId: string, quizIds: string[], n: number) {
  const r = getDatabase().prepare(`SELECT q.question_text AS question, p.streak, p.right_count, p.wrong_count ${CELLS} ${IN_ORDER} LIMIT 1 OFFSET ?`).get(JSON.stringify(quizIds), userId, n - 1) as any;
  return r ? { n, question: r.question as string, state: cellState(r.streak), right: Number(r.right_count ?? 0), wrong: Number(r.wrong_count ?? 0) } : null;
}

/** Shu urinishda to'lgan kataklar soni */
export const filledIn = (userId: string, attemptId: string) =>
  Number((getDatabase().prepare('SELECT COUNT(*) AS n FROM question_progress WHERE user_id = ? AND filled_in = ? AND streak > 1').get(userId, attemptId) as any).n);

// ---------- Reja ----------

export interface Goals { fresh: number; wrong: number; again: number; exam: number }
const NOTHING: Goals = { fresh: 0, wrong: 0, again: 0, exam: 0 };

/**
 * Kun boshidagi holatdan bugungi vazifa. half — bir marta to'g'ri topilgan, bugun hali takrorlanmagan savollar.
 * Xatolarni alohida yechish tarifga bog'liq (wrong_only): yopiq bo'lsa, ular "takrorlash" ichida aralash tushadi.
 */
export function goalsFor({ empty, wrong, half }: { empty: number; wrong: number; half: number }, days: number, weakOpen: boolean): Goals {
  if (days <= 0) return weakOpen ? { ...NOTHING, wrong } : { ...NOTHING, again: wrong };
  const share = Math.ceil((empty + wrong) / days);
  // Hammasi ko'rilgan va xato qolmagan: yarim kataklar to'ldiriladi
  if (!share) return { ...NOTHING, again: Math.ceil(half / days), exam: 1 };
  const fresh = Math.min(empty, share - (weakOpen ? Math.ceil(wrong / days) : 0));
  return weakOpen ? { fresh, wrong: share - fresh, again: 0, exam: 1 } : { fresh, wrong: 0, again: share - fresh, exam: 1 };
}

interface Target { title: string; quizId: string; quizIds: string[]; days: number; key: string }
interface Today { goals: Goals; done: Goals; sealed: boolean }

const weakOpen = (userId: string) => Boolean(getEffectiveEntitlements(userId).entitlements.wrong_only);

/** Rejaga olinadigan imtihon: eng yaqini, testi bog'langan va ochiq */
function nextTarget(userId: string, now: number): Target | null {
  const exam = listExams(userId, now).find((e) => e.quizId);
  return exam ? { title: exam.title, quizId: exam.quizId!, quizIds: notebookIds(userId, exam.quizId!), days: exam.days, key: `${exam.date}:${exam.quizId}` } : null;
}

function countCells(userId: string, quizIds: string[], now: number) {
  const r = getDatabase().prepare(`
    SELECT COUNT(*) AS total, SUM(p.streak IS NULL) AS empty, SUM(p.streak = 0) AS wrong, SUM(p.streak > 1) AS full, SUM(p.streak = 1 AND p.last_at < ?) AS half ${CELLS}
  `).get(dayStart(tashkentDay(now)), JSON.stringify(quizIds), userId) as any;
  return { total: Number(r.total), empty: Number(r.empty ?? 0), wrong: Number(r.wrong ?? 0), full: Number(r.full ?? 0), half: Number(r.half ?? 0) };
}

const dayRow = (userId: string, day: string) => getDatabase().prepare('SELECT * FROM study_days WHERE user_id = ? AND day = ?').get(userId, day) as any;

/** Bugungi reja: yozib qo'yilgani bo'lsa shu, bo'lmasa hozirgi holatdan. Kun o'rtasida imtihon o'zgartirilsa, reja qayta tuziladi */
function today(userId: string, target: Target, now: number): Today {
  const row = dayRow(userId, tashkentDay(now));
  const sealed = Boolean(row?.sealed);
  if (row?.goal_key !== target.key) return { goals: goalsFor(countCells(userId, target.quizIds, now), target.days, weakOpen(userId)), done: NOTHING, sealed };
  const read = (p: 'goal' | 'done'): Goals => ({ fresh: row[`${p}_fresh`], wrong: row[`${p}_wrong`], again: row[`${p}_again`], exam: row[`${p}_exam`] });
  return { goals: read('goal'), done: read('done'), sealed };
}

const KINDS = ['fresh', 'wrong', 'again', 'exam'] as const;
const tasksOf = ({ goals, done }: Today): Task[] => KINDS.filter((k) => goals[k] > 0).map((kind) => ({ kind, goal: goals[kind], done: Math.min(goals[kind], done[kind]) }));

/** Imtihongacha reja. null — imtihon yo'q, unga test bog'lanmagan yoki testda tayyor savol yo'q */
export function getPlan(userId: string, now = Date.now()): Plan | null {
  const target = nextTarget(userId, now);
  if (!target) return null;
  catchUp(userId);
  const { total, empty } = countCells(userId, target.quizIds, now);
  if (!total) return null;
  const state = today(userId, target, now);
  const tasks = tasksOf(state);
  const questions = tasks.filter((t) => t.kind !== 'exam');
  const sum = (k: 'goal' | 'done') => questions.reduce((s, t) => s + t[k], 0);
  return {
    title: target.title, quizId: target.quizId, whole: target.quizIds.length > 1, days: target.days,
    total, seen: total - empty, goal: sum('goal'), done: sum('done'), tasks, sealed: state.sealed,
  };
}

/** Taqvimda muhrlangan kunlar, `from` dan boshlab */
export const sealedDays = (userId: string, from: string): string[] =>
  (getDatabase().prepare('SELECT day FROM study_days WHERE user_id = ? AND day >= ? AND sealed = 1 ORDER BY day').all(userId, from) as any[]).map((r) => r.day);

/**
 * Bugungi mashq savollari: rejada qolgan yangi savol va xatolar, bir o'tirishga DRILL_SIZE tadan ko'p emas.
 * Bugungi reja bajarilgan yoki test rejada bo'lmasa, navbatdagi savollar olinadi.
 */
export function pickToday<T extends { id?: string }>(userId: string, pool: T[], quizIds: string[], now = Date.now()): T[] {
  catchUp(userId);
  const rows = getDatabase().prepare(`SELECT q.id, p.streak, p.last_at ${CELLS}`).all(JSON.stringify(quizIds), userId) as any[];
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const since = dayStart(tashkentDay(now));
  const group = { fresh: [] as T[], wrong: [] as T[], half: [] as T[], rest: [] as T[] };
  for (const q of shuffled(pool)) {
    const cell = byId.get(String(q.id));
    const old = cell?.last_at < since;
    group[!cell || cell.streak === null ? 'fresh' : cell.streak === 0 ? 'wrong' : cell.streak === 1 && old ? 'half' : 'rest'].push(q);
  }
  const weak = weakOpen(userId);
  // Tarifda xatolar alohida ochilmagan bo'lsa, ular oldin ko'rilgan savollar orasida tasodifiy tushadi
  const seen = weak ? [...group.wrong, ...group.half, ...group.rest] : shuffled([...group.wrong, ...group.half, ...group.rest]);

  const target = nextTarget(userId, now);
  const state = target && target.quizIds.join() === quizIds.join() ? today(userId, target, now) : null;
  const left = (k: 'fresh' | 'wrong' | 'again') => (state ? Math.max(0, state.goals[k] - state.done[k]) : 0);
  const sum = left('fresh') + left('wrong') + left('again');
  const part = (n: number) => (sum > DRILL_SIZE ? Math.ceil((n * DRILL_SIZE) / sum) : n);
  const planned = [...group.wrong.slice(0, part(left('wrong'))), ...group.fresh.slice(0, part(left('fresh'))), ...(weak ? [...group.half, ...group.wrong, ...group.rest] : seen).slice(0, part(left('again')))];
  if (planned.length) return planned.slice(0, DRILL_SIZE);
  return (weak ? [...group.wrong, ...group.fresh, ...group.half, ...group.rest] : [...group.fresh, ...seen]).slice(0, ASK_FROM);
}

// ---------- Yakunlangan urinish ----------

export interface Recorded extends Gain { /** Bugun ketma-ket kunga yetadigan savol yechilgan */ counts: boolean; sealed: boolean }

/** Yangi yakunlangan urinishni daftarga, bugungi rejaga va kunga yozadi. Bitta tranzaksiya ichida chaqiriladi. */
export function recordAttempt(attempt: AttemptRecord): Recorded {
  const db = getDatabase();
  const uid = attempt.user_id;
  catchUp(uid, { except: attempt.id });
  const row = db.prepare(`${ROW} WHERE id = ?`).get(attempt.id) as any as Row;
  const target = nextTarget(uid, row.at);
  const before = target && today(uid, target, row.at);
  const gain = apply(row, target ? new Set(target.quizIds) : undefined);
  const day = tashkentDay(row.at);
  let sealed = false;
  if (target && before && gain.answered) {
    const isExam = attempt.mode === 'exam' && gain.inPlan >= Math.min(STREAK_MIN, attempt.total);
    const { goals } = before;
    const done: Goals = { fresh: before.done.fresh + gain.fresh, wrong: before.done.wrong + gain.wrong, again: before.done.again + gain.again, exam: before.done.exam + (isExam ? 1 : 0) };
    const tasks = tasksOf({ goals, done, sealed: false });
    sealed = tasks.length > 0 && tasks.every((t) => t.done >= t.goal);
    db.prepare(`
      UPDATE study_days SET goal_key = ?, goal_fresh = ?, goal_wrong = ?, goal_again = ?, goal_exam = ?, done_fresh = ?, done_wrong = ?, done_again = ?, done_exam = ?, sealed = MAX(sealed, ?)
      WHERE user_id = ? AND day = ?
    `).run(target.key, ...KINDS.map((k) => goals[k]), ...KINDS.map((k) => done[k]), sealed ? 1 : 0, uid, day);
  }
  return { ...gain, sealed, counts: Number(dayRow(uid, day)?.answered ?? 0) >= STREAK_MIN };
}

// ---------- Guruh maqsadi ----------

/** Xonadagilar shu testda birgalikda to'ldirgan kataklar. Bir marta to'lgani hisobda qoladi: guruh hisobi kamaymaydi */
export function getGroupGoal(roomId: string, userId: string): { goal: number; filled: number; mine: number } | null {
  const r = getDatabase().prepare(`
    SELECT COUNT(DISTINCT m.user_id) * (SELECT COUNT(*) FROM questions q WHERE q.quiz_id = o.quiz_id AND COALESCE(q.needs_review, 0) = 0) AS room,
           COUNT(p.question_id) AS filled, COALESCE(SUM(p.question_id IS NOT NULL AND p.user_id = ?), 0) AS mine
    FROM rooms o JOIN room_results m ON m.room_id = o.id
    LEFT JOIN question_progress p ON p.user_id = m.user_id AND p.quiz_id = o.quiz_id AND p.filled_in IS NOT NULL
      AND p.question_id IN (SELECT id FROM questions q WHERE q.quiz_id = o.quiz_id AND COALESCE(q.needs_review, 0) = 0)
    WHERE o.id = ?
  `).get(userId, roomId) as any;
  const all = Number(r?.room ?? 0);
  return all ? { goal: groupGoal(Number(r.filled), all), filled: Number(r.filled), mine: Number(r.mine) } : null;
}

// ---------- Muhrlar ----------

export const listSeals = (userId: string) => getDatabase().prepare('SELECT seal AS id, earned_at AS at FROM user_seals WHERE user_id = ? ORDER BY earned_at').all(userId) as unknown as { id: SealId; at: string }[];
export const sealsOf = (attemptId: string, userId: string): SealId[] => (getDatabase().prepare('SELECT seal FROM user_seals WHERE user_id = ? AND attempt_id = ?').all(userId, attemptId) as any[]).map((r) => r.seal);

/** Shart bajarilgan yangi muhrlarni yozadi. Olingan muhr qaytarib olinmaydi */
export function awardSeals(userId: string, attempt?: AttemptRecord): SealId[] {
  const db = getDatabase();
  const has = (sql: string, ...args: any[]) => Boolean(db.prepare(`SELECT 1 ${sql} LIMIT 1`).get(userId, ...args));
  const count = (where: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM question_progress WHERE user_id = ? AND ${where}`).get(userId) as any).n);
  const EXAM = `FROM attempts WHERE user_id = ? AND mode = 'exam' AND scope <> 'bot' AND ${DONE} AND score > 0`;
  let streak: number | undefined;
  let cells: number | undefined;
  const days = () => (streak ??= currentStreak(getUser(userId)));
  const filled = () => (cells ??= count('filled_in IS NOT NULL'));
  const RULES: Record<SealId, () => boolean> = {
    first_file: () => has("FROM quizzes WHERE user_id = ? AND source_type IN ('hemis', 'gemini') AND forked_from IS NULL"),
    first_exam: () => has(EXAM),
    clean: () => has(`${EXAM} AND score = total AND total >= ?`, SEAL_MIN_QUESTIONS),
    day: () => has('FROM study_days WHERE user_id = ? AND sealed = 1'),
    week: () => days() >= 7,
    month: () => days() >= 30,
    cells_100: () => filled() >= 100,
    cells_1000: () => filled() >= 1000,
    closed_100: () => count('wrong_count > 0 AND streak > 0') >= 100,
    page: () => {
      if (!attempt) return false;
      const { total, full } = countCells(userId, notebookIds(userId, attempt.quiz_id), Date.now());
      return total >= SEAL_MIN_QUESTIONS && full === total;
    },
    room: () => has('FROM rooms WHERE created_by = ?'),
    goal: () => {
      const rooms = attempt ? db.prepare('SELECT o.id FROM rooms o JOIN room_results m ON m.room_id = o.id WHERE m.user_id = ? AND o.quiz_id = ?').all(userId, attempt.quiz_id) as any[] : [];
      return rooms.some(({ id }) => { const g = getGroupGoal(id, userId); return Boolean(g && g.mine && (g.filled >= GROUP_STEPS[0] || g.filled >= g.goal)); });
    },
  };
  const own = new Set(listSeals(userId).map((s) => s.id));
  const save = db.prepare('INSERT INTO user_seals (user_id, seal, attempt_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
  return SEALS.map((s) => s.id).filter((id) => !own.has(id) && RULES[id]() && Number(save.run(userId, id, attempt?.id ?? null).changes) > 0);
}
