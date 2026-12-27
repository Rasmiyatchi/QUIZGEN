/**
 * v5/F8.1 — Guruh xonasi: bitta guruhdagi bitta test va uning reytingi. Bepul, tarifga bog'liq emas.
 *
 *  - Reytingga odamning shu testdagi BIRINCHI imtihon urinishi kiradi. Xonaga kirishdan oldin yechgan bo'lsa, o'sha natijasi olinadi:
 *    testni avval mashq qilib, keyin "birinchi marta" yechib bo'lmaydi.
 *  - Xona o'z sozlamasi bilan ochilgan bo'lsa (count, minutes), hammaga shuncha savol tushadi va reytingga faqat shu xonada boshlangan
 *    birinchi imtihon kiradi. Savollarning o'zi har kimda har xil. Sozlamasiz xonaga to'liq imtihon kiradi.
 *  - Xonada faqat o'zi kirgan odam ko'rinadi: testni havoladan yechgan begonaning ismi guruhga chiqmaydi.
 *  - Xona raqami tasodifiy (96 bit) va havola bilan ochiladi. Telegram bot guruh a'zolarini tekshirib bera olmaydi (faqat admin bo'lsa).
 */
import crypto from 'node:crypto';
import { getDatabase, type AttemptRecord } from './db.ts';
import type { RoomSetup } from '../../shared/exam.ts';
import { underOne, type UnderOne } from '../../shared/percent.ts';

export interface RoomRecord {
  id: string;
  quiz_id: string;
  chat_id: string;
  message_id: number | null;
  created_by: string | null;
  created_at: string;
  shown_at: number;
  /** Nechta savol tushadi. null: hammasi */
  count: number | null;
  /** null: testning o'z vaqti, 0: vaqt chegarasi yo'q */
  minutes: number | null;
}
export interface Place extends UnderOne { place: number; name: string; percentage: number; userId: string }

/** Imtihon rejimidagi yakunlangan urinish (eski yozuvlarda holat yo'q) */
const EXAM_DONE = "a.scope = 'quiz' AND COALESCE(a.mode, 'exam') = 'exam' AND COALESCE(a.status, 'completed') <> 'in_progress'";

export function getRoom(id: string): RoomRecord | null {
  return (getDatabase().prepare('SELECT * FROM rooms WHERE id = ?').get(id) as RoomRecord) || null;
}

/** Xonaning o'z sozlamasi. undefined: oddiy xona, to'liq imtihon */
export const roomSetup = ({ count, minutes }: Pick<RoomRecord, 'count' | 'minutes'>): RoomSetup | undefined =>
  (count === null && minutes === null ? undefined : { ...(count !== null && { count }), ...(minutes !== null && { minutes }) });

/**
 * Shu guruhda shu test uchun xona bittadan oshmaydi: qayta so'ralsa, avvalgisi qaytadi.
 * Sozlama faqat hali hech kim kirmagan xonada yangilanadi: yarim odam 30, yarmi 50 savol yechib qolmasin.
 */
