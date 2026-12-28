/**
 * v6/F3 — savolga talaba izohi va "Javob xato" belgisi.
 *
 *  - Izoh javobni oshkor qiladi. Shuning uchun har so'rov openQuestion() dan o'tadi: savol turgan imtihon yakunlanmaguncha izoh yo'q.
 *  - "Javob xato" javobni ham, eski ballarni ham o'zgartirmaydi: egasi tekshirish sahifasida ko'radi va o'zi tuzatadi.
 *  - Bir odam bitta savolga bitta izoh va bitta belgi qoldiradi. O'z izohiga "Foydali" bosib bo'lmaydi.
 */
import { generateId, getDatabase, getQuestion, getQuizCard, REPORT_HIDE_THRESHOLD, addAuditLog, type QuestionRecord } from './db.ts';
import { canViewQuiz, isQuizOwner, type Actor } from './access.ts';
import { getEffectiveEntitlements, inTransaction } from './entitlements.ts';
import { FINISH_GRACE_MS } from './exam-setup.ts';
import type { NoteReason } from '../../shared/notes.ts';
import { DAY_MS } from '../../shared/tashkent.ts';

export type OpenQuestion = NonNullable<ReturnType<typeof getQuestion>>;
export const ownsQuestion = (q: OpenQuestion, user: Actor) => isQuizOwner({ user_id: q.owner_id }, user);

// ---------- Kimga ochiq ----------

const idsIn = (order: string | null): unknown[] => (JSON.parse(order || '[]') as any[]).map((o) => o?.id);

/** Savol shu odamning hozir ketayotgan imtihonida turibdimi. O'rganish rejimi imtihon emas: unda javob darhol ochiladi. */
export function runningExam(userId: string, now = Date.now()): (q: QuestionRecord) => boolean {
  const rows = getDatabase().prepare(`
    SELECT quiz_id, deadline_at, question_order FROM attempts WHERE user_id = ? AND status = 'in_progress' AND COALESCE(mode, 'exam') <> 'study'
  `).all(userId) as any[];
  const ids = new Set<unknown>();
  const whole = new Set<string>();
  for (const a of rows) {
    if (a.deadline_at && now > Date.parse(a.deadline_at) + FINISH_GRACE_MS) continue; // vaqti o'tgan: javob endi qabul qilinmaydi
    const own = idsIn(a.question_order).filter(Boolean);
    // Eski urinishlarda tartib raqamlar bilan yozilgan yoki yo'q: ularda testning hamma savoli bor
    if (own.length) own.forEach((id) => ids.add(id)); else whole.add(a.quiz_id);
  }
  return (q) => ids.has(String(q.id)) || whole.has(q.quiz_id!);
}

/** Savolni ko'rib bo'lganmi: urinishni yakunlagan (finished) yoki o'rganishda shu savolga javob bergan (answered) */
function solvedBy(userId: string, q: QuestionRecord): 'finished' | 'answered' | null {
  const id = String(q.id);
  const rows = getDatabase().prepare(`
    SELECT status, question_order, answers_given FROM attempts
    WHERE user_id = ? AND (quiz_id = ? OR scope IN ('mistakes', 'bundle')) AND (status <> 'in_progress' OR mode = 'study')
      AND (instr(COALESCE(question_order, ''), ?) > 0 OR (quiz_id = ? AND scope = 'quiz' AND instr(COALESCE(question_order, ''), '"id"') = 0))
    ORDER BY status = 'in_progress'
  `).all(userId, q.quiz_id!, JSON.stringify(id), q.quiz_id!) as any[];
  if (!rows.length) return null;
  if (rows[0].status !== 'in_progress') return 'finished';
  return rows.some((a) => (JSON.parse(a.answers_given || '[]')[idsIn(a.question_order).indexOf(id)] ?? -1) >= 0) ? 'answered' : null;
}

export type Locked = 'not_found' | 'running' | 'closed';

/**
 * Savolning izohlari shu odamga ochiqmi. Ochiq: test egasiga, savolni yechib bo'lganga (o'rganishda javob berganga) va
 * kartochkalari ochiq odamga. Savol turgan imtihoni ketayotgan bo'lsa, hech kimga ochilmaydi, test egasiga ham.
 */
