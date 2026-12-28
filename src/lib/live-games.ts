/**
 * v6/F8.3 — Guruhdagi jonli quizning holati (live_games, live_players, live_answers). Xabar yuborish: bot/live-game.ts.
 *
 * Hammasi bazada: `main` ga har push serverni qayta yoqadi, o'yin esa o'sha savoldan davom etadi.
 * Bitta guruhda bitta tugamagan o'yin (idx_live_games_chat).
 */
import { getDatabase } from './db.ts';
import { inTransaction } from './entitlements.ts';
import type { OrderItem } from './question-order.ts';

/** waiting — kutish xabari turibdi, queued — server navbatida, ending — natija yuborilishi kerak, saving — natija ketdi, tarixga yozilyapti */
export type LiveStatus = 'waiting' | 'queued' | 'running' | 'ending' | 'saving' | 'done' | 'cancelled';
/** done — savollar tugadi, stop — to'xtatildi, empty — hech kim javob bermayapti, refused — Telegram savolni olmadi, late — server uzoq o'chiq turdi, gone — bot guruhda yo'q */
export type LiveEnd = 'done' | 'stop' | 'empty' | 'refused' | 'late' | 'gone' | 'expired';
export interface LiveGame {
  id: number;
  chat_id: string;
  quiz_id: string;
  title: string;
  /** NULL: guruhning yashirin admini boshlagan */
  started_by: string | null;
  starter_name: string | null;
  status: LiveStatus;
  question_order: OrderItem[];
  current_index: number;
  seconds: number;
  next_at: number | null;
  /** Joriy savolning so'rovnomasi. NULL: hali yuborilmagan */
  message_id: number | null;
  parts_sent: number;
  asked_at: number | null;
  /** Joriy savolning to'g'ri varianti: so'rovnoma ketgan paytdagisi */
  correct: number | null;
  empty_run: number;
  lobby_id: number | null;
  redraw_at: number | null;
  drawn_at: number;
  board_id: number | null;
  board_at: number;
  app_only: number;
  ended: LiveEnd | null;
  created_at: number;
}

const ACTIVE = "status IN ('waiting', 'queued', 'running', 'ending')";
const run = (sql: string, ...values: any[]) => Number(getDatabase().prepare(sql).run(...values).changes);
const all = (sql: string, ...values: any[]) => getDatabase().prepare(sql).all(...values) as any[];
const number = (sql: string, ...values: any[]) => Number((getDatabase().prepare(sql).get(...values) as any)?.n ?? 0);
const toGame = (r: any): LiveGame | undefined => r && { ...r, question_order: JSON.parse(r.question_order) };

// ---------- O'yin ----------

export const getLive = (id: number) => toGame(getDatabase().prepare('SELECT * FROM live_games WHERE id = ?').get(id));
export const liveInChat = (chatId: number | string) => toGame(getDatabase().prepare(`SELECT * FROM live_games WHERE chat_id = ? AND ${ACTIVE}`).get(String(chatId)));

export function createLive(g: Pick<LiveGame, 'quiz_id' | 'title' | 'started_by' | 'starter_name' | 'question_order' | 'seconds'> & { chat_id: number | string; next_at: number }): LiveGame {
  const { id } = getDatabase().prepare(`
    INSERT INTO live_games (chat_id, quiz_id, title, started_by, starter_name, question_order, seconds, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
  `).get(String(g.chat_id), g.quiz_id, g.title, g.started_by, g.starter_name, JSON.stringify(g.question_order), g.seconds, g.next_at, Date.now()) as any;
  return getLive(Number(id))!;
}

type Patch = Partial<Omit<LiveGame, 'id' | 'question_order'>>;
/** Maydonlarni yozadi. `when` — kutilgan holat: shu orada o'yin to'xtatilgan bo'lsa, yozilmaydi va false qaytadi */
export function patchLive(id: number, p: Patch, when?: LiveStatus): boolean {
  const keys = Object.keys(p);
  return run(`UPDATE live_games SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?${when ? ' AND status = ?' : ''}`, ...keys.map((k) => (p as any)[k]), id, ...(when ? [when] : [])) > 0;
}
export const dropLive = (id: number) => run('DELETE FROM live_games WHERE id = ?', id);

/** Taymer ishi bor o'yinlar: savol vaqti tugagan, kutish xabari eskirgan, natijasi yuborilmagan */
export const dueLive = (now: number): number[] =>
  all("SELECT id FROM live_games WHERE next_at <= ? AND status NOT IN ('done', 'cancelled') UNION SELECT id FROM live_games WHERE redraw_at <= ?", now, now).map((r) => Number(r.id));

