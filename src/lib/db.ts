import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import type { OrderItem, QuestionOrder } from './question-order.ts';
import { activateSubscription, cancelSubscription, getSubscriptionStatus, getEffectiveEntitlements, inTransaction } from './entitlements.ts';
import { PRICING_PLANS } from './plan-defaults.ts';
import { runMigrations } from './migrations.ts';
import { openMistakesByQuiz, VISIBLE } from './mistakes.ts';
import { track } from './events.ts';
import { reportError } from './error-report.ts';
import { listExams, solvedDays } from './planner.ts';
import { getPlan, sealedDays } from './progress.ts';
import { addDays, daysBetween, monday, SQL_TASHKENT, tashkentDay } from '../../shared/tashkent.ts';
import { underOne } from '../../shared/percent.ts';
import { countReasons, isMediaReason, type ReviewCounts, type ReviewReason } from '../../shared/draft.ts';
import { withoutRange, type ExamSetup } from '../../shared/exam.ts';
import type { Drill } from '../../shared/progress.ts';
import { markedText, type Img, type WithImages } from '../../shared/media.ts';
import { hold } from './media.ts';

const require = createRequire(import.meta.url);

export interface UserRecord {
  id: string;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  role?: 'student' | 'teacher' | 'admin' | 'superadmin';
  subscription_plan?: 'free' | 'start' | 'pro' | 'master';
  subscription_expires_at?: number; // ms timestamp
  ai_tests_today?: number;
  last_ai_date?: string;
  streak_days?: number;
  streak_updated_on?: string; // YYYY-MM-DD
  /** Oxirgi dam olish kuni: shu kuni yechilmagan, lekin hisob uzilmagan */
  rest_day?: string | null;
  xp?: number;
  is_banned?: number;
  ban_reason?: string | null;
  created_at?: string;
}

export type PaymentMethod = 'click' | 'payme' | 'telegram' | 'stars' | 'manual' | 'demo';
export interface OrderRecord {
  id: string;
  user_id: string;
  plan: 'start' | 'pro' | 'master';
  amount: number;
  status: 'pending' | 'pending_review' | 'completed' | 'cancelled' | 'refunded';
  payment_method: PaymentMethod;
  /** Stars narxi so'ralgan bo'lsa. amount bu holda ham so'mda qoladi */
  stars_amount?: number | null;
  proof_image?: string;
  admin_note?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  created_at: string;
  completed_at?: string;
}

export interface PaymeTxRecord {
  id: string;
  order_id: string;
  state: number; // 1 = created, 2 = performed, -1 = cancelled after created, -2 = cancelled after performed
  amount: number; // tiyin (1 sum = 100 tiyin)
  create_time: number;
  perform_time: number;
  cancel_time: number;
  reason?: number;
  created_at?: string;
}

export interface ClickTxRecord {
  click_trans_id: string;
  service_id: number;
  click_paydoc_id?: string;
  merchant_trans_id: string;
  amount: number;
  action: number;
  error: number;
  error_note?: string;
  sign_time: string;
  status: 'prepare' | 'complete' | 'cancelled';
  created_at?: string;
}

export interface AuthTokenRecord {
  token: string;
  user_id?: string;
  status: 'pending' | 'authorized' | 'rejected' | 'consumed' | 'expired';
  user_data?: any;
  created_at: number;
  expires_at: number;
}

export interface QuestionRecord extends WithImages {
  id?: string;
  quiz_id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
  order_num?: number;
  /** Fayldan to'liq o'qilmagan (javobi noaniq, rasm yoki formulasi bor): egasi tekshirguncha urinishga kirmaydi */
  needsReview?: boolean;
  reviewReason?: ReviewReason | null;
  sourceText?: string | null;
}

export interface QuizRecord {
  id: string;
  user_id: string;
  title: string;
  subject?: string;
  source_type?: 'hemis' | 'gemini' | 'manual';
  total_questions?: number;
  time_limit_minutes?: number; // 0 = cheklovsiz
  is_public?: number; // 1 = public, 0 = private
  slug?: string;
  visibility?: 'public' | 'unlisted' | 'private';
  status?: 'draft' | 'published' | 'active' | 'hidden_by_admin' | 'deleted';
  category?: string;
  views_count?: number;
  forked_from?: string;
  is_featured?: number;
  questions?: QuestionRecord[];
  /** Javobi hali belgilanmagan savollar soni (faqat egasiga ko'rsatiladi) */
  review_count?: number;
  /** Yechganlar "Javob xato" degan savollar soni. Faqat o'z testlari ro'yxatida */
  reported_count?: number;
  author_name?: string;
  created_at?: string;
  /** Chipta raqami: egasining nechanchi testi */
  ticket_no?: number;
  /** Bitta fayldan chiqqan qismlarda bir xil */
  bundle_id?: string | null;
  /** Saqlashga joy yetmagan test shu vaqtda o'chadi (ms). Bo'sh: saqlangan */
  expires_at?: number | null;
  /** Qaysi OTM va fanniki (egasi ixtiyoriy belgilaydi): `universities` va `subjects` dagi slug */
  university?: string | null;
  subject_slug?: string | null;
  /** Fayl izi: bitta fayldan ochilgan testlarda bir xil (lib/file-mark.ts) */
  file_mark?: string | null;
}

export interface AttemptRecord {
  id: string;
  user_id: string;
  quiz_id: string;
  mode?: 'study' | 'exam' | 'retry_wrong';
  /**
   * 'mistakes' — savollar bir nechta testdan olingan (barcha xatolarni birga yechish). quiz_id bunda birinchi savolniki.
   * 'bundle' — bir nechta testdan birga tuzilgan imtihon (bitta faylning qismlari yoki o'zi tanlaganlari). quiz_id birinchi testniki.
   * 'bot' — Telegram quizi (bot/chat-solve.ts). Saytdagi imtihon o'rnida davom ettirilmaydi va test natijasi deb ko'rsatilmaydi.
   */
  scope?: 'quiz' | 'mistakes' | 'bundle' | 'bot';
  status?: 'in_progress' | 'completed' | 'expired';
  started_at?: string;
  deadline_at?: string;
  completed_at?: string;
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds: number;
  answers_given: (number | null)[];
  question_order?: QuestionOrder;
  wrong_questions?: any[];
  quiz_title?: string;
  /** To'liq imtihon emas: reytingga kirmaydi */
  partial?: true;
  /** Boshlashda tanlangan sozlama. title: faqat 'bundle' da */
  setup?: ExamSetup & { title?: string };
  /** Guruh xonasi uchun boshlangan */
  room_id?: string;
}

let dbInstance: any = null;

export function getDatabase() {
  return dbInstance;
}

export function generateId(): string {
  return crypto.randomUUID();
}

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
const SQLITE_DB_FILE = path.join(DATA_DIR, 'quizgen.db');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// Database inicializatsiyasi (SQLite + versiyalangan migratsiyalar). JSON fallback yo'q: baza ochilmasa server ishga tushmaydi.
export function initDatabase() {
  if (dbInstance) return dbInstance;
  ensureDataDir();

  const { DatabaseSync } = require('node:sqlite');
  dbInstance = new DatabaseSync(SQLITE_DB_FILE);

  // WAL rejimi, tashqi kalitlar va busy_timeout
  dbInstance.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);

  const { applied } = runMigrations(dbInstance);
  if (applied.length) console.log(`Migratsiyalar qo'llandi: ${applied.join(', ')}`);
  console.log("SQLite ma'lumotlar bazasi muvaffaqiyatli ulandi: " + SQLITE_DB_FILE);
  return dbInstance;
}

/** F0.6 — /api/health uchun: baza javob beradimi */
export function pingDatabase(): boolean {
  try {
    return Boolean(dbInstance && dbInstance.prepare('SELECT 1 AS ok').get()?.ok === 1);
  } catch {
    return false;
  }
}