export function openQuestion(user: Actor, questionId: string, now = Date.now()): { q: OpenQuestion; canWrite: boolean } | Locked {
  const q = getQuestion(questionId);
  if (!q) return 'not_found';
  if (runningExam(user.uid, now)(q)) return 'running';
  const solved = solvedBy(user.uid, q);
  const canWrite = solved === 'finished' || ownsQuestion(q, user);
  if (canWrite || solved) return { q, canWrite };
  const quiz = getQuizCard(q.quiz_id!);
  const cards = quiz && canViewQuiz(quiz, user) && getEffectiveEntitlements(user.uid).entitlements.flashcards;
  return cards ? { q, canWrite } : 'closed';
}

/** own: o'zining testlari (javobini o'zi tuzatadi), deleted: egasi o'chirgan testlar (tuzatadigan odam yo'q) */
export function quizFlags(userId: string, quizIds: string[]): { own: string[]; deleted: string[] } {
  const rows = getDatabase().prepare('SELECT id, user_id, status FROM quizzes WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify(quizIds)) as any[];
  return { own: rows.filter((r) => r.user_id === userId && r.status !== 'deleted').map((r) => r.id), deleted: rows.filter((r) => r.status === 'deleted').map((r) => r.id) };
}

// ---------- Izohlar ----------

export interface Note {
  id: string;
  text: string;
  /** "Foydali" bosganlar */
  votes: number;
  voted: boolean;
  mine: boolean;
  /** Test egasi yozgan */
  byOwner: boolean;
  /** Siz shikoyat qilgansiz */
  reported: boolean;
  /** Shikoyatlar sabab yashirilgan, faqat yozgan odamning o'zi ko'radi */
  hidden: boolean;
}

/** Admin hali ko'rmagan shikoyatlar. Uchtadan boshlab izoh yashirinadi, admin rad etsa o'zi qaytadi */
const COMPLAINTS = "(SELECT COUNT(*) FROM note_reports r WHERE r.note_id = n.id AND r.status = 'pending')";
const HIDDEN = `${COMPLAINTS} >= ${REPORT_HIDE_THRESHOLD}`;

/** Savollarning izohlari, eng foydalisi birinchi. Yozgan odamning ismi berilmaydi: test ommaviy bo'lishi mumkin. */
export function notesOf(userId: string, questionIds: string[], perQuestion = 20): Map<string, { notes: Note[]; total: number }> {
  const rows = getDatabase().prepare(`
    SELECT * FROM (
      SELECT x.*, COUNT(*) OVER (PARTITION BY question_id) AS total,
             ROW_NUMBER() OVER (PARTITION BY question_id ORDER BY hidden, votes DESC, byOwner DESC, seq) AS place
      FROM (
        SELECT n.id, n.question_id, n.text, n.rowid AS seq, n.user_id = ? AS mine, n.user_id = z.user_id AS byOwner,
               (SELECT COUNT(*) FROM note_votes v WHERE v.note_id = n.id) AS votes,
               EXISTS (SELECT 1 FROM note_votes v WHERE v.note_id = n.id AND v.user_id = ?) AS voted,
               EXISTS (SELECT 1 FROM note_reports r WHERE r.note_id = n.id AND r.user_id = ?) AS reported,
               ${HIDDEN} AS hidden
        FROM json_each(?) j CROSS JOIN question_notes n ON n.question_id = j.value
        JOIN questions q ON q.id = n.question_id JOIN quizzes z ON z.id = q.quiz_id
        WHERE n.status = 'visible'
      ) x WHERE hidden = 0 OR mine = 1
    ) WHERE place <= ? OR mine = 1 ORDER BY question_id, place
  `).all(userId, userId, userId, JSON.stringify(questionIds), perQuestion) as any[];
  const out = new Map<string, { notes: Note[]; total: number }>();
  for (const r of rows) {
    if (!out.has(r.question_id)) out.set(r.question_id, { notes: [], total: r.total });
    out.get(r.question_id)!.notes.push({
      id: r.id, text: r.text, votes: r.votes, voted: Boolean(r.voted), mine: Boolean(r.mine), byOwner: Boolean(r.byOwner), reported: Boolean(r.reported), hidden: Boolean(r.hidden),
    });
  }
  return out;
}
export const notesOfOne = (userId: string, questionId: string): Note[] => notesOf(userId, [questionId]).get(questionId)?.notes ?? [];

/** Boshqalarga ko'rinib turgan izoh bormi (AI izohi faqat bunday izoh yo'q savolda beriladi) */
export const hasNote = (questionId: string): boolean =>
  Boolean(getDatabase().prepare(`SELECT 1 FROM question_notes n WHERE n.question_id = ? AND n.status = 'visible' AND NOT (${HIDDEN})`).get(questionId));

/** Izohni yozadi yoki o'zgartiradi. Matn o'zgarsa, eski matnga berilgan "Foydali" belgilari o'chadi. */
export function saveNote(userId: string, questionId: string, text: string): 'ok' | 'removed' {
  return inTransaction(() => {
    const db = getDatabase();
    const old = db.prepare('SELECT id, text, status FROM question_notes WHERE question_id = ? AND user_id = ?').get(questionId, userId) as any;
    if (!old) db.prepare('INSERT INTO question_notes (id, question_id, user_id, text) VALUES (?, ?, ?, ?)').run(generateId(), questionId, userId, text);
    else if (old.status !== 'visible') return 'removed';
    else if (old.text !== text) {
      db.prepare("UPDATE question_notes SET text = ?, updated_at = datetime('now') WHERE id = ?").run(text, old.id);
      db.prepare('DELETE FROM note_votes WHERE note_id = ?').run(old.id);
    }
    return 'ok';
  });
}

/** Admin olib tashlagan izoh qoladi: o'chirib, qaytadan yozib bo'lmasin */
export const deleteNote = (userId: string, questionId: string): boolean =>
  Number(getDatabase().prepare("DELETE FROM question_notes WHERE question_id = ? AND user_id = ? AND status = 'visible'").run(questionId, userId).changes) > 0;

/** Ko'rinib turgan izoh va uning savoli */
export function getNote(noteId: string): { id: string; question_id: string; user_id: string } | null {
  return (getDatabase().prepare(`SELECT n.id, n.question_id, n.user_id FROM question_notes n WHERE n.id = ? AND n.status = 'visible' AND NOT (${HIDDEN})`).get(noteId) as any) || null;
}

/** Bir odam bitta izohga bir marta "Foydali" bosadi, qayta bossa belgi olinadi. Qaytaradi: hozirgi son */
export function voteNote(userId: string, noteId: string, useful: boolean): number {
  const db = getDatabase();
  db.prepare(useful ? 'INSERT OR IGNORE INTO note_votes (note_id, user_id) VALUES (?, ?)' : 'DELETE FROM note_votes WHERE note_id = ? AND user_id = ?').run(noteId, userId);
  return (db.prepare('SELECT COUNT(*) AS c FROM note_votes WHERE note_id = ?').get(noteId) as any).c;
}

/** Shikoyat adminga boradi. Bir odam bitta izohdan bir marta shikoyat qiladi. */
export function reportNote(userId: string, noteId: string, reason: NoteReason): { hidden: boolean; duplicate: boolean } {
  const db = getDatabase();
  const added = Number(db.prepare('INSERT OR IGNORE INTO note_reports (note_id, user_id, reason) VALUES (?, ?, ?)').run(noteId, userId, reason).changes) > 0;
  const { hidden } = db.prepare(`SELECT ${HIDDEN} AS hidden FROM question_notes n WHERE n.id = ?`).get(noteId) as any;
  return { hidden: Boolean(hidden), duplicate: !added };
}

// ---------- "Javob xato" ----------

/** Shuncha odam (egasidan boshqa) belgilasa, egasiga bot yozadi */
export const WRONG_NOTICE_FROM = 3;

export interface WrongMark { /** Testdagi asl tartibda; null — to'g'risi variantlarda yo'q */ option: number | null; status: 'open' | 'kept' | 'fixed' }

/** Shu odamning belgilari, savol raqami bo'yicha */
export function marksOf(userId: string, questionIds: string[]): Map<string, WrongMark> {
  const rows = getDatabase().prepare('SELECT question_id, option_index, status FROM question_reports WHERE user_id = ? AND question_id IN (SELECT value FROM json_each(?))').all(userId, JSON.stringify(questionIds)) as any[];
  return new Map(rows.map((r) => [r.question_id, { option: r.option_index, status: r.status }]));
}

/** kept: egasi savolni ko'rib, javobini qoldirgan. Shu javob haqida qayta belgi qo'yilmaydi. */
export function markWrong(userId: string, q: QuestionRecord, option: number | null): 'ok' | 'kept' {
  const done = getDatabase().prepare(`
    INSERT INTO question_reports (question_id, quiz_id, user_id, option_index) VALUES (?, ?, ?, ?)
    ON CONFLICT(question_id, user_id) DO UPDATE SET option_index = excluded.option_index, notified_at = CASE WHEN status = 'open' THEN notified_at END, status = 'open', created_at = datetime('now')
    WHERE status <> 'kept'
  `).run(String(q.id), q.quiz_id!, userId, option);
  return Number(done.changes) === 1 ? 'ok' : 'kept';
}
export const unmarkWrong = (userId: string, questionId: string): boolean =>
  Number(getDatabase().prepare("DELETE FROM question_reports WHERE question_id = ? AND user_id = ? AND status = 'open'").run(questionId, userId).changes) > 0;

export interface WrongNotice { userId: string; quizId: string; title: string; questions: number }

/**
 * Egasiga aytiladigan testlar: kamida WRONG_NOTICE_FROM kishi javobini xato degan, hali aytilmagan savoli borlari.
 * Bitta testga kuniga bitta xabar, savollari birga. Qaytgan savollar aytildi deb belgilanadi: ikki marta xabar ketmaydi.
 */
export function takeWrongNotices(now = Date.now()): WrongNotice[] {
  return inTransaction(() => {
    const db = getDatabase();
    const rows = db.prepare(`
      SELECT w.question_id, w.quiz_id, z.user_id, z.title
      FROM question_reports w JOIN quizzes z ON z.id = w.quiz_id AND COALESCE(z.status, '') <> 'deleted' JOIN users u ON u.id = z.user_id
      WHERE w.status = 'open' AND w.user_id <> z.user_id AND u.id NOT GLOB '*[^0-9]*' AND COALESCE(u.is_banned, 0) = 0 AND u.bot_blocked_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM question_reports d WHERE d.quiz_id = w.quiz_id AND d.notified_at > ?)
      GROUP BY w.question_id HAVING COUNT(*) >= ${WRONG_NOTICE_FROM} AND MAX(w.notified_at) IS NULL
    `).all(now - DAY_MS) as any[];
    const told = db.prepare("UPDATE question_reports SET notified_at = ? WHERE question_id = ? AND status = 'open'");
    const byQuiz = new Map<string, WrongNotice>();
    for (const r of rows) {
      told.run(now, r.question_id);
      const n = byQuiz.get(r.quiz_id) ?? { userId: r.user_id, quizId: r.quiz_id, title: r.title, questions: 0 };
      byQuiz.set(r.quiz_id, { ...n, questions: n.questions + 1 });
    }
    return [...byQuiz.values()];
  });
}

// ---------- Admin navbati ----------

export interface ReportedNote { noteId: string; text: string; question: string; quizId: string; quizTitle: string; authorId: string; authorName: string | null; reasons: NoteReason[]; people: number; hidden: boolean; at: string }

/** Shikoyat tushgan, admin hali ko'rmagan izohlar */
export function getReportedNotes(limit = 50): ReportedNote[] {
  const rows = getDatabase().prepare(`
    SELECT n.id AS noteId, n.text, q.question_text AS question, z.id AS quizId, z.title AS quizTitle, n.user_id AS authorId, u.first_name AS authorName,
           (SELECT json_group_array(DISTINCT r.reason) FROM note_reports r WHERE r.note_id = n.id AND r.status = 'pending') AS reasons,
           ${COMPLAINTS} AS people, ${HIDDEN} AS hidden, (SELECT MAX(r.created_at) FROM note_reports r WHERE r.note_id = n.id AND r.status = 'pending') AS at
    FROM question_notes n JOIN questions q ON q.id = n.question_id JOIN quizzes z ON z.id = q.quiz_id LEFT JOIN users u ON u.id = n.user_id
    WHERE n.id IN (SELECT note_id FROM note_reports WHERE status = 'pending') ORDER BY people DESC, at DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map((r) => ({ ...r, reasons: JSON.parse(r.reasons), hidden: Boolean(r.hidden) }));
}

/** dismiss: izoh joyida qoladi (yashiringan bo'lsa, qaytadi). delete: izoh olib tashlanadi, muallifi shu savolga qayta yoza olmaydi. */
export function resolveNote(noteId: string, action: 'dismiss' | 'delete', adminId: string): boolean {
  return inTransaction(() => {
    const db = getDatabase();
    const note = db.prepare('SELECT text FROM question_notes WHERE id = ?').get(noteId) as any;
    if (!note) return false;
    db.prepare("UPDATE note_reports SET status = 'resolved' WHERE note_id = ? AND status = 'pending'").run(noteId);
    if (action === 'delete') db.prepare("UPDATE question_notes SET status = 'removed' WHERE id = ?").run(noteId);
    addAuditLog(adminId, `resolve_note_${action}`, 'question_note', noteId, { text: note.text });
    return true;
  });
}