export function openRoom(quizId: string, chatId: number | string, userId: string | null, { count, minutes }: RoomSetup = {}): RoomRecord {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO rooms (id, quiz_id, chat_id, created_by, count, minutes) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (chat_id, quiz_id) DO UPDATE SET count = excluded.count, minutes = excluded.minutes
      WHERE NOT EXISTS (SELECT 1 FROM room_results r WHERE r.room_id = rooms.id)
  `).run(crypto.randomBytes(12).toString('base64url'), quizId, String(chatId), userId, count ?? null, minutes ?? null);
  return db.prepare('SELECT * FROM rooms WHERE chat_id = ? AND quiz_id = ?').get(String(chatId), quizId) as RoomRecord;
}

export function setRoomMessage(id: string, messageId: number | null, at = Date.now()): void {
  getDatabase().prepare('UPDATE rooms SET message_id = ?, shown_at = ? WHERE id = ?').run(messageId, at, id);
}

/** Oddiy guruh superguruhga aylandi: raqami o'zgaradi, eski xabarni tahrirlab bo'lmaydi, yangisi yuboriladi. */
export function moveRooms(fromChat: number | string, toChat: number | string): string[] {
  const db = getDatabase();
  const rows = db.prepare('SELECT id, quiz_id FROM rooms WHERE chat_id = ?').all(String(fromChat)) as any[];
  const moved: string[] = [];
  for (const r of rows) {
    // Yangi raqamda shu test xonasi allaqachon ochilgan bo'lsa, eskisi havolasi bilan ishlayveradi, xabari yangilanmaydi
    const taken = db.prepare('SELECT 1 FROM rooms WHERE chat_id = ? AND quiz_id = ?').get(String(toChat), r.quiz_id);
    if (taken) db.prepare('UPDATE rooms SET message_id = 0 WHERE id = ?').run(r.id);
    else {
      db.prepare('UPDATE rooms SET chat_id = ?, message_id = NULL, shown_at = 0 WHERE id = ?').run(String(toChat), r.id);
      moved.push(r.id);
    }
  }
  return moved;
}

/** Shu xonaga hisoblanadigan urinish: `o` — xona, `a` — urinish */
const COUNTS_HERE = 'CASE WHEN o.count IS NULL AND o.minutes IS NULL THEN a.partial = 0 ELSE a.room_id = o.id END';

/** Xona reytingiga kiradigan birinchi yakunlangan imtihon */
export function firstExam(userId: string, room: RoomRecord): { id: string; score: number; percentage: number; completed_at: string } | null {
  return (getDatabase().prepare(`
    SELECT a.id, a.score, a.percentage, a.completed_at FROM attempts a JOIN rooms o ON o.id = ? AND o.quiz_id = a.quiz_id
    WHERE a.user_id = ? AND a.quiz_id = ? AND ${EXAM_DONE} AND ${COUNTS_HERE} ORDER BY a.completed_at, a.rowid LIMIT 1
  `).get(room.id, userId, room.quiz_id) as any) || null;
}

/** Xonaga kirish. `joined` — hozir kirdi, `counted` — avvalgi natijasi reytingga tushdi. Qayta kirish hech narsani o'zgartirmaydi. */
export function joinRoom(room: RoomRecord, userId: string): { joined: boolean; counted: boolean } {
  const first = firstExam(userId, room);
  const joined = Number(getDatabase().prepare(`
    INSERT INTO room_results (room_id, user_id, attempt_id, percentage, completed_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (room_id, user_id) DO NOTHING
  `).run(room.id, userId, first?.id ?? null, first ? Math.round(first.percentage) : null, first?.completed_at ?? null).changes) > 0;
  return { joined, counted: joined && Boolean(first) };
}

/** Yakunlangan urinishni odam kirgan xonalarga yozadi. Reytingi o'zgargan xonalar qaytadi. */
export function recordRoomResult(attempt: AttemptRecord): string[] {
  if (attempt.scope !== 'quiz' || (attempt.mode || 'exam') !== 'exam') return [];
  const rows = getDatabase().prepare(`
    UPDATE room_results SET attempt_id = ?, percentage = ?, completed_at = ?
    WHERE user_id = ? AND attempt_id IS NULL AND room_id IN (SELECT o.id FROM rooms o JOIN attempts a ON a.id = ? WHERE o.quiz_id = a.quiz_id AND ${COUNTS_HERE})
    RETURNING room_id
  `).all(attempt.id, Math.round(attempt.percentage), attempt.completed_at ?? null, attempt.user_id, attempt.id) as any[];
  return rows.map((r) => r.room_id);
}

/** Foizi yuqorisi oldinda, teng bo'lsa oldin yechgani */
const RANKED = `
  SELECT r.room_id, r.user_id, r.percentage, u.first_name, (SELECT a.score FROM attempts a WHERE a.id = r.attempt_id) AS score,
         ROW_NUMBER() OVER (PARTITION BY r.room_id ORDER BY r.percentage DESC, r.completed_at, r.rowid) AS place,
         COUNT(*) OVER (PARTITION BY r.room_id) AS people
  FROM room_results r JOIN users u ON u.id = r.user_id
  WHERE r.attempt_id IS NOT NULL`;

const toPlace = (r: any): Place => ({ place: Number(r.place), name: r.first_name || 'Talaba', percentage: Number(r.percentage), ...underOne(r.percentage, r.score), userId: r.user_id });

export function roomTop(roomId: string, limit: number): { top: Place[]; people: number } {
  const rows = getDatabase().prepare(`${RANKED} AND r.room_id = ? ORDER BY place LIMIT ?`).all(roomId, limit) as any[];
  return { top: rows.map(toPlace), people: Number(rows[0]?.people ?? 0) };
}

/** O'rni va oldidagi odam. null — hali reytingda yo'q */
export function roomPlace(roomId: string, userId: string): ({ place: number; people: number; percentage: number; ahead: { name: string; by: number } | null } & UnderOne) | null {
  const rows = getDatabase().prepare(`
    WITH ranked AS (${RANKED} AND r.room_id = ?)
    SELECT * FROM ranked WHERE place BETWEEN (SELECT place - 1 FROM ranked WHERE user_id = ?) AND (SELECT place FROM ranked WHERE user_id = ?) ORDER BY place
  `).all(roomId, userId, userId) as any[];
  const me = rows.at(-1);
  if (!me) return null;
  const ahead = rows.length > 1 ? toPlace(rows[0]) : null;
  return { place: Number(me.place), people: Number(me.people), percentage: Number(me.percentage), ...underOne(me.percentage, me.score), ahead: ahead && { name: ahead.name, by: ahead.percentage - Number(me.percentage) } };
}

/**
 * Eng ko'p xato qilingan savolning testdagi raqami. Javobsiz qolgan savol xato emas (user_mistakes'dagi qoida bilan bir xil).
 * Bir kishi adashgan savol "eng ko'p" emas: kamida ikki kishi adashgan bo'lsa ko'rsatiladi. Keyin o'chirilgan savol chiqmaydi.
 * Savollar har kimda har xil tushadigan xonada ko'rsatilmaydi: odam "25-savol"ni o'z varag'idan topa olmaydi.
 */
export function hardestQuestion(room: Pick<RoomRecord, 'id' | 'quiz_id'> & { count?: number | null }): number | null {
  if (room.count) return null;
  const row = getDatabase().prepare(`
    WITH missed AS (
      SELECT json_extract(w.value, '$.question_id') AS id, COUNT(*) AS n
      FROM room_results r JOIN attempts a ON a.id = r.attempt_id JOIN json_each(a.wrong_questions) w
      WHERE r.room_id = ? AND json_extract(w.value, '$.userAnswer') >= 0 GROUP BY 1
    ), numbered AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY order_num, rowid) AS no FROM questions WHERE quiz_id = ? AND COALESCE(needs_review, 0) = 0
    )
    SELECT numbered.no FROM missed JOIN numbered ON numbered.id = missed.id WHERE missed.n > 1 ORDER BY missed.n DESC, numbered.no LIMIT 1
  `).get(room.id, room.quiz_id) as any;
  return row ? Number(row.no) : null;
}

/** Odam kirgan yoki ochgan xonalar, yangisi oldin. O'chirilgan test xonasi chiqmaydi. */
export function listRooms(userId: string, limit = 50) {
  const rows = getDatabase().prepare(`
    WITH mine AS (
      SELECT o.id, o.quiz_id, o.count, o.created_at, r.joined_at FROM rooms o LEFT JOIN room_results r ON r.room_id = o.id AND r.user_id = ?
      WHERE o.created_by = ? OR r.user_id IS NOT NULL
    ), ranked AS (${RANKED} AND r.room_id IN (SELECT id FROM mine))
    SELECT m.id, q.title, MIN(q.total_questions, COALESCE(m.count, q.total_questions)) AS total_questions, (SELECT COUNT(*) FROM ranked k WHERE k.room_id = m.id) AS people, me.place, me.percentage, me.score
    FROM mine m JOIN quizzes q ON q.id = m.quiz_id AND COALESCE(q.status, '') <> 'deleted'
    LEFT JOIN ranked me ON me.room_id = m.id AND me.user_id = ?
    ORDER BY COALESCE(m.joined_at, m.created_at) DESC, m.id LIMIT ?
  `).all(userId, userId, userId, limit) as any[];
  return rows.map((r) => ({
    id: r.id as string, title: r.title as string, total: Number(r.total_questions), people: Number(r.people),
    place: r.place === null ? null : Number(r.place), percentage: r.percentage === null ? null : Number(r.percentage), ...underOne(r.percentage, r.score),
  }));
}

/** Natija sahifasi: shu imtihon hisoblanadigan, odam oxirgi kirgan xona va undagi o'rni */
export function roomOfAttempt({ id, user_id: userId, scope, mode }: AttemptRecord) {
  if (scope !== 'quiz' || mode !== 'exam') return null;
  const row = getDatabase().prepare(`
    SELECT r.room_id AS id FROM room_results r JOIN rooms o ON o.id = r.room_id JOIN attempts a ON a.id = ? AND a.quiz_id = o.quiz_id
    WHERE r.user_id = ? AND r.attempt_id IS NOT NULL AND ${COUNTS_HERE} ORDER BY r.joined_at DESC, r.rowid DESC LIMIT 1
  `).get(id, userId) as any;
  const place = row && roomPlace(row.id, userId);
  return place ? { id: row.id as string, ...place } : null;
}

/** Xabari oxirgi natijadan orqada qolgan xonalar: server yangilanishni kutayotganda qayta yongan */
export function staleRooms(): string[] {
  const rows = getDatabase().prepare(`
    SELECT o.id FROM rooms o WHERE COALESCE(o.message_id, -1) <> 0
      AND EXISTS (SELECT 1 FROM room_results r WHERE r.room_id = o.id AND r.completed_at > datetime(o.shown_at / 1000, 'unixepoch'))
  `).all() as any[];
  return rows.map((r) => r.id);
}