/** F0.8 — Graceful shutdown: WAL'ni asosiy faylga yozib, ulanishni yopadi. */
export function closeDatabase(): void {
  if (!dbInstance) return;
  try { dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* band bo'lsa ham yopamiz */ }
  dbInstance.close();
  dbInstance = null;
}

// 1. FOYDALANUVCHILAR (Users)
export function upsertUser(user: UserRecord): UserRecord {

  const stmt = dbInstance.prepare(`
    INSERT INTO users (id, first_name, last_name, username, photo_url, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      username = excluded.username,
      photo_url = excluded.photo_url
  `);
  stmt.run(
    user.id,
    user.first_name,
    user.last_name || null,
    user.username || null,
    user.photo_url || null,
    user.role || 'student'
  );

  return getUser(user.id) || user;
}

export function getUser(id: string): UserRecord | null {
  const row = dbInstance.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return (row as UserRecord) || null;
}

export function generateSlug(title: string, id: string = crypto.randomUUID()): string {
  const cleanTitle = (title || 'test')
    .toLowerCase()
    .replace(/['`ʻʼ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 50);
  const shortId = (id || generateId()).substring(0, 6);
  return `${cleanTitle || 'test'}-${shortId}`;
}

// 2. TESTLAR (Quizzes)
function mapQuestion(r: any): QuestionRecord {
  return {
    id: r.id,
    quiz_id: r.quiz_id,
    question: r.question_text,
    options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options,
    correctAnswer: r.correct_answer,
    explanation: r.explanation,
    order_num: r.order_num
  };
}

/** Savollarga rasmlarini qo'shadi. Rasmi yo'q savolda yangi maydon ham bo'lmaydi. */
function withImages<T extends QuestionRecord>(questions: T[]): T[] {
  const rows = dbInstance.prepare(`
    SELECT m.question_id AS id, m.slot, m.file, f.width AS w, f.height AS h
    FROM json_each(?) j CROSS JOIN question_media m ON m.question_id = j.value JOIN media_files f ON f.file = m.file ORDER BY m.id
  `).all(JSON.stringify(questions.map((q) => q.id))) as any[];
  if (!rows.length) return questions;
  const byQuestion = new Map<string, any[]>();
  for (const r of rows) byQuestion.set(r.id, [...(byQuestion.get(r.id) || []), r]);
  return questions.map((q) => {
    const own = byQuestion.get(q.id!);
    if (!own) return q;
    const at = (slot: string): Img[] => own.filter((r) => r.slot === slot).map(({ file, w, h }) => ({ file, w, h }));
    const images = at(QUESTION_SLOT);
    const optionImages = q.options.map((_, i) => at(String(i)));
    return { ...q, ...(images.length && { images }), ...(optionImages.some((list) => list.length) && { optionImages }) };
  });
}
const QUESTION_SLOT = 'question';

/** Savolning rasmlarini yozadi. Ro'yxatda yo'q (o'chib ketgan) fayl qo'shilmaydi */
function writeImages(questionId: string, { images = [], optionImages = [] }: WithImages): void {
  const insert = dbInstance.prepare('INSERT INTO question_media (question_id, slot, file) SELECT ?, ?, file FROM media_files WHERE file = ?');
  for (const im of images) insert.run(questionId, QUESTION_SLOT, im.file);
  optionImages.forEach((list, i) => list.forEach((im) => insert.run(questionId, String(i), im.file)));
}
/** Rasm turgan joyda matnda ham belgi bo'ladi */
const textsOf = (q: QuestionRecord): [question: string, options: string] =>
  [markedText(q.question, q.images), JSON.stringify((q.options || []).map((o, i) => markedText(o, q.optionImages?.[i])))];

/** Yechiladigan savollar. Javobi noaniq savollar bu yerga hech qachon tushmaydi (urinish, eksport, kartochka, nusxa). */
function answerableQuestions(quizId: string): QuestionRecord[] {
  const rows = dbInstance.prepare('SELECT * FROM questions WHERE quiz_id = ? AND COALESCE(needs_review, 0) = 0 ORDER BY order_num ASC, rowid ASC').all(quizId) as any[];
  return withImages(rows.map(mapQuestion));
}

export function setQuizVisibility(quizId: string, visibility: 'public' | 'unlisted' | 'private'): void {
  dbInstance.prepare('UPDATE quizzes SET visibility = ?, is_public = ? WHERE id = ?').run(visibility, visibility === 'public' ? 1 : 0, quizId);
}

export function countReviewQuestions(quizId: string): number {
  return (dbInstance.prepare('SELECT COUNT(*) AS c FROM questions WHERE quiz_id = ? AND needs_review = 1').get(quizId) as any).c || 0;
}

/** Tekshirishni kutayotgan savollar sababi bo'yicha (bitta fayldan chiqqan testlar uchun birga) */
export function getReviewCounts(quizIds: string[]): ReviewCounts {
  return countReasons(dbInstance.prepare(`
    SELECT 1 AS needsReview, review_reason AS reviewReason FROM questions WHERE quiz_id IN (SELECT value FROM json_each(?)) AND needs_review = 1
  `).all(JSON.stringify(quizIds)) as any[]);
}

/** needs_review: 0 testda, 1 egasini kutmoqda, 2 egasi testdan olib tashlagan (qaytarishi mumkin) */
const REMOVED = 2;

/**
 * O'qishda noaniq chiqqan savollar, egasi javobini belgilaganlari ham (needsReview = false). Faqat test egasiga beriladi.
 * position — savolning fayldagi o'rni (1 dan), total — testdagi hamma savollar.
 */
export function getReviewQuestions(quizId: string): (QuestionRecord & { position: number; total: number; removed: boolean })[] {
  const rows = dbInstance.prepare(`
    SELECT * FROM (
      SELECT q.*, ROW_NUMBER() OVER (ORDER BY q.order_num, q.rowid) AS position, COUNT(*) OVER () AS total
      FROM questions q WHERE q.quiz_id = ?
    ) WHERE review_reason IS NOT NULL OR needs_review = 1 ORDER BY position
  `).all(quizId) as any[];
  return withImages(rows.map((r) => ({
    ...mapQuestion(r), needsReview: r.needs_review === 1, removed: r.needs_review === REMOVED, reviewReason: r.review_reason || 'none', sourceText: r.source_text, position: r.position, total: r.total,
  })));
}

/**
 * Yechganlar "Javob xato" degan savollar, egasi hali ko'rmaganlari (v6/F3.1). Eng ko'p odam belgilagani birinchi.
 * suggested[k] — k-variantni to'g'ri deganlar soni, none — "to'g'risi variantlarda yo'q" deganlar.
 */
export function getReportedQuestions(quizId: string): (QuestionRecord & { position: number; suggested: number[]; none: number; people: number })[] {
  const marks = dbInstance.prepare("SELECT question_id, option_index FROM question_reports WHERE quiz_id = ? AND status = 'open'").all(quizId) as { question_id: string; option_index: number | null }[];
  if (!marks.length) return [];
  const rows = dbInstance.prepare(`
    SELECT * FROM (SELECT q.*, ROW_NUMBER() OVER (ORDER BY q.order_num, q.rowid) AS position FROM questions q WHERE q.quiz_id = ?)
    WHERE id IN (SELECT value FROM json_each(?)) AND COALESCE(needs_review, 0) = 0
  `).all(quizId, JSON.stringify([...new Set(marks.map((m) => m.question_id))])) as any[];
  return withImages(rows.map((r) => {
    const own = marks.filter((m) => m.question_id === r.id);
    const q = mapQuestion(r);
    return { ...q, position: r.position, suggested: q.options.map((_, k) => own.filter((m) => m.option_index === k).length), none: own.filter((m) => m.option_index === null).length, people: own.length };
  })).sort((a, b) => b.people - a.people || a.position - b.position);
}
/** "Javob xato" belgilarini yopadi. changed: javob yoki variantlar o'zgardi, eski belgilar endi boshqa narsa haqida */
const closeReports = (questionId: string, changed: boolean) =>
  dbInstance.prepare(`UPDATE question_reports SET status = ? WHERE question_id = ?${changed ? '' : " AND status = 'open'"}`).run(changed ? 'fixed' : 'kept', questionId);
/** Egasini kutayotgan "Javob xato" savollari soni (q — quizzes) */
const REPORTED_COUNT = "(SELECT COUNT(DISTINCT w.question_id) FROM question_reports w WHERE w.quiz_id = q.id AND w.status = 'open')";

/**
 * Egasi savolning javobini belgilaydi. Faqat o'qishda noaniq deb topilgan (review_reason bor) yoki yechganlar "Javob xato" degan
 * savollar uchun: qolganlarini o'zgartirish Muharrir huquqini talab qiladi. Xato bosilsa, qayta belgilash mumkin.
 * Avvalgi javobning o'zi yuborilsa, "Javob xato" belgilari ko'rib chiqilgan bo'ladi.
 */
export function setReviewAnswer(quizId: string, questionId: string, correctAnswer: number): 'ok' | 'not_found' | 'bad_option' {
  const row = dbInstance.prepare(`
    SELECT options, correct_answer FROM questions q WHERE id = ? AND quiz_id = ? AND (review_reason IS NOT NULL OR EXISTS (SELECT 1 FROM question_reports r WHERE r.question_id = q.id))
  `).get(questionId, quizId) as any;
  if (!row) return 'not_found';
  if (!Number.isInteger(correctAnswer) || correctAnswer < 0 || correctAnswer >= JSON.parse(row.options).length) return 'bad_option';
  dbInstance.prepare('UPDATE questions SET correct_answer = ?, needs_review = 0 WHERE id = ?').run(correctAnswer, questionId);
  closeReports(questionId, row.correct_answer !== correctAnswer);
  recountQuestions(quizId);
  return 'ok';
}
const recountQuestions = (quizId: string) =>
  dbInstance.prepare('UPDATE quizzes SET total_questions = (SELECT COUNT(*) FROM questions WHERE quiz_id = ? AND COALESCE(needs_review, 0) = 0) WHERE id = ?').run(quizId, quizId);

/**
 * Rasmi yoki formulasi o'tmagan savolni testdan olib tashlaydi (removed = false: qaytaradi, savol yana egasini kutadi).
 * Savol bazada qoladi. Test yechilgan bo'lsa, unga kirib bo'lgan savolga tegilmaydi: natijalar shunga bog'langan.
 */
export function setReviewRemoved(quizId: string, questionId: string, removed: boolean): 'ok' | 'not_found' | 'in_use' {
  const row = dbInstance.prepare("SELECT needs_review FROM questions WHERE id = ? AND quiz_id = ? AND review_reason IN ('image', 'formula')").get(questionId, quizId) as any;
  if (!row) return 'not_found';
  if (removed && !row.needs_review && isSolved(quizId)) return 'in_use';
  if (removed || row.needs_review === REMOVED) dbInstance.prepare('UPDATE questions SET needs_review = ? WHERE id = ?').run(removed ? REMOVED : 1, questionId);
  recountQuestions(quizId);
  return 'ok';
}

/** Test va savollari bitta tranzaksiyada: chala test qolmaydi, mingta savol ham serverni to'xtatib turmaydi (har qatorga alohida commit sekin). */
export function createQuiz(quiz: QuizRecord, questions: QuestionRecord[]): QuizRecord {
  return inTransaction(() => writeQuiz(quiz, questions));
}

function writeQuiz(quiz: QuizRecord, questions: QuestionRecord[]): QuizRecord {
  const quizId = quiz.id || generateId();
  const now = new Date().toISOString();
  const slug = quiz.slug || generateSlug(quiz.title, quizId);
  const category = quiz.category || quiz.subject || 'Umumiy';
  const visibility = quiz.visibility || (quiz.is_public === 0 ? 'private' : 'public');


  const insertQuiz = dbInstance.prepare(`
    INSERT INTO quizzes (
      id, user_id, title, subject, source_type, total_questions, time_limit_minutes,
      is_public, slug, visibility, status, category, views_count, is_featured, forked_from, bundle_id, expires_at,
      university, subject_slug, file_mark, created_at, ticket_no
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'),
      (SELECT COALESCE(MAX(ticket_no), 0) + 1 FROM quizzes WHERE user_id = ?))
  `);
  insertQuiz.run(
    quizId,
    quiz.user_id,
    quiz.title,
    quiz.subject || 'Umumiy',
    quiz.source_type || 'hemis',
    questions.filter((q) => !q.needsReview).length,
    quiz.time_limit_minutes || 0,
    quiz.is_public !== undefined ? quiz.is_public : 1,
    slug,
    visibility,
    quiz.status || 'published',
    category,
    quiz.views_count || 0,
    quiz.is_featured || 0,
    quiz.forked_from || null,
    quiz.bundle_id || null,
    quiz.expires_at || null,
    quiz.university || null,
    quiz.subject_slug || null,
    quiz.file_mark || null,
    quiz.user_id
  );

  const insertQuestion = dbInstance.prepare(`
    INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, explanation, order_num, needs_review, review_reason, source_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  questions.forEach((q, idx) => {
    const qId = `${quizId}_q${idx + 1}_${generateId().substring(0, 6)}`;
    insertQuestion.run(
      qId,
      quizId,
      ...textsOf({ ...q, question: q.question || (q as any).question_text || '' }),
      // Rasm yoki formula sabab to'xtagan savolda javob ma'lum bo'lishi mumkin, qolganlarida taxmin saqlanmaydi
      q.needsReview && !isMediaReason(q.reviewReason) ? -1 : q.correctAnswer !== undefined ? q.correctAnswer : ((q as any).correct_answer ?? 0),
      q.explanation || null,
      idx,
      q.needsReview ? 1 : 0,
      q.needsReview ? q.reviewReason || 'none' : null,
      q.needsReview ? q.sourceText || null : null
    );
    writeImages(qId, q);
  });

  return getQuiz(quizId) || quiz;
}

/** Egasi o'chirgan, lekin natijalari saqlanib qolgan test (deleteQuiz) hech qayerda ko'rinmaydi. */
const NOT_DELETED = "COALESCE(status, '') <> 'deleted'";
const QUIZ_NOT_DELETED = "COALESCE(q.status, '') <> 'deleted'"; // boshqa jadval bilan birga so'ralganda

export function getQuiz(id: string): QuizRecord | null {
  const quiz = dbInstance.prepare(`SELECT * FROM quizzes WHERE id = ? AND ${NOT_DELETED}`).get(id) as QuizRecord;
  if (!quiz) return null;

  return { ...quiz, questions: answerableQuestions(id), review_count: countReviewQuestions(id) };
}

export const MISTAKES_TITLE = 'Xatolarim';

/**
 * Urinishning testi: savollarni ko'rsatish, baholash va natija uchun YAGONA joy.
 * Aralash urinishda ('mistakes', 'bundle') savollar ID bo'yicha turli testlardan yig'iladi. O'chirilgan testning eski natijasi ham ochilaveradi.
 */
export function getAttemptQuiz(attempt: Pick<AttemptRecord, 'quiz_id' | 'user_id' | 'scope' | 'question_order' | 'setup'>): QuizRecord | null {
  if (attempt.scope !== 'mistakes' && attempt.scope !== 'bundle') {
    const quiz = dbInstance.prepare('SELECT * FROM quizzes WHERE id = ?').get(attempt.quiz_id) as QuizRecord;
    return quiz ? { ...quiz, questions: answerableQuestions(quiz.id) } : null;
  }
  const ids = (attempt.question_order || []).map((o) => (typeof o === 'number' ? '' : o.id));
  const rows = dbInstance.prepare(`
    SELECT * FROM questions WHERE id IN (SELECT value FROM json_each(?)) AND COALESCE(needs_review, 0) = 0
  `).all(JSON.stringify(ids)) as any[];
  const title = attempt.scope === 'bundle' ? attempt.setup?.title || 'Test' : MISTAKES_TITLE;
  return { id: attempt.quiz_id, user_id: attempt.user_id, title, time_limit_minutes: 0, total_questions: rows.length, questions: withImages(rows.map(mapQuestion)) };
}

/** Bitta yechiladigan savol, testining egasi va holati bilan */
export function getQuestion(id: string): (QuestionRecord & { owner_id: string; quiz_status: string | null }) | null {
  const row = dbInstance.prepare(`
    SELECT q.*, z.user_id AS owner_id, z.status AS quiz_status FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE q.id = ? AND COALESCE(q.needs_review, 0) = 0
  `).get(id) as any;
  return row ? { ...withImages([mapQuestion(row)])[0], owner_id: row.owner_id, quiz_status: row.quiz_status } : null;
}

// Testdagi savollarni alohida olish (quiz bilan birgalikda emas)
export function getQuizQuestions(quizId: string): QuestionRecord[] {
  return answerableQuestions(quizId);
}

/** Bir nechta testning yechiladigan savollari, faqat raqami: testlar berilgan tartibda, ichida fayldagi tartibda */
export function listQuestionIds(quizIds: string[]): { id: string; quiz_id: string }[] {
  return dbInstance.prepare(`
    SELECT x.id, x.quiz_id FROM json_each(?) j JOIN questions x ON x.quiz_id = j.value AND COALESCE(x.needs_review, 0) = 0
    ORDER BY j.key, x.order_num, x.rowid
  `).all(JSON.stringify(quizIds)) as any[];
}

export function getUserQuizzes(userId: string): QuizRecord[] {

  return dbInstance.prepare(`
    SELECT q.*, (SELECT COUNT(*) FROM questions x WHERE x.quiz_id = q.id AND x.needs_review = 1) AS review_count, ${REPORTED_COUNT} AS reported_count
    FROM quizzes q WHERE q.user_id = ? AND ${NOT_DELETED} ORDER BY q.created_at DESC, q.rowid DESC
  `).all(userId) as QuizRecord[];
}

export function getPublicQuizzes(limit = 20): QuizRecord[] {

  const rows = dbInstance.prepare("SELECT * FROM quizzes WHERE visibility = 'public' AND (status IS NULL OR status IN ('published','active')) ORDER BY created_at DESC LIMIT ?").all(limit) as QuizRecord[];
  return rows;
}

/** Sahifa sarlavhasi uchun (savollarsiz). Ko'rishlar soni oshmaydi: buni odam emas, havola boti so'raydi. */
export function getQuizCard(slugOrId: string): QuizRecord | null {
  return (dbInstance.prepare(
    `SELECT id, user_id, title, category, total_questions, time_limit_minutes, visibility, is_public, status, slug, bundle_id FROM quizzes WHERE (slug = ? OR id = ?) AND ${NOT_DELETED}`
  ).get(slugOrId, slugOrId) as QuizRecord) || null;
}

/** sitemap.xml uchun: faqat kutubxonada ko'rinadigan testlar. */
export function getPublicQuizLinks(limit: number): Pick<QuizRecord, 'id' | 'slug' | 'created_at'>[] {
  const { cte, values } = publicQuizzes({});
  return dbInstance.prepare(`${cte} SELECT q.id, q.slug, q.created_at FROM shown JOIN quizzes q ON q.id = shown.id ORDER BY q.created_at DESC LIMIT ?`).all(...values, limit) as any[];
}

/**
 * Muharrirdan saqlash. Hammasi bitta tranzaksiyada: xato chiqsa, eski savollar joyida qoladi.
 * Savol ID si o'zgarmaydi (natijalar, xatolar va kartochkalar shunga bog'langan). Shu testda yo'q ID yangi savol deb olinadi.
 * Javobi noaniq savollar muharrirda ko'rinmaydi: ularga tegilmaydi va fayldagi o'rnida qoladi.
 * Savolda `images` va `optionImages` berilmagan bo'lsa, rasmlari joyida qoladi.
 */
export function updateQuiz(id: string, quizData: Partial<QuizRecord>, questions?: QuestionRecord[]): QuizRecord | null {
  const quizOwner = (dbInstance.prepare(`SELECT user_id FROM quizzes WHERE id = ? AND ${NOT_DELETED}`).get(id) as any)?.user_id;
  if (!quizOwner) return null;
  const isPublic = quizData.is_public ?? null;
  dbInstance.exec('BEGIN IMMEDIATE');
  try {
    dbInstance.prepare(`
      UPDATE quizzes SET
        title = COALESCE(?, title),
        subject = COALESCE(?, subject),
        time_limit_minutes = COALESCE(?, time_limit_minutes),
        is_public = COALESCE(?, is_public),
        visibility = CASE WHEN ? IS NULL THEN visibility WHEN ? = 1 THEN 'public' ELSE 'private' END
      WHERE id = ?
    `).run(quizData.title || null, quizData.subject || null, quizData.time_limit_minutes ?? null, isPublic, isPublic, isPublic, id);

    if (questions) {
      const rows = dbInstance.prepare('SELECT id, needs_review, question_text, options, correct_answer FROM questions WHERE quiz_id = ? ORDER BY order_num ASC, rowid ASC').all(id) as any[];
      const was = new Map<string, any>(rows.map((r) => [r.id, r]));
      const old = new Set<string>(rows.filter((r) => !r.needs_review).map((r) => r.id));
      const update = dbInstance.prepare('UPDATE questions SET question_text = ?, options = ?, correct_answer = ?, explanation = ? WHERE id = ?');
      const insert = dbInstance.prepare('INSERT INTO questions (question_text, options, correct_answer, explanation, id, quiz_id) VALUES (?, ?, ?, ?, ?, ?)');
      const before = dbInstance.prepare(`SELECT DISTINCT file FROM question_media WHERE question_id IN (SELECT id FROM questions WHERE quiz_id = ?)`).all(id) as any[];
      // Olib tashlangan rasm darhol o'chmaydi: egasi "Qaytarish" ni bosishi mumkin
      if (before.length) hold(before.map((r) => r.file), quizOwner);
      const dropImages = dbInstance.prepare('DELETE FROM question_media WHERE question_id = ?');
      let same = 0;
      const order = questions.map((q) => {
        const values = [...textsOf(q), q.correctAnswer, q.explanation || null];
        const known = Boolean(q.id && old.delete(q.id));
        if (known && was.get(q.id).question_text === values[0]) same++;
        const questionId = known ? q.id! : `${id}_${generateId()}`;
        (known ? update.run(...values, questionId) : insert.run(...values, questionId, id));
        if (known && (was.get(questionId).options !== values[1] || was.get(questionId).correct_answer !== q.correctAnswer)) closeReports(questionId, true);
        if (q.images || q.optionImages) {
          if (known) dropImages.run(questionId);
          writeImages(questionId, q);
        }
        return questionId;
      });
      const drop = dbInstance.prepare('DELETE FROM questions WHERE id = ?');
      for (const gone of old) drop.run(gone);
      rows.forEach((r, i) => { if (r.needs_review) order.splice(i, 0, r.id); });
      const place = dbInstance.prepare('UPDATE questions SET order_num = ? WHERE id = ?');
      order.forEach((questionId, i) => place.run(i, questionId));
      dbInstance.prepare('UPDATE quizzes SET total_questions = ? WHERE id = ?').run(questions.length, id);
      // Bir-ikki savoli tuzatilgan test o'sha faylniki bo'lib qoladi, yarmidan ko'pi almashgani esa boshqa test
      if (same * 2 < Math.max(questions.length, rows.length)) dbInstance.prepare('UPDATE quizzes SET file_mark = NULL WHERE id = ?').run(id);
    }
    dbInstance.exec('COMMIT');
  } catch (e) {
    dbInstance.exec('ROLLBACK');
    throw e;
  }
  return getQuiz(id);
}

/**
 * Testni o'chirish. Hech kim yechmagan bo'lsa bazadan ham o'chadi. Yechilgan bo'lsa yashiriladi: natijalar (balki boshqalarniki ham)
 * tarixda ochilishi kerak, savollarsiz esa ularni ko'rsatib bo'lmaydi.
 */
export function deleteQuiz(id: string, userId: string): boolean {
  const own = dbInstance.prepare(`SELECT 1 FROM quizzes WHERE id = ? AND user_id = ? AND ${NOT_DELETED}`).get(id, userId);
  return Boolean(own) && removeQuiz(id);
}

/** Shu test bilan bitta fayldan chiqqan hamma qismlar, fayldagi tartibda. Bo'linmagan testda faqat o'zi. */
export function fileParts(quiz: Pick<QuizRecord, 'id' | 'user_id' | 'bundle_id'>): QuizRecord[] {
  // Birinchi qism eng oxirida yozilgan (publish), shuning uchun chipta raqami eng kattasi
  return dbInstance.prepare(`
    SELECT * FROM quizzes WHERE user_id = ? AND (id = ? OR bundle_id = ?) AND ${NOT_DELETED} ORDER BY ticket_no DESC, rowid DESC
  `).all(quiz.user_id, quiz.id, quiz.bundle_id ?? null) as QuizRecord[];
}

/** Faylning hamma qismini o'chiradi. O'chganlarining raqami qaytadi. */
export function deleteQuizFile(quiz: QuizRecord, userId: string): string[] {
  return inTransaction(() => fileParts(quiz).map((p) => p.id).filter((id) => deleteQuiz(id, userId)));
}

/** Shu test savollari kirgan birga yechilgan imtihon (quiz_id unda birinchi testniki) */
const IN_BUNDLE = "a.scope = 'bundle' AND EXISTS (SELECT 1 FROM json_each(a.setup, '$.quizIds') j WHERE j.value = q.id)";
/** Testda natija bor: savollari bazadan o'chsa, o'sha natijalar ochilmay qoladi */
const isSolved = (id: string) => Boolean(dbInstance.prepare(`
  SELECT 1 FROM quizzes q WHERE q.id = ? AND (EXISTS (SELECT 1 FROM attempts a WHERE a.quiz_id = q.id) OR EXISTS (SELECT 1 FROM attempts a WHERE ${IN_BUNDLE}))
`).get(id));

function removeQuiz(id: string): boolean {
  return inTransaction(() => {
    dbInstance.prepare("DELETE FROM attempts WHERE quiz_id = ? AND status = 'in_progress'").run(id);
    if (!isSolved(id)) {
      return dbInstance.prepare('DELETE FROM quizzes WHERE id = ?').run(id).changes > 0;
    }
    for (const t of ['library', 'user_mistakes']) dbInstance.prepare(`DELETE FROM ${t} WHERE quiz_id = ?`).run(id);
    return dbInstance.prepare("UPDATE quizzes SET status = 'deleted', visibility = 'private', is_public = 0, is_featured = 0 WHERE id = ?").run(id).changes > 0;
  });
}

// ---------- Saqlash joyi (v6/F1.4) ----------

/** Joy bo'lmaganda test shuncha vaqt turadi: yechib, natijasini ko'rib olishga yetadi */
export const TEMPORARY_MS = 24 * 3600_000;
const FILE = 'COALESCE(bundle_id, id)';

/**
 * Tarif limiti shu son bilan solishtiriladi: test emas, FAYL sanaladi. Katta fayldan chiqqan qismlar bitta hisoblanadi.
 * temporary: vaqtincha turganlari (ular saqlanganlar qatoriga kirmaydi).
 */
export function countUserFiles(userId: string, temporary = false): number {
  return Number((dbInstance.prepare(`
    SELECT COUNT(DISTINCT ${FILE}) AS c FROM quizzes WHERE user_id = ? AND expires_at IS ${temporary ? 'NOT NULL' : 'NULL'} AND ${NOT_DELETED}
  `).get(userId) as any).c);
}

/** Joy bo'shasa yoki tarif oshsa, vaqtincha turgan testlar saqlanib qoladi, yangisi oldin. Saqlanganlarining nomi qaytadi. */
export function keepTemporary(userId: string): string[] {
  const waiting = dbInstance.prepare(`
    SELECT ${FILE} AS file, title, MAX(ticket_no) FROM quizzes WHERE user_id = ? AND expires_at IS NOT NULL AND ${NOT_DELETED}
    GROUP BY file ORDER BY MAX(ticket_no) DESC
  `).all(userId) as any[];
  if (!waiting.length) return [];
  const room = Math.max(0, getEffectiveEntitlements(userId).entitlements.max_quizzes - countUserFiles(userId));
  return waiting.slice(0, room).map(({ file, title }) => {
    dbInstance.prepare(`UPDATE quizzes SET expires_at = NULL WHERE user_id = ? AND ${FILE} = ?`).run(userId, file);
    return withoutRange(title);
  });
}

/** Muddati o'tgan vaqtincha testlarni o'chiradi (deleteQuiz qoidasi bilan: natijalar tarixda qoladi). Hozir yechilayotgani kutib turadi. */
export function dropTemporary(now = Date.now()): number {
  const due = 'expires_at <= ?';
  for (const { user_id } of dbInstance.prepare(`SELECT DISTINCT user_id FROM quizzes WHERE ${due} AND ${NOT_DELETED}`).all(now) as any[]) keepTemporary(user_id);
  const gone = dbInstance.prepare(`
    SELECT q.id FROM quizzes q WHERE q.${due} AND ${QUIZ_NOT_DELETED} AND NOT EXISTS (
      SELECT 1 FROM attempts a WHERE a.status = 'in_progress' AND a.started_at > datetime('now', '-3 hours') AND (a.quiz_id = q.id OR (${IN_BUNDLE}))
    )
  `).all(now) as any[];
  return gone.filter(({ id }) => removeQuiz(id)).length;
}

// ===================================================
// KUTUBXONA MODULI (M6 — Library Moduli)
// ===================================================

// 1. Kutubxonaga saqlash
export function saveQuizToLibrary(userId: string, quizId: string, folderId?: string): { success: boolean; message?: string; code?: string } {
  // Papka faqat foydalanuvchining o'zinikiga tegishli bo'lishi mumkin (begona papka nomi sizib chiqmasin)
  if (folderId) {
    const own = dbInstance.prepare('SELECT 1 FROM library_folders WHERE id = ? AND user_id = ?').get(folderId, userId);
    if (!own) return { success: false, code: 'FOLDER_NOT_FOUND', message: 'Papka topilmadi.' };
  }

  const existing = dbInstance.prepare('SELECT id FROM library WHERE user_id = ? AND quiz_id = ?').get(userId, quizId) as any;
  if (existing) {
    if (folderId !== undefined) dbInstance.prepare('UPDATE library SET folder_id = ? WHERE id = ?').run(folderId || null, existing.id);
    return { success: true, message: "Test allaqachon kutubxonangizda mavjud." };
  }

  // Saqlash limiti — entitlements (plans jadvali) dan
  const maxSaves = getEffectiveEntitlements(userId).entitlements.library_saves;
  const currentCount = (dbInstance.prepare('SELECT COUNT(*) as count FROM library WHERE user_id = ?').get(userId) as any).count || 0;
  if (currentCount >= maxSaves) {
    return { success: false, code: 'LIBRARY_LIMIT_EXCEEDED', message: `Kutubxonada saqlash limitingiz (${maxSaves} ta) to'lgan. Limitni oshirish uchun tarifingizni yangilang.` };
  }

  dbInstance.prepare(`
    INSERT INTO library (id, user_id, quiz_id, folder_id, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `).run(generateId(), userId, quizId, folderId || null);

  return { success: true, message: "Test kutubxonangizga muvaffaqiyatli saqlandi." };
}

// 2. Kutubxonadan olib tashlash
export function removeQuizFromLibrary(userId: string, quizId: string): boolean {
  const res = dbInstance.prepare('DELETE FROM library WHERE user_id = ? AND quiz_id = ?').run(userId, quizId);
  return res.changes > 0;
}

// 3. Test foydalanuvchi tomonidan saqlanganmi tekshirish
export function isQuizSavedByUser(userId: string, quizId: string): boolean {
  const row = dbInstance.prepare('SELECT id FROM library WHERE user_id = ? AND quiz_id = ?').get(userId, quizId);
  return Boolean(row);
}

export function getSavedQuizIds(userId: string): string[] {
  return (dbInstance.prepare('SELECT quiz_id FROM library WHERE user_id = ?').all(userId) as any[]).map((r) => r.quiz_id);
}

// 4. Foydalanuvchi saqlagan barcha testlar
export function getUserSavedQuizzes(userId: string, folderId?: string): any[] {
  const rows = dbInstance.prepare(`
    SELECT s.id as save_id, s.folder_id, s.created_at as saved_at,
           q.id, q.user_id, q.title, q.subject, q.category, q.total_questions, q.time_limit_minutes, q.views_count,
           q.slug, q.visibility, q.status, q.source_type, q.created_at,
           u.first_name as author_name, u.username as author_username,
           f.name as folder_name,
           ${SOLVED_COUNT} as attempts_count
    FROM library s
    JOIN quizzes q ON s.quiz_id = q.id
    LEFT JOIN users u ON q.user_id = u.id
    LEFT JOIN library_folders f ON s.folder_id = f.id
    WHERE s.user_id = ? AND ${QUIZ_NOT_DELETED}${folderId ? ' AND s.folder_id = ?' : ''}
    ORDER BY s.created_at DESC
  `).all(...(folderId ? [userId, folderId] : [userId])) as any[];

  return rows;
}

// 5. Ommaviy testlarni qidirish va filtrlash
const CATEGORY = "COALESCE(NULLIF(q.category, ''), NULLIF(q.subject, ''), 'Umumiy')";

/** Testning OTMi va fani odam tilida: "TDTU", "Falsafa" */
const PLACE_NAMES = `(SELECT COALESCE(x.short, x.name) FROM universities x WHERE x.slug = q.university AND x.is_active = 1) AS otm_name,
           (SELECT x.name FROM subjects x WHERE x.slug = q.subject_slug AND x.is_active = 1) AS fan_name`;

/** "Necha marta yechilgan": boshlab tashlab ketilgan urinishlar sanalmaydi */
const SOLVED_COUNT = "(SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.scope <> 'bundle' AND COALESCE(a.status, 'completed') <> 'in_progress')";

/** O'zbekcha tutuq belgisi har xil yoziladi (o', oʻ, o‘, o`): qidiruvda hammasi bitta */
const APOSTROPHES = ['ʻ', 'ʼ', '‘', '’', '`'];
const plainApostrophe = (s: string) => APOSTROPHES.reduce((t, c) => t.split(c).join("'"), s);
const sqlPlain = (column: string) => APOSTROPHES.reduce((sql, c) => `REPLACE(${sql}, '${c}', '''')`, column);

/** Bo'lim sahifasi shuncha test bilan ochiladi: bo'sh sahifa qidiruvga chiqmasin */
export const SECTION_MIN = 3;

type PublicFilter = {
  q?: string;
  /** Bitta bo'lim, yoki 'all': OTM va fani belgilangan hamma testlar */
  section?: { otm: string; fan: string } | 'all';
};

function publicQuizFilter({ q, section }: PublicFilter): { where: string; values: any[] } {
  const conditions: string[] = [
    "q.visibility = 'public'",
    "(q.status IS NULL OR q.status IN ('published', 'active'))",
    'q.total_questions > 0', // hamma savoli javobsiz test (javobini egasi belgilaguncha) ro'yxatda chiqmaydi
    `${REPORTERS} < ${REPORT_HIDE_THRESHOLD}`
  ];
  const queryParams: any[] = [];

  if (q) {
    const like = (column: string) => `${sqlPlain(column)} LIKE ? ESCAPE '\\'`;
    const matches = [
      ...['q.title', 'q.subject', 'q.category'].map(like),
      `q.university IN (SELECT slug FROM universities WHERE ${like("name || ' ' || COALESCE(short, '') || ' ' || COALESCE(aliases, '')")})`,
      `q.subject_slug IN (SELECT slug FROM subjects WHERE ${like('name')})`,
    ];
    conditions.push(`(${matches.join(' OR ')})`);
    const searchTerm = `%${plainApostrophe(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    queryParams.push(...matches.map(() => searchTerm));
  }
  if (section === 'all') conditions.push('q.university IS NOT NULL AND q.subject_slug IS NOT NULL');
  else if (section) {
    conditions.push('q.university = ? AND q.subject_slug = ?');
    queryParams.push(section.otm, section.fan);
  }
  return { where: conditions.join(' AND '), values: queryParams };
}

/**
 * Kutubxonada ko'rinadigan testlar: `WITH shown AS (id, cat)`. Bitta fayldan ochilganlari bitta bo'lib chiqadi, eng ko'p yechilgani.
 * Tanlash qidiruvdan keyin bo'ladi: so'z faqat bittasining nomida bo'lsa, o'sha chiqadi. Bo'limlarda har birining ichida alohida.
 */
export function publicQuizzes(filter: PublicFilter): { cte: string; values: any[] } {
  const { where, values } = publicQuizFilter(filter);
  const same = filter.section === 'all' ? 'q.university, q.subject_slug, ' : '';
  // Necha marta yechilgani faqat takrori bor testda sanaladi
  const solved = `CASE WHEN EXISTS (SELECT 1 FROM quizzes c WHERE c.file_mark = COALESCE(q.file_mark, q.id) AND c.id <> q.id)
    OR EXISTS (SELECT 1 FROM quizzes c WHERE c.id = q.file_mark) THEN ${SOLVED_COUNT} ELSE 0 END`; // ikkinchisi: qo'lda yozilgan testning nusxasi
  return {
    cte: `WITH shown AS (SELECT id, cat FROM (
      SELECT q.id, ${CATEGORY} AS cat, ROW_NUMBER() OVER (
        PARTITION BY ${same}COALESCE(q.file_mark, q.id) ORDER BY ${solved} DESC, q.created_at, q.rowid
      ) AS n FROM quizzes q WHERE ${where}
    ) WHERE n = 1)`,
    values,
  };
}

/** Har bir fandagi ochiq testlar soni (qidiruv yozilgan bo'lsa, topilganlari). Fan filtri hisobga olinmaydi. */
export function countPublicQuizzes(q?: string, section?: { otm: string; fan: string }): Record<string, number> {
  const { cte, values } = publicQuizzes({ q, section });
  const rows = dbInstance.prepare(`${cte} SELECT cat AS name, COUNT(*) AS c FROM shown GROUP BY 1 ORDER BY c DESC, name`).all(...values) as any[];
  return Object.fromEntries(rows.map((r) => [r.name, Number(r.c)]));
}

export function searchPublicQuizzes(params: {
  q?: string;
  category?: string;
  section?: { otm: string; fan: string };
  sort?: string;
  limit?: number;
  offset?: number;
}): any[] {
  const limit = params.limit || 20;
  const offset = params.offset || 0;
  const { cte, values: queryParams } = publicQuizzes(params);
  const category = params.category && params.category !== 'all' && params.category !== 'Barchasi' ? params.category : null;
  if (category) queryParams.push(category);

  let orderBy = "q.created_at DESC";
  if (params.sort === 'popular') {
    orderBy = "q.views_count DESC, q.created_at DESC";
  } else if (params.sort === 'most_played') {
    orderBy = "attempts_count DESC, q.created_at DESC";
  } else if (params.sort === 'questions') {
    orderBy = "q.total_questions DESC, q.created_at DESC";
  } else if (params.sort === 'title') {
    orderBy = "q.title COLLATE NOCASE ASC, q.created_at DESC";
  }

  const sql = `
    ${cte}
    SELECT q.*, 
           u.first_name as author_name, u.username as author_username,
           ${SOLVED_COUNT} as attempts_count,
           (SELECT ROUND(AVG(percentage)) FROM attempts a WHERE a.quiz_id = q.id AND a.scope <> 'bundle' AND (a.status = 'completed' OR a.status IS NULL)) as avg_score,
           ${PLACE_NAMES}
    FROM shown JOIN quizzes q ON q.id = shown.id
    LEFT JOIN users u ON q.user_id = u.id
    ${category ? 'WHERE shown.cat = ?' : ''}
    ORDER BY ${orderBy}, q.rowid
    LIMIT ? OFFSET ?
  `;
  queryParams.push(limit, offset);

  return dbInstance.prepare(sql).all(...queryParams) as any[];
}

// 6. Tanlangan (Featured) testlar
export function getFeaturedQuizzes(limit = 6): any[] {
  const rows = dbInstance.prepare(`
    SELECT q.*, u.first_name as author_name,
           ${SOLVED_COUNT} as attempts_count,
           ${PLACE_NAMES}
    FROM quizzes q
    LEFT JOIN users u ON q.user_id = u.id
    WHERE (q.is_featured = 1 OR q.total_questions >= 20) 
      AND ${publicQuizFilter({}).where}
    ORDER BY q.views_count DESC, q.created_at DESC
    LIMIT ?
  `).all(limit) as any[];
  return rows;
}

// 7. Slug yoki ID bo'yicha testni olish
export function getQuizBySlug(slugOrId: string): QuizRecord | null {

  let quiz = dbInstance.prepare(`
    SELECT q.*, u.first_name as author_name, u.username as author_username
    FROM quizzes q
    LEFT JOIN users u ON q.user_id = u.id
    WHERE (q.slug = ? OR q.id = ?) AND ${QUIZ_NOT_DELETED}
  `).get(slugOrId, slugOrId) as QuizRecord;

  if (!quiz) return null;

  // Ko'rishlar sonini oshirish
  try {
    dbInstance.prepare('UPDATE quizzes SET views_count = COALESCE(views_count, 0) + 1 WHERE id = ?').run(quiz.id);
  } catch (e) {}

  return { ...quiz, questions: answerableQuestions(quiz.id), review_count: countReviewQuestions(quiz.id) };
}

// 8. Testdan nusxa olish (Fork)
/** Ro'yxatda ko'rinadigan testlar soni. Tarif limiti uchun: countUserFiles */
export function countUserQuizzes(userId: string): number {
  return (dbInstance.prepare(`SELECT COUNT(*) AS c FROM quizzes WHERE user_id = ? AND ${NOT_DELETED}`).get(userId) as any).c || 0;
}

/** Testdan shaxsiy (yopiq) nusxa olish. Ruxsat (ko'rish huquqi) va tarif limiti chaqiruvchida tekshiriladi. */
export function forkQuiz(userId: string, quizId: string): QuizRecord | null {
  const original = getQuiz(quizId);
  if (!original || !original.questions || original.questions.length === 0) return null;

  const newQuizId = generateId();
  const newTitle = `${original.title} (Nusxa)`;
  const newSlug = generateSlug(newTitle, newQuizId);

  const newQuizRecord: QuizRecord = {
    id: newQuizId,
    user_id: userId,
    title: newTitle,
    subject: original.subject || 'Umumiy',
    category: original.category || original.subject || 'Umumiy',
    source_type: original.source_type || 'hemis',
    total_questions: original.questions.length,
    time_limit_minutes: original.time_limit_minutes || 0,
    is_public: 0,
    visibility: 'private',
    status: 'published',
    slug: newSlug,
    forked_from: original.id,
    university: original.university,
    subject_slug: original.subject_slug,
    // Nusxasi ommaviy qilinsa ham, kutubxonada asli bilan bitta bo'lib turadi
    file_mark: original.file_mark || original.id
  };

  const newQuestions: QuestionRecord[] = original.questions.map((q, idx) => ({
    id: generateId(),
    quiz_id: newQuizId,
    question: q.question,
    options: q.options,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    order_num: idx,
    images: q.images,
    optionImages: q.optionImages,
  }));

  return createQuiz(newQuizRecord, newQuestions);
}

// 9. Shikoyat qilish (Report) — 5 ta shikoyatdan so'ng test avtomatik yashiriladi
export const REPORT_HIDE_THRESHOLD = 3;
/** Admin hali ko'rmagan shikoyat qilganlar soni (turli odam) */
const REPORTERS = "(SELECT COUNT(DISTINCT reporter_id) FROM quiz_reports r WHERE r.quiz_id = q.id AND r.status = 'pending')";

/**
 * Shikoyat. Bir foydalanuvchi bir testga bitta ochiq shikoyat qoldira oladi; egasi o'z testiga shikoyat qila olmaydi.
 * REPORT_HIDE_THRESHOLD ta turli odam shikoyat qilsa, test admin ko'rguncha kutubxonadan yashirinadi (publicQuizFilter).
 * Test holati o'zgarmaydi: havolasi va guruh xonasi ishlayveradi, shikoyat rad etilsa test ro'yxatga o'zi qaytadi.
 */
export function reportQuiz(reporterId: string, quizId: string, reason: string, details?: string): { success: boolean; hidden: boolean; duplicate?: boolean; message?: string } {
  const quiz = dbInstance.prepare('SELECT id, user_id FROM quizzes WHERE id = ?').get(quizId) as any;
  if (!quiz) return { success: false, hidden: false, message: 'Test topilmadi.' };
  if (quiz.user_id === reporterId) return { success: false, hidden: false, message: "O'z testingizga shikoyat qila olmaysiz." };

  const dup = dbInstance.prepare("SELECT 1 FROM quiz_reports WHERE reporter_id = ? AND quiz_id = ? AND status = 'pending'").get(reporterId, quizId);
  if (dup) return { success: true, hidden: false, duplicate: true };

  dbInstance.prepare(`
    INSERT INTO quiz_reports (id, reporter_id, quiz_id, reason, status, created_at)
    VALUES (?, ?, ?, ?, 'pending', datetime('now'))
  `).run(generateId(), reporterId, quizId, details ? `${reason}: ${details}`.slice(0, 500) : reason);

  const { c } = dbInstance.prepare(`SELECT ${REPORTERS} AS c FROM quizzes q WHERE q.id = ?`).get(quizId) as any;
  return { success: true, hidden: c >= REPORT_HIDE_THRESHOLD };
}

// 10. Papkalar boshqaruvi
export function createLibraryFolder(userId: string, name: string, color = '#3b82f6'): any {
  const id = generateId();
  try {
    dbInstance.prepare(`
      INSERT INTO library_folders (id, user_id, name, color, created_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `).run(id, userId, name, color);
  } catch (err: any) {
    dbInstance.prepare(`
      INSERT INTO library_folders (id, user_id, name, created_at)
      VALUES (?, ?, ?, datetime('now'))
    `).run(id, userId, name);
  }
  return { id, user_id: userId, name, color };
}

export function getUserLibraryFolders(userId: string): any[] {
  return dbInstance.prepare('SELECT * FROM library_folders WHERE user_id = ? ORDER BY created_at ASC').all(userId) as any[];
}

export function deleteLibraryFolder(userId: string, folderId: string): boolean {
  const own = dbInstance.prepare('SELECT 1 FROM library_folders WHERE id = ? AND user_id = ?').get(folderId, userId);
  if (!own) return false; // begona papkaga tegilmaydi
  dbInstance.prepare('UPDATE library SET folder_id = NULL WHERE folder_id = ? AND user_id = ?').run(folderId, userId);
  return Number(dbInstance.prepare('DELETE FROM library_folders WHERE id = ? AND user_id = ?').run(folderId, userId).changes) > 0;
}

/** Foydalanuvchining shu test bo'yicha tugallanmagan urinishlarini o'chiradi (qayta boshlash/aralashtirish). */
export function abandonActiveAttempts(userId: string, quizId: string): number {
  return Number(dbInstance.prepare(`DELETE FROM attempts WHERE user_id = ? AND quiz_id = ? AND status = 'in_progress' AND scope = 'quiz' AND ${DRILL} IS NULL`).run(userId, quizId).changes);
}
/** Daftar va reja mashqi testning o'z urinishidan alohida yuradi: biri ikkinchisini davom ettirmaydi va o'chirmaydi (v6/F4) */
const DRILL = "json_extract(setup, '$.drill')";
/** Ochilib, bitta ham javob berilmagan mashqlar yangisi boshlanganda o'chadi */
export function dropEmptyDrills(userId: string): number {
  return Number(dbInstance.prepare(`
    DELETE FROM attempts WHERE user_id = ? AND status = 'in_progress' AND ${DRILL} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(answers_given) WHERE value >= 0)
  `).run(userId).changes);
}

/** Tugallanmagan aralash ("Xatolarim") urinishlar yangisi boshlanganda bekor bo'ladi. */
export function abandonMistakeAttempts(userId: string): number {
  return Number(dbInstance.prepare("DELETE FROM attempts WHERE user_id = ? AND status = 'in_progress' AND scope = 'mistakes'").run(userId).changes);
}

/** Shu testlardan birga tuzilgan, tugallanmagan imtihon */
const SAME_BUNDLE = "scope = 'bundle' AND status = 'in_progress' AND json_extract(setup, '$.quizIds') = ?";
export function abandonBundleAttempts(userId: string, quizIds: string[]): number {
  return Number(dbInstance.prepare(`DELETE FROM attempts WHERE user_id = ? AND ${SAME_BUNDLE} AND ${DRILL} IS NULL`).run(userId, JSON.stringify(quizIds)).changes);
}
export function getActiveBundle(userId: string, quizIds: string[], drill: Drill | null = null): AttemptRecord | null {
  const row = dbInstance.prepare(`SELECT id FROM attempts WHERE user_id = ? AND ${SAME_BUNDLE} AND ${DRILL} IS ? ORDER BY started_at DESC, rowid DESC LIMIT 1`).get(userId, JSON.stringify(quizIds), drill) as any;
  return row ? getAttempt(row.id) : null;
}

/** Botda bir vaqtda bitta quiz: birorta javobi yo'q yoki oldingi versiyadan chala qolgani o'chadi. */
export function abandonBotAttempts(userId: string): number {
  return Number(dbInstance.prepare("DELETE FROM attempts WHERE user_id = ? AND status = 'in_progress' AND scope = 'bot'").run(userId).changes);
}

/** Quiz erta to'xtadi: urinishda faqat `asked` o'rinlaridagi savollar qoladi, qolgani unga tushmagan hisoblanadi. */
export function keepAsked(attempt: AttemptRecord, asked: number[]): AttemptRecord {
  const order = (attempt.question_order || []) as OrderItem[];
  const cut = { question_order: asked.map((i) => order[i]), answers_given: asked.map((i) => attempt.answers_given[i] ?? -1), total: asked.length };
  dbInstance.prepare("UPDATE attempts SET question_order = ?, answers_given = ?, total = ? WHERE id = ? AND status = 'in_progress'")
    .run(JSON.stringify(cut.question_order), JSON.stringify(cut.answers_given), cut.total, attempt.id);
  return { ...attempt, ...cut };
}

// 3. NATIJALAR / URINISHLAR (Attempts)
export function saveAttempt(attempt: AttemptRecord): AttemptRecord {
  const attemptId = attempt.id || generateId();
  const mode = attempt.mode || 'exam';
  const status = attempt.status || 'completed';


  const stmt = dbInstance.prepare(`
    INSERT INTO attempts (
      id, user_id, quiz_id, score, total, percentage, time_spent_seconds,
      answers_given, mode, status, completed_at, wrong_questions, question_order
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?)
  `);
  stmt.run(
    attemptId,
    attempt.user_id,
    attempt.quiz_id,
    attempt.score,
    attempt.total,
    attempt.percentage,
    attempt.time_spent_seconds || 0,
    JSON.stringify(attempt.answers_given),
    mode,
    status,
    attempt.wrong_questions ? JSON.stringify(attempt.wrong_questions) : null,
    attempt.question_order ? JSON.stringify(attempt.question_order) : null
  );

  return getAttempt(attemptId) || attempt;
}

export function createAttempt(data: {
  id?: string;
  user_id: string;
  quiz_id: string;
  mode?: 'study' | 'exam' | 'retry_wrong';
  scope?: AttemptRecord['scope'];
  total: number;
  time_limit_minutes?: number;
  question_order?: QuestionOrder;
  initial_answers?: (number | null)[];
  partial?: boolean;
  setup?: AttemptRecord['setup'];
  room_id?: string;
}): AttemptRecord {
  const attemptId = data.id || generateId();
  const mode = data.mode || 'exam';
  const initialAnswers = data.initial_answers || new Array(data.total).fill(-1);
  const now = new Date();
  const startedAt = now.toISOString();
  let deadlineAt: string | null = null;

  if (data.time_limit_minutes && data.time_limit_minutes > 0 && mode === 'exam') {
    const deadline = new Date(now.getTime() + data.time_limit_minutes * 60 * 1000);
    deadlineAt = deadline.toISOString();
  }


  const stmt = dbInstance.prepare(`
    INSERT INTO attempts (
      id, user_id, quiz_id, mode, status, started_at, deadline_at,
      score, total, percentage, time_spent_seconds, answers_given, question_order, scope, partial, setup, room_id
    )
    VALUES (?, ?, ?, ?, 'in_progress', datetime('now'), ?, 0, ?, 0, 0, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    attemptId,
    data.user_id,
    data.quiz_id,
    mode,
    deadlineAt,
    data.total,
    JSON.stringify(initialAnswers),
    data.question_order ? JSON.stringify(data.question_order) : null,
    data.scope || 'quiz',
    data.partial ? 1 : 0,
    data.setup ? JSON.stringify(data.setup) : null,
    data.room_id || null
  );

  return getAttempt(attemptId)!;
}

/** Aralash urinishda testning nomi emas, urinishniki */
const ATTEMPT_TITLE = `CASE WHEN a.scope = 'mistakes' THEN '${MISTAKES_TITLE}' ELSE COALESCE(json_extract(a.setup, '$.title'), q.title) END`;
const ATTEMPT_SELECT = `
  SELECT a.*, ${ATTEMPT_TITLE} AS quiz_title
  FROM attempts a
  LEFT JOIN quizzes q ON a.quiz_id = q.id`;

function mapAttempt(row: any): AttemptRecord {
  const json = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v);
  return {
    id: row.id,
    user_id: row.user_id,
    quiz_id: row.quiz_id,
    mode: row.mode || 'exam',
    scope: row.scope || 'quiz',
    status: row.status || 'completed',
    started_at: row.started_at,
    deadline_at: row.deadline_at,
    completed_at: row.completed_at,
    score: row.score,
    total: row.total,
    percentage: row.percentage,
    time_spent_seconds: row.time_spent_seconds,
    answers_given: json(row.answers_given),
    question_order: json(row.question_order) || undefined,
    wrong_questions: json(row.wrong_questions) || undefined,
    quiz_title: row.quiz_title,
    ...(row.partial && { partial: true as const }),
    ...(row.setup && { setup: json(row.setup) }),
    ...(row.room_id && { room_id: row.room_id }),
  };
}

export function getAttempt(id: string): AttemptRecord | null {
  const row = dbInstance.prepare(`${ATTEMPT_SELECT} WHERE a.id = ?`).get(id) as any;
  return row ? mapAttempt(row) : null;
}

/** Shu test bo'yicha tugallanmagan urinish. quizId = null — aralash "Xatolarim" urinishi. drill — testning o'z urinishi emas, shu turdagi mashq */
export function getActiveAttempt(userId: string, quizId: string | null, drill: Drill | null = null): AttemptRecord | null {
  const row = dbInstance.prepare(`${ATTEMPT_SELECT}
    WHERE a.user_id = ? AND a.status = 'in_progress' AND json_extract(a.setup, '$.drill') IS ? AND ${quizId === null ? "a.scope = 'mistakes'" : "a.scope = 'quiz' AND a.quiz_id = ?"}
    ORDER BY a.started_at DESC, a.rowid DESC LIMIT 1
  `).get(...(quizId === null ? [userId, drill] : [userId, drill, quizId])) as any;
  return row ? mapAttempt(row) : null;
}

export function updateAttemptAnswers(id: string, answers: (number | null)[], timeSpentSeconds?: number): boolean {

  let stmt;
  if (typeof timeSpentSeconds === 'number') {
    stmt = dbInstance.prepare(`
      UPDATE attempts 
      SET answers_given = ?, time_spent_seconds = ?
      WHERE id = ? AND status = 'in_progress'
    `);
    const res = stmt.run(JSON.stringify(answers), timeSpentSeconds, id);
    return res.changes > 0;
  } else {
    stmt = dbInstance.prepare(`
      UPDATE attempts 
      SET answers_given = ?
      WHERE id = ? AND status = 'in_progress'
    `);
    const res = stmt.run(JSON.stringify(answers), id);
    return res.changes > 0;
  }
}

export function finishAttempt(id: string, updates: {
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds: number;
  answers_given: (number | null)[];
  wrong_questions?: any[];
  status?: 'completed' | 'expired';
}): AttemptRecord | null {
  const status = updates.status || 'completed';


  const stmt = dbInstance.prepare(`
    UPDATE attempts
    SET score = ?, total = ?, percentage = ?, time_spent_seconds = ?,
        answers_given = ?, wrong_questions = ?, status = ?, completed_at = datetime('now')
    WHERE id = ?
  `);

  stmt.run(
    updates.score,
    updates.total,
    updates.percentage,
    updates.time_spent_seconds,
    JSON.stringify(updates.answers_given),
    updates.wrong_questions ? JSON.stringify(updates.wrong_questions) : null,
    status,
    id
  );

  return getAttempt(id);
}

export function getUserAttempts(userId: string): AttemptRecord[] {
  return (dbInstance.prepare(`${ATTEMPT_SELECT} WHERE a.user_id = ? ORDER BY COALESCE(a.completed_at, a.started_at) DESC`).all(userId) as any[]).map(mapAttempt);
}

/** "Tarix" ro'yxati: savollar va javoblarsiz, sahifalab. Yechilgan sonli test o'chirilgan bo'lsa ham natijasi turadi. Botda chala qolgan mashq chiqmaydi. */
export function listAttempts(userId: string, limit = 20, offset = 0): { attempts: any[]; total: number } {
  const attempts = dbInstance.prepare(`
    SELECT a.id, a.quiz_id, COALESCE(a.scope, 'quiz') AS scope, COALESCE(a.mode, 'exam') AS mode, COALESCE(a.status, 'completed') AS status,
           a.score, a.total, a.percentage, a.time_spent_seconds, a.started_at, a.completed_at,
           ${ATTEMPT_TITLE} AS quiz_title,
           CASE WHEN a.status = 'in_progress' THEN (SELECT COUNT(*) FROM json_each(a.answers_given) WHERE value >= 0) END AS answered
    FROM attempts a LEFT JOIN quizzes q ON a.quiz_id = q.id
    WHERE a.user_id = ? AND NOT (a.scope = 'bot' AND a.status = 'in_progress')
    ORDER BY COALESCE(a.completed_at, a.started_at) DESC, a.rowid DESC LIMIT ? OFFSET ?
  `).all(userId, limit, offset) as any[];
  const total = (dbInstance.prepare("SELECT COUNT(*) AS c FROM attempts WHERE user_id = ? AND NOT (scope = 'bot' AND status = 'in_progress')").get(userId) as any).c;
  return { attempts, total };
}

type Streak = Pick<UserRecord, 'streak_days' | 'streak_updated_on' | 'rest_day'>;
/**
 * Bugun ketma-ket kunga yetarli yechilsa, hisob uzilmay davom etadimi (v6/F4.3).
 * Bitta o'tkazib yuborilgan kun dam olish kuni bo'ladi: haftada bir marta, o'zi ishlatiladi va hisobga qo'shilmaydi.
 */
function streakState(user: Streak | null, today = tashkentDay()): { alive: boolean; rest: string | null } {
  const last = user?.streak_updated_on;
  if (!last) return { alive: false, rest: null };
  const gap = daysBetween(last, today);
  const missed = addDays(today, -1);
  if (gap === 2 && !(user.rest_day && monday(user.rest_day) === monday(missed))) return { alive: true, rest: missed };
  return { alive: gap < 2, rest: null };
}

/** Ketma-ket kunlar. Zanjir uzilgan bo'lsa, bazadagi eski son ko'rsatilmaydi. */
export const currentStreak = (user: Streak | null): number => (streakState(user).alive ? user?.streak_days || 0 : 0);

/** Kabinet: bitta javobda hammasi. Testlar soni oshsa ham so'rovlar soni o'zgarmaydi. */
export function getDashboard(userId: string, limit = 20) {
  const byQuiz = openMistakesByQuiz(dbInstance, userId);
  const rows = dbInstance.prepare(`
    WITH last AS (
      SELECT quiz_id, percentage, score, ROW_NUMBER() OVER (PARTITION BY quiz_id ORDER BY completed_at DESC, rowid DESC) AS n
      FROM attempts WHERE user_id = ? AND status IN ('completed', 'expired') AND mode <> 'retry_wrong' AND scope = 'quiz'
    )
    SELECT q.id, q.title, q.slug, q.visibility, q.ticket_no, q.total_questions, q.expires_at, last.percentage, last.score, COUNT(*) OVER () AS all_count,
           (SELECT COUNT(*) FROM questions x WHERE x.quiz_id = q.id AND x.needs_review = 1) AS review_count, ${REPORTED_COUNT} AS reported_count,
           EXISTS (SELECT 1 FROM rooms r WHERE r.quiz_id = q.id) AS has_room
    FROM quizzes q LEFT JOIN last ON last.quiz_id = q.id AND last.n = 1
    WHERE q.user_id = ? AND ${QUIZ_NOT_DELETED}
    ORDER BY q.created_at DESC, q.rowid DESC LIMIT ?
  `).all(userId, userId, limit) as any[];

  // Takrorlash vaqti kelgan kartochkalar (yangilari hisobga kirmaydi)
  const cards = dbInstance.prepare(`
    SELECT m.quiz_id AS id, COUNT(*) AS due
    FROM flashcard_progress m
    JOIN questions q ON q.id = m.question_id AND q.quiz_id = m.quiz_id AND COALESCE(q.needs_review, 0) = 0
    JOIN quizzes z ON z.id = m.quiz_id
    WHERE m.user_id = ? AND m.due_at <= ? AND ${VISIBLE}
    GROUP BY m.quiz_id ORDER BY due DESC
  `).all(userId, Date.now()) as any[];

  // Kamida bitta javob berilgan va vaqti tugamagan urinish: "to'xtagan joyidan davom etish"
  const active = dbInstance.prepare(`
    SELECT a.id, a.scope, a.mode, a.quiz_id, a.total, a.answers_given, ${ATTEMPT_TITLE} AS title, q.ticket_no, q.user_id AS owner_id
    FROM attempts a JOIN quizzes q ON q.id = a.quiz_id AND ${QUIZ_NOT_DELETED}
    WHERE a.user_id = ? AND a.status = 'in_progress' AND a.scope <> 'bot' AND (a.deadline_at IS NULL OR a.deadline_at > ?)
      AND EXISTS (SELECT 1 FROM json_each(a.answers_given) WHERE value >= 0)
    ORDER BY a.started_at DESC, a.rowid DESC LIMIT 1
  `).get(userId, new Date().toISOString()) as any;
  const answers: (number | null)[] = active ? JSON.parse(active.answers_given) : [];
  const isAnswered = (v: number | null) => typeof v === 'number' && v >= 0;
  const mixed = active?.scope === 'mistakes';

  return {
    active: active
      ? {
          attemptId: active.id,
          quizId: mixed ? null : active.quiz_id,
          title: active.title,
          mode: active.mode,
          // Birovning testida uning chipta raqami sizniki bilan chalkashadi
          ticket: active.scope === 'quiz' && active.owner_id === userId ? active.ticket_no : null,
          done: answers.filter(isAnswered).length,
          total: active.total,
          next: Math.max(0, answers.findIndex((v) => !isAnswered(v))) + 1,
        }
      : null,
    quizzes: rows.map((r) => ({
      id: r.id,
      title: r.title,
      slug: r.slug,
      visibility: r.visibility,
      ticket: r.ticket_no,
      total: r.total_questions,
      reviewCount: r.review_count,
      ...(r.reported_count > 0 && { reportedCount: r.reported_count }),
      percentage: r.percentage === null ? null : Math.round(r.percentage),
      ...underOne(r.percentage, r.score),
      mistakes: byQuiz[r.id] || 0,
      hasRoom: Boolean(r.has_room),
      ...(r.expires_at && { expiresAt: Number(r.expires_at) }),
    })),
    quizCount: rows[0]?.all_count || 0,
    streak: currentStreak(getUser(userId)),
    // Kun raqami serverniki: telefon soat mintaqasi boshqa bo'lsa ham "N kun" va taqvim bir xil chiqadi
    today: tashkentDay(),
    solvedDays: solvedDays(userId),
    exams: listExams(userId),
    /** v6/F4: imtihonga test bog'langan bo'lsa, kunlik reja. Bo'lmasa null, kabinet avvalgidek */
    plan: getPlan(userId),
    sealedDays: sealedDays(userId, monday(tashkentDay())),
    level: levelOf(getUser(userId)?.xp || 0),
    mistakes: Object.values(byQuiz).reduce((s, n) => s + n, 0),
    cards: { due: cards.reduce((s, c) => s + Number(c.due), 0), quizId: (cards[0]?.id as string | undefined) ?? null },
  };
}

/** counts: bugun ketma-ket kunga yetarli yechilganmi (shared/progress.ts STREAK_MIN). Berilmasa, kun hisoblanadi */
export function updateUserGamification(userId: string, xpEarned: number, { counts = true }: { counts?: boolean } = {}): {
  streak_days: number;
  xp: number;
  streak_extended: boolean;
} {
  const user = getUser(userId);
  if (!user) {
    return { streak_days: 0, xp: xpEarned, streak_extended: false };
  }

  const today = tashkentDay();
  const newXp = (user.xp || 0) + xpEarned;
  // Bugun allaqachon sanalgan bo'lsa ham, savol yetmagan bo'lsa ham kun o'zgarmaydi
  const extended = counts && user.streak_updated_on !== today;
  if (!extended) {
    dbInstance.prepare('UPDATE users SET xp = ? WHERE id = ?').run(newXp, userId);
    return { streak_days: currentStreak(user), xp: newXp, streak_extended: false };
  }
  const { alive, rest } = streakState(user, today);
  const days = alive ? (user.streak_days || 0) + 1 : 1;
  dbInstance.prepare('UPDATE users SET streak_days = ?, streak_updated_on = ?, rest_day = COALESCE(?, rest_day), xp = ? WHERE id = ?').run(days, today, rest, newXp, userId);
  return { streak_days: days, xp: newXp, streak_extended: true };
}

/** Daraja: faqat ko'rsatish uchun, hech qanday funksiyani ochmaydi va yopmaydi */
const LEVELS: [from: number, title: string][] = [[0, 'Yangi talaba'], [100, 'Izlanuvchi'], [300, 'Faol talaba'], [700, 'Bilimdon'], [1500, 'Usta (Master)'], [3000, 'Grand Master']];
export function levelOf(xp: number): { xp: number; title: string; level: number; next: number } {
  const i = Math.max(0, LEVELS.filter(([from]) => xp >= from).length - 1);
  return { xp, title: LEVELS[i][1], level: i + 1, next: LEVELS[i + 1]?.[0] ?? 5000 };
}

export function getUserStats(userId: string) {
  const user = getUser(userId);
  // Vaqti tugab yopilgan urinish ham natija; faqat davom etayotgani sanalmaydi
  const done = dbInstance.prepare(`
    SELECT COUNT(*) AS n, COALESCE(ROUND(AVG(percentage)), 0) AS avg, COALESCE(MAX(percentage), 0) AS best, COALESCE(SUM(score), 0) AS rights
    FROM attempts WHERE user_id = ? AND COALESCE(status, 'completed') <> 'in_progress'
  `).get(userId) as any;

  const level = levelOf(user?.xp || 0);

  return {
    total_attempts: done.n,
    total_quizzes_created: countUserQuizzes(userId),
    avg_percentage: done.avg,
    best_score: done.best,
    any_right: done.rights > 0,
    streak_days: currentStreak(user),
    xp: level.xp,
    rank_title: level.title,
    rank_level: level.level,
    next_level_xp: level.next,
  };
}

/** Har bir talabaning eng yaxshi to'liq imtihoni. Qisqa imtihon, "xatolar ustida ishlash" va botdagi mashq kirmaydi: 2 savoldan 2 tasi butun testga teng emas. */
export function getQuizLeaderboard(quizId: string, limit = 10) {

  const rows = dbInstance.prepare(`
    SELECT b.*, u.first_name, u.username, u.photo_url
    FROM (
      SELECT a.user_id, a.score, a.total, a.percentage, a.time_spent_seconds, a.completed_at,
             ROW_NUMBER() OVER (PARTITION BY a.user_id ORDER BY a.percentage DESC, a.time_spent_seconds ASC) AS n
      FROM attempts a
      WHERE a.quiz_id = ? AND (a.status = 'completed' OR a.status IS NULL) AND COALESCE(a.mode, 'exam') <> 'retry_wrong' AND a.scope = 'quiz' AND a.partial = 0
    ) b
    LEFT JOIN users u ON b.user_id = u.id
    WHERE b.n = 1
    ORDER BY b.percentage DESC, b.time_spent_seconds ASC
    LIMIT ?
  `).all(quizId, limit) as any[];

  return rows.map(r => ({
    user_id: r.user_id,
    first_name: r.first_name || 'Talaba',
    username: r.username,
    photo_url: r.photo_url,
    score: r.score,
    total: r.total,
    percentage: r.percentage,
    time_spent_seconds: r.time_spent_seconds,
    completed_at: r.completed_at
  }));
}

// 4. OBUNA VA TARIFLAR TIZIMI (Subscriptions & Plans)
// Tariflar `plans` jadvalidan jonli yuklanadi (plan-defaults.ts). Moslik uchun shu yerdan ham eksport qilinadi.
export { PRICING_PLANS };

/** Moslik: eski nom. Haqiqiy ish — entitlements.activateSubscription (muddat qoidalari bitta joyda). */
export function updateUserSubscription(userId: string, plan: 'start' | 'pro' | 'master', durationDays: number): UserRecord | null {
  activateSubscription(userId, plan, { source: 'admin_grant', customDays: durationDays });
  return getUser(userId);
}

export function getUserSubscription(userId: string) {
  return getSubscriptionStatus(userId);
}

export function cancelUserSubscription(userId: string, reason: string = 'Admin tomonidan bekor qilindi'): boolean {
  cancelSubscription(userId, reason);
  return true;
}

// 5. TO'LOV VA BUYURTMALAR (Orders)
export function createOrder(data: {
  userId: string;
  plan: 'start' | 'pro' | 'master';
  paymentMethod?: PaymentMethod | 'pending';
  promoCode?: string;
}): OrderRecord {
  const planInfo = PRICING_PLANS[data.plan];
  if (!planInfo || !planInfo.isActive) throw new Error("Bu tarif hozir sotuvda emas.");
  const orderId = crypto.randomUUID();
  const method = (data.paymentMethod === 'pending' ? 'demo' : data.paymentMethod) || 'demo';

  let amount = planInfo.price;
  let discount = 0;
  let promoCode: string | null = null;
  if (data.promoCode && data.promoCode.trim()) {
    const chk = validatePromoCode(data.promoCode, data.plan, data.userId);
    if (!chk.valid) throw new Error(chk.message || "Promokod yaroqsiz");
    if (chk.freeDays) throw new Error("Bu promokod to'lovda emas, 'Promokodni faollashtirish' orqali ishlatiladi.");
    discount = Math.min(chk.discountAmount, planInfo.price - 1000);
    amount = planInfo.price - Math.max(0, discount);
    promoCode = chk.promo?.code || data.promoCode.trim().toUpperCase();
  }

  dbInstance.prepare(`
    INSERT INTO orders (id, user_id, plan, amount, status, payment_method, promo_code, discount, created_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, datetime('now'))
  `).run(orderId, data.userId, data.plan, amount, method, promoCode, discount);

  return getOrder(orderId)!;
}

export function getOrder(orderId: string): OrderRecord | null {
  const row = dbInstance.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  return (row as OrderRecord) || null;
}

export function setOrderStars(orderId: string, stars: number): void {
  dbInstance.prepare("UPDATE orders SET stars_amount = ? WHERE id = ? AND status IN ('pending', 'pending_review')").run(stars, orderId);
}

/**
 * Buyurtmani "to'langan" qiladi. IDEMPOTENT: holat o'tishi bitta UPDATE ... WHERE status IN (pending, pending_review)
 * bilan bajariladi va obuna shu tranzaksiya ichida beriladi — buyurtmani 10 marta "to'landi" qilsangiz ham
 * obuna faqat bir marta uzaytiriladi.
 */
export function completeOrder(
  orderId: string,
  paymentMethod?: PaymentMethod
): { success: boolean; user?: UserRecord; order?: OrderRecord; message?: string; alreadyCompleted?: boolean } {
  const order = getOrder(orderId);
  if (!order) return { success: false, message: "Buyurtma topilmadi" };
  if (order.status === 'completed') {
    return { success: false, alreadyCompleted: true, message: "Bu buyurtma allaqachon bajarilgan. Ikki marta to'lov mumkin emas." };
  }
  if (order.status === 'cancelled') return { success: false, message: "Bekor qilingan buyurtmani bajarib bo'lmaydi." };
  if (!PRICING_PLANS[order.plan]) return { success: false, message: "Tarif ma'lumoti xato" };

  try {
    const done = inTransaction(() => {
      const upd = dbInstance.prepare(`
        UPDATE orders SET status = 'completed', payment_method = ?, completed_at = datetime('now')
        WHERE id = ? AND status IN ('pending', 'pending_review')
      `).run(paymentMethod || order.payment_method, orderId);
      if (Number(upd.changes) !== 1) {
        return { success: false, alreadyCompleted: true, message: "Bu buyurtma allaqachon bajarilgan." };
      }
      const act = activateSubscription(order.user_id, order.plan, { source: 'payment', orderId });
      if (!act.success) throw new Error(act.message || 'Obuna faollashtirilmadi');
      const promoCode = (order as any).promo_code as string | null;
      if (promoCode) recordPromoRedemption(promoCode, order.user_id, orderId);
      return {
        success: true,
        user: getUser(order.user_id) || undefined,
        order: getOrder(orderId) || undefined,
      };
    });
    if (done.success) track('payment_done', order.user_id, { plan: order.plan, method: done.order?.payment_method });
    return done;
  } catch (err: any) {
    reportError("To'lovni yakunlash", err);
    return { success: false, message: err.message };
  }
}

export function getUserOrders(userId: string): OrderRecord[] {
  const rows = dbInstance.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId);
  return (rows as OrderRecord[]) || [];
}

// ===================================================
// PAYME, CLICK VA MANUAL TO'LOV HELPERLARI
// ===================================================

export function savePaymeTransaction(tx: PaymeTxRecord) {
  const stmt = dbInstance.prepare(`
    INSERT INTO payme_transactions (id, order_id, state, amount, create_time, perform_time, cancel_time, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(tx.id, tx.order_id, tx.state, tx.amount, tx.create_time, tx.perform_time || 0, tx.cancel_time || 0, tx.reason || null);
}

export function getPaymeTransaction(id: string): PaymeTxRecord | null {
  const row = dbInstance.prepare('SELECT * FROM payme_transactions WHERE id = ?').get(id);
  return (row as PaymeTxRecord) || null;
}

export function getPaymeTransactionByOrderId(orderId: string): PaymeTxRecord | null {
  const row = dbInstance.prepare('SELECT * FROM payme_transactions WHERE order_id = ?').get(orderId);
  return (row as PaymeTxRecord) || null;
}

export function updatePaymeTransaction(id: string, updates: Partial<PaymeTxRecord>) {
  const fields: string[] = [];
  const values: any[] = [];
  for (const [key, value] of Object.entries(updates)) {
    fields.push(`${key} = ?`);
    values.push(value);
  }
  if (fields.length === 0) return;
  values.push(id);
  dbInstance.prepare(`UPDATE payme_transactions SET ${fields.join(', ')} WHERE id = ?`).run(...values);
}

export function getPaymeStatements(from: number, to: number): PaymeTxRecord[] {
  const rows = dbInstance.prepare('SELECT * FROM payme_transactions WHERE create_time >= ? AND create_time <= ?').all(from, to);
  return (rows as PaymeTxRecord[]) || [];
}

export function saveClickTransaction(tx: ClickTxRecord) {
  const stmt = dbInstance.prepare(`
    INSERT OR REPLACE INTO click_transactions (click_trans_id, service_id, click_paydoc_id, merchant_trans_id, amount, action, error, error_note, sign_time, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    String(tx.click_trans_id),
    tx.service_id,
    tx.click_paydoc_id ? String(tx.click_paydoc_id) : null,
    tx.merchant_trans_id,
    tx.amount,
    tx.action,
    tx.error || 0,
    tx.error_note || null,
    tx.sign_time,
    tx.status || 'prepare'
  );
}

export function getClickTransaction(clickTransId: string): ClickTxRecord | null {
  const row = dbInstance.prepare('SELECT * FROM click_transactions WHERE click_trans_id = ?').get(String(clickTransId));
  return (row as ClickTxRecord) || null;
}

export function getClickTransactionByOrderId(orderId: string): ClickTxRecord | null {
  const row = dbInstance.prepare('SELECT * FROM click_transactions WHERE merchant_trans_id = ?').get(orderId);
  return (row as ClickTxRecord) || null;
}

export function updateClickTransaction(clickTransId: string, updates: Partial<ClickTxRecord>) {
  const fields: string[] = [];
  const values: any[] = [];
  for (const [key, value] of Object.entries(updates)) {
    fields.push(`${key} = ?`);
    values.push(value);
  }
  if (fields.length === 0) return;
  values.push(String(clickTransId));
  dbInstance.prepare(`UPDATE click_transactions SET ${fields.join(', ')} WHERE click_trans_id = ?`).run(...values);
}

/** Chek manzili bo'yicha buyurtma (chek kimga tegishli ekanini tekshirish uchun). */
export function getOrderByProofUrl(proofUrl: string): OrderRecord | null {
  return (dbInstance.prepare('SELECT * FROM orders WHERE proof_image = ?').get(proofUrl) as OrderRecord) || null;
}

export function submitOrderProof(orderId: string, proofUrl: string, hash: string | null = null): boolean {
  const res = dbInstance.prepare(`
    UPDATE orders 
    SET status = 'pending_review', payment_method = 'manual', proof_image = ?, proof_hash = ?
    WHERE id = ? AND status = 'pending'
  `).run(proofUrl, hash, orderId);
  return res.changes > 0;
}

/** Aynan shu chek rasmi yuborilgan boshqa buyurtmalar, eskisidan boshlab. */
export function ordersWithSameProof(orderId: string): { id: string; user_id: string; first_name: string | null; status: OrderRecord['status']; created_at: string }[] {
  return dbInstance.prepare(`
    SELECT o.id, o.user_id, u.first_name, o.status, o.created_at
    FROM orders o LEFT JOIN users u ON u.id = o.user_id
    WHERE o.id <> ? AND o.proof_hash = (SELECT proof_hash FROM orders WHERE id = ?)
    ORDER BY o.created_at LIMIT 5
  `).all(orderId, orderId) as any[];
}

/**
 * Botda karta usuli tanlandi: chek rasmi shu buyurtmaga tushadi. Odam avval boshqa tarifni tanlagan bo'lsa,
 * o'shanisi chek kutmaydi: kutayotgan buyurtma doim bitta.
 */
export function awaitProof(orderId: string, userId: string): void {
  dbInstance.prepare(`
    UPDATE orders SET payment_method = CASE WHEN id = ? THEN 'manual' ELSE 'demo' END
    WHERE user_id = ? AND status = 'pending' AND payment_method IN ('manual', 'demo')
  `).run(orderId, userId);
}

/** Botga kelgan rasm qaysi buyurtmaning cheki. Karta usuli ikki kundan oldin tanlangan bo'lsa, rasm chek hisoblanmaydi. */
export function orderAwaitingProof(userId: string): OrderRecord | null {
  return (dbInstance.prepare(`
    SELECT * FROM orders
    WHERE user_id = ? AND status = 'pending' AND payment_method = 'manual' AND created_at >= datetime('now', '-2 days')
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(userId) as unknown as OrderRecord) || null;
}

export function approveManualOrder(orderId: string, adminId: string, note?: string): { success: boolean; message?: string } {
  const order = getOrder(orderId);
  if (!order) return { success: false, message: "Buyurtma topilmadi." };
  if (order.status === 'completed') return { success: false, message: "Buyurtma allaqachon bajarilgan." };

  const comp = completeOrder(orderId, 'manual');
  if (!comp.success) return comp;

  if (dbInstance) {
    dbInstance.prepare(`
      UPDATE orders 
      SET reviewed_by = ?, reviewed_at = datetime('now'), admin_note = ?
      WHERE id = ?
    `).run(adminId, note || null, orderId);
  }
  return { success: true };
}

export function rejectManualOrder(orderId: string, adminId: string, reason?: string): { success: boolean; message?: string } {
  const order = getOrder(orderId);
  if (!order) return { success: false, message: "Buyurtma topilmadi." };
  if (order.status === 'completed') return { success: false, message: "Bajarilgan buyurtmani rad etib bo'lmaydi." };

  // Ikki admin birdan bossa, ikkinchisi foydalanuvchiga yana xabar yubormaydi
  const res = dbInstance.prepare(`
    UPDATE orders 
    SET status = 'cancelled', reviewed_by = ?, reviewed_at = datetime('now'), admin_note = ?
    WHERE id = ? AND status IN ('pending', 'pending_review')
  `).run(adminId, reason || null, orderId);
  return Number(res.changes) === 1 ? { success: true } : { success: false, message: 'Buyurtma allaqachon yopilgan.' };
}

/** Adashib rad etilgan chekni yana ko'rikka qaytaradi. */
export function reopenRejectedOrder(orderId: string): boolean {
  return Number(dbInstance.prepare(`
    UPDATE orders SET status = 'pending_review', reviewed_by = NULL, reviewed_at = NULL, admin_note = NULL
    WHERE id = ? AND status = 'cancelled' AND proof_image IS NOT NULL
  `).run(orderId).changes) === 1;
}

// Tarif darajasi (taqqoslash uchun)
export function getPlanLevel(plan: string): number {
  const levels: Record<string, number> = { free: 0, start: 1, pro: 2, master: 3 };
  return levels[plan] ?? 0;
}

// 6. TELEGRAM BROWSER AUTH TOKENS (Qat'iy Telegram orqali xavfsiz kirish)
//
// Oqim (login-CSRF / phishing'dan himoyalangan):
//  1. Brauzer so'raydi -> server `token` va `secret` (ikkalasi faqat shu brauzerda qoladi) hamda
//     `start_code` (qisqa, t.me havolasi orqali botga ketadi) beradi. Bazada faqat sha256(secret) saqlanadi.
//  2. Foydalanuvchi botda start_code bilan ochadi va [Tasdiqlash]/[Rad etish] tugmasini bosadi.
//  3. Brauzer token + secret bilan so'raydi; faqat secret mos kelsa va holat 'authorized' bo'lsa,
//     sessiya beriladi va token bir martalik 'consumed' bo'ladi.
import crypto from 'crypto';

export const AUTH_TOKEN_TTL_MS = 5 * 60 * 1000; // 5 daqiqa

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function createAuthToken(): AuthTokenRecord & { secret: string; start_code: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const secret = crypto.randomBytes(32).toString('hex');
  const startCode = crypto.randomBytes(24).toString('base64url'); // 32 belgi: "login_" bilan ham Telegram chegarasiga (64) sig'adi
  const now = Date.now();
  const expiresAt = now + AUTH_TOKEN_TTL_MS;

  dbInstance.prepare(`
    INSERT INTO auth_tokens (token, secret_hash, start_code, status, created_at, expires_at)
    VALUES (?, ?, ?, 'pending', ?, ?)
  `).run(token, hashSecret(secret), startCode, now, expiresAt);

  // Eskirgan yozuvlarni tozalash
  dbInstance.prepare('DELETE FROM auth_tokens WHERE expires_at < ?').run(now - 60 * 60 * 1000);

  return { token, secret, start_code: startCode, status: 'pending', created_at: now, expires_at: expiresAt };
}

export function getAuthToken(token: string): AuthTokenRecord | null {
  const row = dbInstance.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(token) as any;
  if (!row) return null;
  return {
    token: row.token,
    user_id: row.user_id,
    status: row.status,
    user_data: row.user_data ? JSON.parse(row.user_data) : undefined,
    created_at: row.created_at,
    expires_at: row.expires_at
  };
}

/** Botga havola orqali kelgan qisqa kod bo'yicha kirish so'rovi. */
export function getAuthTokenByStartCode(startCode: string): AuthTokenRecord | null {
  const row = dbInstance.prepare('SELECT token FROM auth_tokens WHERE start_code = ?').get(startCode) as any;
  return row ? getAuthToken(row.token) : null;
}

/** Bot ichida "Tasdiqlash" bosilganda chaqiriladi. Faqat 'pending' va muddati o'tmagan token tasdiqlanadi. */
export function authorizeAuthToken(token: string, userData: any): boolean {
  const rec = getAuthToken(token);
  if (!rec || rec.status !== 'pending' || rec.expires_at < Date.now()) return false;

  const savedUser = upsertUser({
    id: String(userData.id),
    first_name: userData.first_name || 'Foydalanuvchi',
    last_name: userData.last_name,
    username: userData.username,
    photo_url: userData.photo_url
  });

  const res = dbInstance.prepare(`
    UPDATE auth_tokens SET status = 'authorized', user_id = ?, user_data = ?
    WHERE token = ? AND status = 'pending' AND expires_at >= ?
  `).run(String(userData.id), JSON.stringify(savedUser), token, Date.now());
  return Number(res.changes) === 1;
}

/** Bot ichida "Rad etish" bosilganda chaqiriladi. */
export function rejectAuthToken(token: string): boolean {
  const res = dbInstance.prepare(`
    UPDATE auth_tokens SET status = 'rejected' WHERE token = ? AND status = 'pending'
  `).run(token);
  return Number(res.changes) === 1;
}

export type AuthPollResult =
  | { state: 'pending' | 'rejected' | 'expired' | 'invalid' }
  | { state: 'authorized'; user: UserRecord };

/**
 * Brauzer so'rovi: secret mos bo'lmasa 'invalid'. Muvaffaqiyatli bo'lsa token atomik tarzda
 * 'consumed' qilinadi — ikkinchi so'rov hech qachon sessiya olmaydi (1 martalik).
 */
export function pollAuthToken(token: string, secret: string): AuthPollResult {
  const row = dbInstance.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(token) as any;
  if (!row || !row.secret_hash) return { state: 'invalid' };

  const given = Buffer.from(hashSecret(secret), 'hex');
  const stored = Buffer.from(row.secret_hash, 'hex');
  if (given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) return { state: 'invalid' };

  if (row.status === 'consumed') return { state: 'invalid' };
  if (row.status === 'rejected') return { state: 'rejected' };
  if (row.expires_at < Date.now()) return { state: 'expired' };
  if (row.status !== 'authorized') return { state: 'pending' };

  const res = dbInstance.prepare(`
    UPDATE auth_tokens SET status = 'consumed' WHERE token = ? AND status = 'authorized' AND expires_at >= ?
  `).run(token, Date.now());
  if (Number(res.changes) !== 1) return { state: 'invalid' };

  const user = getUser(String(row.user_id));
  if (!user) return { state: 'invalid' };
  return { state: 'authorized', user };
}

// ===================================================
// 7. ADMIN PANEL BAZA FUNKSIYALARI (M2)
// ===================================================

export function addAuditLog(actorId: string, action: string, targetType: string, targetId: string, details?: any) {
  if (!dbInstance) return;
  try {
    const stmt = dbInstance.prepare(`
      INSERT INTO audit_log (id, actor_id, action, target_type, target_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    `);
    stmt.run(
      generateId(),
      actorId,
      action,
      targetType,
      targetId,
      details ? JSON.stringify(details) : null
    );
  } catch (err: any) {
    reportError('Admin amalini jurnalga yozish', err);
  }
}

/** created_at sekund aniqligida: ommaviy amalda yuzlab yozuv bitta sekundga tushadi, tartibni rowid belgilaydi. */
export function getAuditLogs(limit = 50, offset = 0) {
  if (!dbInstance) return [];
  try {
    const rows = dbInstance.prepare(`
      SELECT a.*, u.first_name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC, a.rowid DESC LIMIT ? OFFSET ?
    `).all(limit, offset);
    return rows.map((r: any) => ({
      ...r,
      details: r.details ? JSON.parse(r.details) : null
    }));
  } catch {
    return [];
  }
}

export function getAdminStats() {
  const empty = {
    totalUsers: 0, totalQuizzes: 0, totalAttempts: 0, totalOrders: 0, totalRevenue: 0, totalStars: 0,
    newUsersToday: 0, newUsers7d: 0, newUsers30d: 0,
    revenueToday: 0, revenue7d: 0, revenue30d: 0,
    aiUsageToday: 0, aiUsage7d: 0,
    pendingOrders: 0, openReports: 0,
    activeSubscriptions: { free: 0, start: 0, pro: 0, master: 0 } as Record<string, number>
  };
  if (!dbInstance) return empty;

  try {
    const one = (sql: string, ...args: any[]) => ((dbInstance.prepare(sql).get(...args) as any)?.c) || 0;
    const now = Date.now();
    const day = new Date().toISOString().slice(0, 10);
    const dayAgo = (n: number) => new Date(now - n * 86400000).toISOString().slice(0, 10);

    const totalUsers = one('SELECT count(*) AS c FROM users');
    const activeSubs: Record<string, number> = { free: 0, start: 0, pro: 0, master: 0 };
    // Hozir amal qilayotgan obuna: har foydalanuvchi uchun bitta (eng yuqori daraja)
    const subRows = dbInstance.prepare(`
      SELECT user_id, plan_id FROM subscriptions
      WHERE status IN ('active', 'scheduled') AND starts_at <= ? AND expires_at > ?
    `).all(now, now) as any[];
    const level: Record<string, number> = { start: 1, pro: 2, master: 3 };
    const best = new Map<string, string>();
    for (const r of subRows) {
      const cur = best.get(r.user_id);
      if (!cur || level[r.plan_id] > level[cur]) best.set(r.user_id, r.plan_id);
    }
    for (const plan of best.values()) if (plan in activeSubs) activeSubs[plan]++;
    activeSubs.free = Math.max(0, totalUsers - best.size);

    const sumRevenue = (sinceIso?: string) =>
      one(`SELECT COALESCE(sum(amount), 0) AS c FROM orders WHERE status = 'completed' AND payment_method <> 'stars' ${sinceIso ? 'AND completed_at >= ?' : ''}`, ...(sinceIso ? [sinceIso] : []));
    const iso = (n: number) => new Date(now - n * 86400000).toISOString().replace('T', ' ').slice(0, 19);

    return {
      totalUsers,
      totalQuizzes: one(`SELECT count(*) AS c FROM quizzes WHERE ${NOT_DELETED}`),
      totalAttempts: one('SELECT count(*) AS c FROM attempts'),
      totalOrders: one('SELECT count(*) AS c FROM orders'),
      totalRevenue: sumRevenue(),
      totalStars: one("SELECT COALESCE(sum(stars_amount), 0) AS c FROM orders WHERE status = 'completed' AND payment_method = 'stars'"),
      newUsersToday: one('SELECT count(*) AS c FROM users WHERE created_at >= ?', day),
      newUsers7d: one('SELECT count(*) AS c FROM users WHERE created_at >= ?', dayAgo(7)),
      newUsers30d: one('SELECT count(*) AS c FROM users WHERE created_at >= ?', dayAgo(30)),
      revenueToday: sumRevenue(day),
      revenue7d: sumRevenue(iso(7)),
      revenue30d: sumRevenue(iso(30)),
      aiUsageToday: one(`SELECT COALESCE(sum(count), 0) AS c FROM usage_counters WHERE feature = 'ai_generation' AND day = ?`, tashkentDay()),
      aiUsage7d: one(`SELECT COALESCE(sum(count), 0) AS c FROM usage_counters WHERE feature = 'ai_generation' AND day >= ?`, addDays(tashkentDay(), -7)),
      pendingOrders: one(`SELECT count(*) AS c FROM orders WHERE status = 'pending_review'`),
      openReports: one(`SELECT (SELECT count(*) FROM quiz_reports WHERE status = 'pending') + (SELECT count(DISTINCT note_id) FROM note_reports WHERE status = 'pending') AS c`),
      activeSubscriptions: activeSubs
    };
  } catch (err: any) {
    reportError('Admin statistikasi', err);
    return empty;
  }
}

/** Admin ro'yxatlari: `limit` va `offset` tashqaridan keladi, chegarasi shu yerda. */
const pageOf = (limit: number, offset: number): [number, number] => [Math.min(Math.max(Math.trunc(limit) || 30, 1), 200), Math.max(Math.trunc(offset) || 0, 0)];
/** Qidiruv matni LIKE uchun. "@ali" ham, "ali" ham topiladi. */
const likeOf = (q: string) => `%${q.trim().replace(/^@/, '').replace(/[\\%_]/g, '\\$&')}%`;

export type UserSegment = 'all' | 'paid' | 'banned';
export function listUsers({ q = '', segment = 'all', limit = 30, offset = 0 }: { q?: string; segment?: UserSegment; limit?: number; offset?: number } = {}): { users: any[]; total: number } {
  const like = likeOf(q);
  const where = `(id LIKE ? ESCAPE '\\' OR first_name LIKE ? ESCAPE '\\' OR last_name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\')` +
    (segment === 'banned' ? ' AND is_banned = 1' : segment === 'paid' ? ` AND subscription_plan <> 'free' AND subscription_expires_at > ${Date.now()}` : '');
  const args = [like, like, like, like];
  const users = dbInstance.prepare(`
    SELECT id, first_name, last_name, username, photo_url, role, subscription_plan, subscription_expires_at, created_at, is_banned, ban_reason, bot_blocked_at
    FROM users WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?
  `).all(...args, ...pageOf(limit, offset)) as any[];
  return { users, total: (dbInstance.prepare(`SELECT COUNT(*) AS c FROM users WHERE ${where}`).get(...args) as any).c };
}
export const searchUsers = (q = '', limit = 30, offset = 0) => listUsers({ q, limit, offset }).users;

/** Admin uchun bitta foydalanuvchi: to'lovlari, tariflari, testlari va oxirgi urinishlari. Savollar va javoblar kirmaydi. */
export function getUserOverview(userId: string) {
  const all = (sql: string) => dbInstance.prepare(sql).all(userId) as any[];
  const one = (sql: string) => (dbInstance.prepare(sql).get(userId) as any)?.v ?? null;
  return {
    user: dbInstance.prepare(`
      SELECT id, first_name, last_name, username, role, created_at, is_banned, ban_reason, bot_blocked_at, ai_limit_override FROM users WHERE id = ?
    `).get(userId) as any,
    orders: all('SELECT id, plan, amount, stars_amount, status, payment_method, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 10'),
    subscriptions: all('SELECT id, plan_id, status, source, starts_at, expires_at, note FROM subscriptions WHERE user_id = ? ORDER BY starts_at DESC LIMIT 10'),
    quizzes: all(`SELECT id, title, total_questions, visibility, created_at FROM quizzes WHERE user_id = ? AND ${NOT_DELETED} ORDER BY created_at DESC LIMIT 10`),
    quizCount: one(`SELECT COUNT(*) AS v FROM quizzes WHERE user_id = ? AND ${NOT_DELETED}`) as number,
    attemptCount: one("SELECT COUNT(*) AS v FROM attempts WHERE user_id = ? AND status = 'completed'") as number,
    lastAttemptAt: one('SELECT MAX(COALESCE(completed_at, started_at)) AS v FROM attempts WHERE user_id = ?') as string | null,
  };
}

export function listSubscriptions({ q = '', status = '', limit = 50, offset = 0 }: { q?: string; status?: string; limit?: number; offset?: number } = {}): { subscriptions: any[]; total: number } {
  const like = likeOf(q);
  const from = `
    FROM subscriptions s LEFT JOIN users u ON s.user_id = u.id
    WHERE (s.user_id LIKE ? ESCAPE '\\' OR u.first_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')${status ? ' AND s.status = ?' : ''}`;
  const args = [like, like, like, ...(status ? [status] : [])];
  return {
    subscriptions: dbInstance.prepare(`SELECT s.*, u.first_name, u.last_name, u.username ${from} ORDER BY s.created_at DESC, s.rowid DESC LIMIT ? OFFSET ?`).all(...args, ...pageOf(limit, offset)) as any[],
    total: (dbInstance.prepare(`SELECT COUNT(*) AS c ${from}`).get(...args) as any).c,
  };
}

const ORDER_SELECT = `
  SELECT o.*, u.first_name, u.last_name, u.username, r.first_name AS reviewer_name,
         (SELECT COUNT(*) FROM orders d WHERE d.proof_hash = o.proof_hash AND d.id <> o.id) AS same_proof
  FROM orders o LEFT JOIN users u ON o.user_id = u.id LEFT JOIN users r ON o.reviewed_by = r.id`;

/** Buyurtmalar. `counts`: qidiruvga mos buyurtmalar holati bo'yicha soni (holat filtri bunga ta'sir qilmaydi). */
export function listOrders({ q = '', status = '', limit = 50, offset = 0 }: { q?: string; status?: string; limit?: number; offset?: number } = {}): { orders: any[]; total: number; counts: Record<string, number> } {
  const like = likeOf(q);
  const where = `(o.id LIKE ? ESCAPE '\\' OR o.user_id LIKE ? ESCAPE '\\' OR u.first_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')`;
  const args = [like, like, like, like];
  const counts = Object.fromEntries((dbInstance.prepare(`
    SELECT o.status, COUNT(*) AS c FROM orders o LEFT JOIN users u ON o.user_id = u.id WHERE ${where} GROUP BY o.status
  `).all(...args) as any[]).map((r) => [r.status, r.c])) as Record<string, number>;
  const orders = dbInstance.prepare(`
    ${ORDER_SELECT} WHERE ${where}${status ? ' AND o.status = ?' : ''} ORDER BY o.created_at DESC, o.rowid DESC LIMIT ? OFFSET ?
  `).all(...args, ...(status ? [status] : []), ...pageOf(limit, offset)) as any[];
  return { orders, total: status ? counts[status] ?? 0 : Object.values(counts).reduce((a, b) => a + b, 0), counts };
}
export const getAllOrders = (status = '', limit = 50, offset = 0) => listOrders({ status, limit, offset }).orders;
export const getOrderForAdmin = (id: string) => (dbInstance.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(id) as any) || null;

/** Tushum kunlar bo'yicha (Toshkent kuni). To'lov bo'lmagan kun ham 0 bilan keladi. Qaytarilgan to'lov kirmaydi. */
export function revenueReport(days = 30) {
  const from = addDays(tashkentDay(), 1 - days);
  const sums = `
    SUM(CASE WHEN payment_method = 'stars' THEN 0 ELSE amount END) AS som,
    SUM(CASE WHEN payment_method = 'stars' THEN stars_amount ELSE 0 END) AS stars, COUNT(*) AS count`;
  const group = (key: string) => dbInstance.prepare(`
    SELECT ${key} AS key, ${sums} FROM orders
    WHERE status = 'completed' AND date(completed_at, '${SQL_TASHKENT}') >= ? GROUP BY 1 ORDER BY count DESC
  `).all(from) as { key: string; som: number; stars: number; count: number }[];
  const byDay = new Map(group(`date(completed_at, '${SQL_TASHKENT}')`).map((r) => [r.key, r]));
  return {
    days: Array.from({ length: days }, (_, i) => { const day = addDays(from, i); return { day, som: 0, stars: 0, count: 0, ...byDay.get(day), key: undefined }; }),
    methods: group('payment_method'),
    plans: group('plan'),
  };
}


// ===================================================
// 8. ADMIN V2 FUNKSIYALARI (M8)
// ===================================================

/** false: bunday foydalanuvchi yo'q */
export function banUser(userId: string, reason: string, adminId: string): boolean {
  if (!dbInstance.prepare('UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?').run(reason, userId).changes) return false;
  addAuditLog(adminId, 'ban_user', 'user', userId, { reason });
  return true;
}

export function unbanUser(userId: string, adminId: string): boolean {
  if (!dbInstance.prepare('UPDATE users SET is_banned = 0, ban_reason = NULL WHERE id = ?').run(userId).changes) return false;
  addAuditLog(adminId, 'unban_user', 'user', userId, {});
  return true;
}

export function bulkGrantSubscriptions(
  userIdsOrUsernames: string[],
  plan: 'start' | 'pro' | 'master',
  durationDays: number,
  adminId: string,
  reason: string
): { successCount: number; failureCount: number; results: any[] } {
  if (!dbInstance) return { successCount: 0, failureCount: 0, results: [] };

  const results: any[] = [];
  let successCount = 0;
  let failureCount = 0;

  for (let raw of userIdsOrUsernames) {
    const term = raw.trim().replace(/^@/, '');
    if (!term) continue;

    // User ID yoki username orqali topamiz
    const userRow = dbInstance.prepare(`
      SELECT id, first_name, username FROM users 
      WHERE id = ? OR username = ?
    `).get(term, term) as any;

    if (userRow) {
      const act = activateSubscription(userRow.id, plan, { source: 'admin_grant', grantedBy: adminId, customDays: durationDays, note: reason });
      if (!act.success) {
        results.push({ id: userRow.id, username: userRow.username, success: false, message: act.message });
        failureCount++;
        continue;
      }
      addAuditLog(adminId, 'bulk_grant', 'user', userRow.id, { plan, durationDays, reason });
      results.push({ id: userRow.id, username: userRow.username, success: true });
      successCount++;
    } else {
      results.push({ identifier: term, success: false, message: 'Foydalanuvchi topilmadi' });
      failureCount++;
    }
  }

  return { successCount, failureCount, results };
}

export type BroadcastSegment = 'all' | 'pro' | 'free';

/** Xabar oladiganlar: Telegram foydalanuvchilari (demo emas), ban qilinmagan va botni bloklamagan. */
export function getBroadcastRecipients(segment: BroadcastSegment = 'all'): string[] {
  const where = segment === 'pro' ? "AND subscription_plan IN ('pro', 'master')"
    : segment === 'free' ? "AND COALESCE(subscription_plan, 'free') = 'free'"
    : '';
  const rows = dbInstance.prepare(`
    SELECT id FROM users
    WHERE id NOT GLOB '*[^0-9]*' AND COALESCE(is_banned, 0) = 0 AND bot_blocked_at IS NULL ${where}
    ORDER BY rowid ASC
  `).all() as any[];
  return rows.map((r) => String(r.id));
}

export function markBotBlocked(userId: string): void {
  dbInstance.prepare("UPDATE users SET bot_blocked_at = datetime('now') WHERE id = ?").run(userId);
}

/** Foydalanuvchi botga yana yozdi: endi unga xabar yuborsa bo'ladi. */
export function clearBotBlocked(userId: string): void {
  dbInstance.prepare('UPDATE users SET bot_blocked_at = NULL WHERE id = ? AND bot_blocked_at IS NOT NULL').run(userId);
}

export function updateBroadcast(id: string, p: { sent: number; failed: number; status?: 'completed' | 'interrupted' }): void {
  dbInstance.prepare(`
    UPDATE broadcasts SET sent_count = ?, failed_count = ?, status = COALESCE(?, status),
      completed_at = CASE WHEN ? IS NULL THEN completed_at ELSE datetime('now') END
    WHERE id = ?
  `).run(p.sent, p.failed, p.status ?? null, p.status ?? null, id);
}

/** Server xabar yuborayotganda o'chib qolgan bo'lsa: holat "to'xtagan" deb yoziladi, qayta yuborilmaydi (ikki marta bormasin). */
export function recoverBroadcasts(): number {
  return Number(dbInstance.prepare("UPDATE broadcasts SET status = 'interrupted', completed_at = datetime('now') WHERE status = 'sending'").run().changes);
}

export function createBroadcast(adminId: string, message: string, segment = 'all', totalCount = 0): any {
  if (!dbInstance) return { id: generateId(), message, segment };
  const id = generateId();
  dbInstance.prepare(`
    INSERT INTO broadcasts (id, admin_id, message, segment, status, total_count, sent_count, failed_count, created_at, completed_at)
    VALUES (?, ?, ?, ?, 'sending', ?, 0, 0, datetime('now'), NULL)
  `).run(id, adminId, message, segment, totalCount);
  addAuditLog(adminId, 'broadcast_create', 'broadcast', id, { segment, totalCount });
  return { id, admin_id: adminId, message, segment, status: 'sending', total_count: totalCount, sent_count: 0, failed_count: 0 };
}

export function getBroadcasts(limit = 20): any[] {
  if (!dbInstance) return [];
  try {
    return dbInstance.prepare('SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT ?').all(limit);
  } catch {
    return [];
  }
}

export function getReportedQuizzes(limit = 50, offset = 0): any[] {
  if (!dbInstance) return [];
  try {
    const sql = `
      SELECT r.id as report_id, r.quiz_id, r.reporter_id, r.reason, r.status as report_status, r.created_at as reported_at,
             q.title as quiz_title, q.status as quiz_status, q.visibility, q.user_id as author_id, ${REPORTERS} AS reporters, ${REPORTERS} >= ${REPORT_HIDE_THRESHOLD} AS unlisted,
             u.first_name as author_name, u.username as author_username
      FROM quiz_reports r
      LEFT JOIN quizzes q ON r.quiz_id = q.id
      LEFT JOIN users u ON q.user_id = u.id
      ORDER BY r.created_at DESC
      LIMIT ? OFFSET ?
    `;
    return dbInstance.prepare(sql).all(limit, offset);
  } catch {
    return [];
  }
}

export function resolveReport(reportId: string, action: 'dismiss' | 'hide' | 'delete', adminId = 'admin'): boolean {
  if (!dbInstance) return true;
  try {
    const report = dbInstance.prepare('SELECT * FROM quiz_reports WHERE id = ?').get(reportId) as any;
    if (!report) return false;

    const title = (dbInstance.prepare('SELECT title FROM quizzes WHERE id = ?').get(report.quiz_id) as any)?.title;
    // Admin testni ko'rdi: qaror shu test ustidagi hamma ochiq shikoyatga tegishli
    dbInstance.prepare("UPDATE quiz_reports SET status = 'resolved' WHERE quiz_id = ? AND status = 'pending'").run(report.quiz_id);
    if (action === 'hide') dbInstance.prepare("UPDATE quizzes SET status = 'hidden_by_admin' WHERE id = ?").run(report.quiz_id);
    else if (action === 'delete') removeQuiz(report.quiz_id);

    addAuditLog(adminId, `resolve_report_${action}`, 'quiz_report', reportId, { quiz_id: report.quiz_id, title });
    return true;
  } catch {
    return false;
  }
}

export function featureQuiz(quizId: string, isFeatured: boolean): boolean {
  if (!dbInstance) return true;
  try {
    dbInstance.prepare('UPDATE quizzes SET is_featured = ? WHERE id = ?').run(isFeatured ? 1 : 0, quizId);
    return true;
  } catch {
    return false;
  }
}

export function hideQuiz(quizId: string, isHidden: boolean): boolean {
  if (!dbInstance) return true;
  try {
    const status = isHidden ? 'hidden_by_admin' : 'published';
    dbInstance.prepare(`UPDATE quizzes SET status = ? WHERE id = ? AND ${NOT_DELETED}`).run(status, quizId);
    return true;
  } catch {
    return false;
  }
}

export function createPromoCode(
  code: string,
  type: 'percent' | 'fixed' | 'free_days',
  value: number,
  planId?: string,
  maxUses = 100,
  /** 0: muddatsiz */
  expiresDays = 30
): any {
  if (!dbInstance) return { id: generateId(), code, type, value };
  const id = generateId();
  const cleanCode = code.trim().toUpperCase();
  const expiresAt = expiresDays > 0 ? Date.now() + expiresDays * 24 * 60 * 60 * 1000 : 0;
  dbInstance.prepare(`
    INSERT OR REPLACE INTO promo_codes (id, code, type, value, plan_id, max_uses, current_uses, expires_at, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, datetime('now'))
  `).run(id, cleanCode, type, value, planId || null, maxUses, expiresAt);
  return { id, code: cleanCode, type, value, plan_id: planId, max_uses: maxUses, expires_at: expiresAt };
}

export function getPromoCodes(): any[] {
  if (!dbInstance) return [];
  try {
    return dbInstance.prepare('SELECT * FROM promo_codes ORDER BY created_at DESC').all();
  } catch {
    return [];
  }
}

export function validatePromoCode(code: string, planId: string, userId?: string): {
  valid: boolean;
  discountAmount: number;
  freeDays?: number;
  promo?: any;
  message?: string;
} {
  if (!dbInstance) return { valid: false, discountAmount: 0, message: "Promokod topilmadi" };
  const clean = (code || '').trim().toUpperCase();
  const promo = dbInstance.prepare('SELECT * FROM promo_codes WHERE code = ? AND is_active = 1').get(clean) as any;
  if (!promo) {
    return { valid: false, discountAmount: 0, message: "Yaroqsiz promokod" };
  }
  if (promo.expires_at > 0 && promo.expires_at < Date.now()) {
    return { valid: false, discountAmount: 0, message: "Promokod muddati tugagan" };
  }
  if (promo.max_uses > 0 && promo.current_uses >= promo.max_uses) {
    return { valid: false, discountAmount: 0, message: "Promokod limiti to'lgan" };
  }
  if (userId) {
    const used = dbInstance.prepare('SELECT 1 FROM promo_redemptions WHERE promo_id = ? AND user_id = ?').get(promo.id, userId);
    if (used) return { valid: false, discountAmount: 0, message: "Bu promokodni avval ishlatgansiz" };
  }
  if (promo.plan_id && promo.plan_id !== planId) {
    return { valid: false, discountAmount: 0, message: `Ushbu promokod faqat ${promo.plan_id} tarifi uchun amal qiladi` };
  }

  const plan = (PRICING_PLANS as any)[planId];
  const planPrice = plan?.price || 0;
  let discountAmount = 0;
  let freeDays = 0;

  if (promo.type === 'percent') {
    discountAmount = Math.round((planPrice * promo.value) / 100);
  } else if (promo.type === 'fixed') {
    discountAmount = Math.min(planPrice, promo.value);
  } else if (promo.type === 'free_days') {
    freeDays = promo.value;
  }

  return { valid: true, discountAmount, freeDays, promo };
}

export const promoCodeById = (id: string): string | undefined => (dbInstance?.prepare('SELECT code FROM promo_codes WHERE id = ?').get(id) as any)?.code;

export function deletePromoCode(id: string): boolean {
  if (!dbInstance) return true;
  try {
    const res = dbInstance.prepare('DELETE FROM promo_codes WHERE id = ?').run(id);
    return res.changes > 0;
  } catch {
    return false;
  }
}

/** CSV katagi. "=", "+", "-", "@" bilan boshlangan ism Excel'da formula bo'lib ishlab ketmasin: oldiga apostrof qo'yiladi. */
const csvCell = (v: unknown) => {
  const text = String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};
const csvOf = (header: string, rows: any[]) => `${header}\n${rows.map((r) => header.split(',').map((k) => (typeof r[k] === 'number' ? r[k] : csvCell(r[k]))).join(',')).join('\n')}`;

export const exportUsersCsv = () => csvOf('id,first_name,username,role,subscription_plan,created_at',
  dbInstance.prepare("SELECT id, first_name, username, role, COALESCE(subscription_plan, 'free') AS subscription_plan, created_at FROM users").all());

export const exportQuizzesCsv = () => csvOf('id,title,category,total_questions,visibility,status,views_count,created_at',
  dbInstance.prepare(`
    SELECT id, title, COALESCE(category, 'Umumiy') AS category, COALESCE(total_questions, 0) AS total_questions, COALESCE(visibility, 'public') AS visibility,
           COALESCE(status, 'published') AS status, COALESCE(views_count, 0) AS views_count, created_at FROM quizzes
  `).all());

export const exportOrdersCsv = () => csvOf('id,created_at,completed_at,user_id,first_name,username,plan,amount,stars_amount,discount,promo_code,payment_method,status,reviewed_by,admin_note',
  dbInstance.prepare('SELECT o.*, u.first_name, u.username FROM orders o LEFT JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC').all());


/** Promo ishlatilganini yozadi (har foydalanuvchi bitta promokodni bir marta). Tranzaksiya ichida chaqiriladi. */
export function recordPromoRedemption(code: string, userId: string, orderId?: string): boolean {
  const promo = dbInstance.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code.trim().toUpperCase()) as any;
  if (!promo) return false;
  const ins = dbInstance.prepare('INSERT OR IGNORE INTO promo_redemptions (id, promo_id, user_id, order_id) VALUES (?, ?, ?, ?)')
    .run(crypto.randomUUID(), promo.id, userId, orderId || null);
  if (Number(ins.changes) !== 1) return false;
  dbInstance.prepare('UPDATE promo_codes SET current_uses = current_uses + 1 WHERE id = ?').run(promo.id);
  return true;
}

/** 'free_days' promokodni faollashtirish: obuna activateSubscription (source=promo) orqali beriladi. */
export function redeemFreeDaysPromo(userId: string, code: string): { success: boolean; message: string; plan?: string; days?: number } {
  const clean = (code || '').trim().toUpperCase();
  const promo = dbInstance.prepare('SELECT * FROM promo_codes WHERE code = ? AND is_active = 1').get(clean) as any;
  if (!promo) return { success: false, message: "Yaroqsiz promokod" };
  if (promo.type !== 'free_days') return { success: false, message: "Bu promokod chegirma uchun — to'lov paytida kiriting." };
  const plan = (promo.plan_id || 'start') as 'start' | 'pro' | 'master';
  const chk = validatePromoCode(clean, plan, userId);
  if (!chk.valid) return { success: false, message: chk.message || "Promokod yaroqsiz" };
  const days = Math.max(1, Math.round(Number(promo.value)));
  try {
    return inTransaction(() => {
      if (!recordPromoRedemption(clean, userId)) return { success: false, message: "Bu promokodni avval ishlatgansiz" };
      const act = activateSubscription(userId, plan, { source: 'promo', customDays: days, note: `Promo: ${clean}` });
      if (!act.success) throw new Error(act.message || 'Obuna faollashtirilmadi');
      return { success: true, message: `${PRICING_PLANS[plan].name} tarifi ${days} kunga faollashtirildi!`, plan, days };
    });
  } catch (e: any) {
    return { success: false, message: e.message };
  }
}

export function updatePromoCode(id: string, patch: { isActive?: boolean; maxUses?: number; expiresAt?: number; value?: number }): boolean {
  const sets: string[] = [];
  const vals: any[] = [];
  if (patch.isActive !== undefined) { sets.push('is_active = ?'); vals.push(patch.isActive ? 1 : 0); }
  if (patch.maxUses !== undefined) { sets.push('max_uses = ?'); vals.push(patch.maxUses); }
  if (patch.expiresAt !== undefined) { sets.push('expires_at = ?'); vals.push(patch.expiresAt); }
  if (patch.value !== undefined) { sets.push('value = ?'); vals.push(patch.value); }
  if (!sets.length) return false;
  vals.push(id);
  return Number(dbInstance.prepare(`UPDATE promo_codes SET ${sets.join(', ')} WHERE id = ?`).run(...vals).changes) > 0;
}


/** To'lov hodisasini `payments` jadvaliga yozadi (audit/solishtirish uchun). Dublikat (provider, tx) e'tiborsiz. */
export function recordPayment(data: {
  orderId: string;
  userId: string;
  provider: 'click' | 'payme' | 'telegram' | 'manual';
  providerTxId?: string | null;
  amountTiyin: number;
  status: 'created' | 'paid' | 'cancelled' | 'refunded' | 'failed';
  raw?: unknown;
}): void {
  dbInstance.prepare(`
    INSERT OR IGNORE INTO payments (id, order_id, user_id, provider, provider_tx_id, amount_tiyin, status, raw)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), data.orderId, data.userId, data.provider, data.providerTxId ?? null, data.amountTiyin, data.status,
    data.raw === undefined ? null : JSON.stringify(data.raw).slice(0, 4000));
}

export function markPayment(provider: string, providerTxId: string, status: string): void {
  dbInstance.prepare('UPDATE payments SET status = ? WHERE provider = ? AND provider_tx_id = ?').run(status, provider, providerTxId);
}

export function markOrderRefunded(orderId: string): boolean {
  return Number(dbInstance.prepare(`UPDATE orders SET status = 'refunded' WHERE id = ? AND status = 'completed'`).run(orderId).changes) === 1;
}