export const runningLive = () => number("SELECT COUNT(*) AS n FROM live_games WHERE status = 'running'");
/** Joy bo'shadi: navbatda birinchi turgan `free` ta o'yin boshlanadi */
export function startQueued(free: number, at: number): number[] {
  if (free <= 0) return [];
  return all(`
    UPDATE live_games SET status = 'running', next_at = ?, redraw_at = ? WHERE id IN (SELECT id FROM live_games WHERE status = 'queued' ORDER BY queued_at, id LIMIT ?) RETURNING id
  `, at, Date.now(), free).map((r) => Number(r.id));
}
export const queueLive = (id: number) => run("UPDATE live_games SET status = 'queued', next_at = NULL, queued_at = ?, redraw_at = ? WHERE id = ? AND status = 'waiting'", Date.now(), Date.now(), id) > 0;

/** Kutish xabari yangilansin, lekin `gap` dan tez-tez emas: har "Tayyorman" ga alohida tahrir ketsa, guruh limiti tugaydi */
export function redrawSoon(id: number, gap: number): void {
  const now = Date.now();
  run('UPDATE live_games SET redraw_at = COALESCE(redraw_at, MAX(?, drawn_at + ?)) WHERE id = ?', now, gap, id);
}

/** Oddiy guruh superguruhga aylandi: raqami o'zgaradi */
export const moveLive = (from: number | string, to: number | string) => run(`UPDATE OR IGNORE live_games SET chat_id = ? WHERE chat_id = ? AND ${ACTIVE}`, String(to), String(from));

/**
 * Server yondi. O'chiq turgan paytda berilgan javoblar endi yetib keladi: joriy savol yana biroz kutadi.
 * Uzoq o'chiq turgan bo'lsa, o'yin davom ettirilmaydi: odamlar tarqab ketgan.
 */
export function wakeLive(grace = 3000, longest = 10 * 60_000): void {
  const now = Date.now();
  run("UPDATE live_games SET status = 'ending', ended = 'late', next_at = ? WHERE status = 'running' AND next_at < ?", now, now - longest);
  run("UPDATE live_games SET next_at = ? WHERE status = 'running' AND message_id IS NOT NULL AND next_at < ?", now + grace, now + grace);
}

/** Hisobi bor odamning javoblari o'z tarixida turadi. Qolgani faqat shu o'yin uchun edi va shu yerda o'chadi */
export function dropOldLive(days = 30): number {
  const before = Date.now() - days * 24 * 3600_000;
  return inTransaction(() => {
    run('DELETE FROM bot_polls WHERE game_id IN (SELECT id FROM live_games WHERE created_at < ?)', before);
    return run('DELETE FROM live_games WHERE created_at < ?', before);
  });
}

// ---------- Savol ----------

/** Navbat `index` savolda, hali yuborilmagan */
export const pointLive = (id: number, index: number, emptyRun: number, at: number) =>
  patchLive(id, { current_index: index, message_id: null, parts_sent: 0, asked_at: null, correct: null, empty_run: emptyRun, next_at: at }, 'running');

/** So'rovnoma guruhga yetib bordi. false: shu orada o'yin to'xtatilgan */
export function liveQuestionSent(g: LiveGame, index: number, poll: { id: string; messageId: number; correct: number }, nextAt: number): boolean {
  return inTransaction(() => {
    const now = Date.now();
    if (!patchLive(g.id, { message_id: poll.messageId, asked_at: now, correct: poll.correct, next_at: nextAt }, 'running')) return false;
    run("INSERT OR REPLACE INTO bot_polls (poll_id, user_id, attempt_id, question_index, created_at, game_id) VALUES (?, '', '', ?, ?, ?)", poll.id, index, now, g.id);
    return true;
  });
}
/** Guruhga chiqqan savollarning o'rni, tartib bilan */
export const askedInLive = (id: number): number[] => all('SELECT DISTINCT question_index AS i FROM bot_polls WHERE game_id = ? ORDER BY i', id).map((r) => Number(r.i));

// ---------- Odamlar va javoblar ----------

export interface Person { id: string; name: string }
/** "Tayyorman". false: allaqachon ro'yxatda */
export const addReady = (id: number, p: Person) =>
  run('INSERT INTO live_players (game_id, user_id, name, ready) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET ready = 1 WHERE ready = 0', id, p.id, p.name) > 0;
export const readyIn = (id: number) => number('SELECT COUNT(*) AS n FROM live_players WHERE game_id = ? AND ready = 1', id);

/** Har savolga birinchi javob olinadi. "Tayyorman" bosmagan odam ham shu bilan o'yinga qo'shiladi */
export function addLiveAnswer(id: number, p: Person, index: number, a: { option: number; correct: boolean; ms: number }): boolean {
  return inTransaction(() => {
    run('INSERT OR IGNORE INTO live_players (game_id, user_id, name) VALUES (?, ?, ?)', id, p.id, p.name);
    return run('INSERT OR IGNORE INTO live_answers (game_id, user_id, question_index, option_index, correct, ms) VALUES (?, ?, ?, ?, ?, ?)', id, p.id, index, a.option, a.correct ? 1 : 0, a.ms) > 0;
  });
}
export const answersTo = (id: number, index: number) => number('SELECT COUNT(*) AS n FROM live_answers WHERE game_id = ? AND question_index = ?', id, index);
/** "Tayyorman" bosganlardan nechtasi bu savolga hali javob bermagan */
export const waitedFor = (id: number, index: number) => number(`
  SELECT COUNT(*) AS n FROM live_players p WHERE p.game_id = ? AND p.ready = 1
    AND NOT EXISTS (SELECT 1 FROM live_answers a WHERE a.game_id = p.game_id AND a.user_id = p.user_id AND a.question_index = ?)
`, id, index);

export interface LivePlace { userId: string; name: string; score: number; ms: number }
/** To'g'ri javobi ko'pi oldinda. Teng bo'lsa, to'g'ri javoblariga kam vaqt ketgani */
export const liveRanking = (id: number): LivePlace[] => all(`
  SELECT a.user_id, p.name, SUM(a.correct) AS score, SUM(a.ms * a.correct) AS ms
  FROM live_answers a JOIN live_players p ON p.game_id = a.game_id AND p.user_id = a.user_id
  WHERE a.game_id = ? GROUP BY a.user_id ORDER BY score DESC, ms, a.user_id
`, id).map((r) => ({ userId: r.user_id, name: r.name, score: Number(r.score), ms: Number(r.ms) }));

export interface Hardest { number: number; people: number; right: number }
export function hardestInLive(id: number): Hardest | null {
  const r = all(`
    SELECT question_index AS i, COUNT(*) AS people, SUM(correct) AS found FROM live_answers WHERE game_id = ? GROUP BY question_index
    HAVING found < people ORDER BY 1.0 * found / people, people DESC, i LIMIT 1
  `, id)[0];
  return r ? { number: Number(r.i) + 1, people: Number(r.people), right: Number(r.found) } : null;
}
export const liveAnswersOf = (id: number, userId: string): { index: number; option: number; ms: number }[] =>
  all('SELECT question_index, option_index, ms FROM live_answers WHERE game_id = ? AND user_id = ?', id, userId).map((r) => ({ index: Number(r.question_index), option: Number(r.option_index), ms: Number(r.ms) }));
/** Shu testdan o'ynalgan, odam javob bergan va tugagan o'yinlar */
export const finishedLiveOf = (userId: string, quizId: string): number[] => all(`
  SELECT DISTINCT g.id FROM live_answers a JOIN live_games g ON g.id = a.game_id WHERE a.user_id = ? AND g.quiz_id = ? AND g.status IN ('saving', 'done') ORDER BY g.id
`, userId, quizId).map((r) => Number(r.id));

// ---------- Guruh limiti ----------

/** Telegram bitta guruhga daqiqada 20 tadan ko'p xabar qabul qilmaydi (core.telegram.org/bots/faq). Ikkitasi guruh xonasining xabariga qoladi */
export const GROUP_LIMIT = 18;
const MINUTE = 60_000;
/** Guruhga yana `cost` ta xabar sig'ishi uchun necha ms kutish kerak. 0: hozir ketadi */
export function waitForRoom(chatId: string, cost = 1): number {
  const now = Date.now();
  const sent = all('SELECT at FROM live_sends WHERE chat_id = ? AND at > ? ORDER BY at', chatId, now - MINUTE);
  const extra = sent.length + Math.min(cost, GROUP_LIMIT) - GROUP_LIMIT;
  return extra <= 0 ? 0 : Number(sent[extra - 1].at) + MINUTE - now;
}
export function countSent(chatId: string, cost = 1): void {
  const now = Date.now();
  run('DELETE FROM live_sends WHERE at <= ?', now - MINUTE);
  for (let i = 0; i < cost; i++) run('INSERT INTO live_sends (chat_id, at) VALUES (?, ?)', chatId, now);
}
