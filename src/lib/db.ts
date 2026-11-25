import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { activateSubscription } from './entitlements.ts';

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
  xp?: number;
  is_banned?: number;
  ban_reason?: string | null;
  created_at?: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  plan: 'start' | 'pro' | 'master';
  amount: number;
  status: 'pending' | 'pending_review' | 'completed' | 'cancelled';
  payment_method: 'click' | 'payme' | 'telegram' | 'manual' | 'demo';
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

export interface QuestionRecord {
  id?: string;
  quiz_id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
  order_num?: number;
}

export interface QuizRecord {
  id: string;
  user_id: string;
  title: string;
  subject?: string;
  source_type: 'hemis' | 'gemini' | 'manual';
  total_questions: number;
  time_limit_minutes: number; // 0 = cheklovsiz
  is_public: number; // 1 = public, 0 = private
  slug?: string;
  visibility?: 'public' | 'unlisted' | 'private';
  status?: 'draft' | 'published' | 'hidden_by_admin';
  category?: string;
  views_count?: number;
  forked_from?: string;
  is_featured?: number;
  questions?: QuestionRecord[];
  author_name?: string;
  created_at?: string;
}

export interface AttemptRecord {
  id: string;
  user_id: string;
  quiz_id: string;
  mode?: 'study' | 'exam' | 'retry_wrong';
  status?: 'in_progress' | 'completed' | 'expired';
  started_at?: string;
  deadline_at?: string;
  completed_at?: string;
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds: number;
  answers_given: (number | null)[];
  question_order?: number[];
  wrong_questions?: any[];
  quiz_title?: string;
}

let dbInstance: any = null;
let useJsonFallback = false;

export function getDatabase() {
  return dbInstance;
}

export function generateId(): string {
  return crypto.randomUUID();
}

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
const JSON_DB_FILE = path.join(DATA_DIR, 'quizgen_store.json');
const SQLITE_DB_FILE = path.join(DATA_DIR, 'quizgen.db');

interface JsonStore {
  users: Record<string, UserRecord>;
  quizzes: Record<string, QuizRecord>;
  questions: Record<string, QuestionRecord[]>;
  attempts: Record<string, AttemptRecord>;
  orders: Record<string, OrderRecord>;
  authTokens: Record<string, AuthTokenRecord>;
}

let memoryStore: JsonStore = {
  users: {},
  quizzes: {},
  questions: {},
  attempts: {},
  orders: {},
  authTokens: {}
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadJsonStore() {
  try {
    ensureDataDir();
    if (fs.existsSync(JSON_DB_FILE)) {
      const content = fs.readFileSync(JSON_DB_FILE, 'utf8');
      memoryStore = JSON.parse(content);
    }
  } catch (err) {
    console.warn("JSON store load error:", err);
  }
}

function saveJsonStore() {
  try {
    ensureDataDir();
    fs.writeFileSync(JSON_DB_FILE, JSON.stringify(memoryStore, null, 2), 'utf8');
  } catch (err) {
    console.warn("JSON store save error:", err);
  }
}

// Database inicializatsiyasi
export function initDatabase() {
  ensureDataDir();

  try {
    const { DatabaseSync } = require('node:sqlite');
    dbInstance = new DatabaseSync(SQLITE_DB_FILE);

    // WAL rejimi va busy_timeout bir nechta ulanishlar bloklanishini oldini oladi
    dbInstance.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
    `);

    dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        first_name TEXT NOT NULL,
        last_name TEXT,
        username TEXT,
        photo_url TEXT,
        role TEXT DEFAULT 'student',
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        subject TEXT DEFAULT 'Umumiy',
        source_type TEXT DEFAULT 'hemis',
        total_questions INTEGER DEFAULT 0,
        time_limit_minutes INTEGER DEFAULT 0,
        is_public INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        quiz_id TEXT NOT NULL,
        question_text TEXT NOT NULL,
        options TEXT NOT NULL,
        correct_answer INTEGER NOT NULL,
        explanation TEXT,
        order_num INTEGER DEFAULT 0,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        quiz_id TEXT NOT NULL,
        score INTEGER NOT NULL,
        total INTEGER NOT NULL,
        percentage REAL NOT NULL,
        time_spent_seconds INTEGER DEFAULT 0,
        answers_given TEXT NOT NULL,
        mode TEXT DEFAULT 'exam',
        status TEXT DEFAULT 'completed',
        started_at TEXT DEFAULT (datetime('now')),
        deadline_at TEXT DEFAULT NULL,
        question_order TEXT DEFAULT NULL,
        wrong_questions TEXT DEFAULT NULL,
        completed_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id)
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        plan TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        payment_method TEXT NOT NULL DEFAULT 'demo',
        created_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS auth_tokens (
        token TEXT PRIMARY KEY,
        secret_hash TEXT,
        user_id TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        user_data TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        price_tiyin INTEGER NOT NULL,
        duration_days INTEGER NOT NULL,
        entitlements TEXT NOT NULL,
        is_active INTEGER DEFAULT 1,
        is_public INTEGER DEFAULT 1,
        sort INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS saved_quizzes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        quiz_id TEXT NOT NULL,
        folder_id TEXT DEFAULT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, quiz_id),
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS library_folders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT DEFAULT '#3b82f6',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS quiz_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        quiz_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        starts_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        source TEXT NOT NULL DEFAULT 'payment',
        order_id TEXT,
        granted_by TEXT,
        note TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS usage_counters (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        feature TEXT NOT NULL,
        day TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        UNIQUE(user_id, feature, day)
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        actor_id TEXT,
        action TEXT NOT NULL,
        target_type TEXT,
        target_id TEXT,
        details TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payme_transactions (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        state INTEGER NOT NULL DEFAULT 1,
        amount INTEGER NOT NULL,
        create_time INTEGER NOT NULL,
        perform_time INTEGER DEFAULT 0,
        cancel_time INTEGER DEFAULT 0,
        reason INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (order_id) REFERENCES orders(id)
      );

      CREATE TABLE IF NOT EXISTS click_transactions (
        click_trans_id TEXT PRIMARY KEY,
        service_id INTEGER NOT NULL,
        click_paydoc_id TEXT,
        merchant_trans_id TEXT NOT NULL,
        amount REAL NOT NULL,
        action INTEGER NOT NULL,
        error INTEGER DEFAULT 0,
        error_note TEXT,
        sign_time TEXT,
        status TEXT NOT NULL DEFAULT 'prepare',
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS broadcasts (
        id TEXT PRIMARY KEY,
        admin_id TEXT NOT NULL,
        message TEXT NOT NULL,
        segment TEXT NOT NULL DEFAULT 'all',
        status TEXT NOT NULL DEFAULT 'completed',
        total_count INTEGER NOT NULL DEFAULT 0,
        sent_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS promo_codes (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        type TEXT NOT NULL DEFAULT 'percent',
        value REAL NOT NULL DEFAULT 10,
        plan_id TEXT DEFAULT NULL,
        max_uses INTEGER NOT NULL DEFAULT 100,
        current_uses INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      );
    `);

    // Foydalanuvchilar jadvaliga obuna ustunlarini qo'shish (agar bo'lmasa)
    const userCols = [
      'subscription_plan TEXT DEFAULT "free"',
      'subscription_expires_at INTEGER DEFAULT 0',
      'ai_tests_today INTEGER DEFAULT 0',
      'last_ai_date TEXT DEFAULT ""',
      'is_banned INTEGER DEFAULT 0',
      'ban_reason TEXT DEFAULT NULL'
    ];
    for (const col of userCols) {
      try {
        dbInstance.exec(`ALTER TABLE users ADD COLUMN ${col}`);
      } catch (e) {
        // Ustun allaqachon mavjud bo'lsa xatolik e'tiborga olinmaydi
      }
    }

    // Buyurtmalar jadvaliga chek/moderatsiya ustunlarini qo'shish (agar bo'lmasa)
    const orderCols = [
      'proof_image TEXT DEFAULT NULL',
      'admin_note TEXT DEFAULT NULL',
      'reviewed_by TEXT DEFAULT NULL',
      'reviewed_at TEXT DEFAULT NULL'
    ];
    for (const col of orderCols) {
      try {
        dbInstance.exec(`ALTER TABLE orders ADD COLUMN ${col}`);
      } catch (e) {}
    }

    // Urinishlar jadvaliga rejim, holat va taymer ustunlarini qo'shish (M5)
    const attemptCols = [
      'mode TEXT DEFAULT "exam"',
      'status TEXT DEFAULT "completed"',
      'started_at TEXT DEFAULT NULL',
      'deadline_at TEXT DEFAULT NULL',
      'question_order TEXT DEFAULT NULL',
      'wrong_questions TEXT DEFAULT NULL'
    ];
    for (const col of attemptCols) {
      try {
        dbInstance.exec(`ALTER TABLE attempts ADD COLUMN ${col}`);
      } catch (e) {}
    }

    // Foydalanuvchilarga streak va XP ustunlarini qo'shish (M5)
    const gamificationCols = [
      'streak_days INTEGER DEFAULT 0',
      'streak_updated_on TEXT DEFAULT NULL',
      'xp INTEGER DEFAULT 0'
    ];
    for (const col of gamificationCols) {
      try {
        dbInstance.exec(`ALTER TABLE users ADD COLUMN ${col}`);
      } catch (e) {}
    }

    // Testlar jadvaliga slug, visibility, category, views ustunlarini qo'shish (M6)
    const quizCols = [
      'slug TEXT DEFAULT NULL',
      'visibility TEXT DEFAULT "public"',
      'status TEXT DEFAULT "published"',
      'category TEXT DEFAULT "Umumiy"',
      'views_count INTEGER DEFAULT 0',
      'forked_from TEXT DEFAULT NULL',
      'is_featured INTEGER DEFAULT 0'
    ];
    for (const col of quizCols) {
      try {
        dbInstance.exec(`ALTER TABLE quizzes ADD COLUMN ${col}`);
      } catch (e) {}
    }

    try {
      dbInstance.exec(`ALTER TABLE auth_tokens ADD COLUMN secret_hash TEXT`);
    } catch (e) {}

    try {
      dbInstance.exec(`ALTER TABLE library_folders ADD COLUMN color TEXT DEFAULT '#3b82f6'`);
    } catch (e) {}

    console.log("SQLite ma'lumotlar bazasi muvaffaqiyatli ulandi: " + SQLITE_DB_FILE);
  } catch (err) {
    console.warn("node:sqlite xatosi, JSON fallback faollashtirildi:", err);
    useJsonFallback = true;
    loadJsonStore();
  }
}

// 1. FOYDALANUVCHILAR (Users)
export function upsertUser(user: UserRecord): UserRecord {
  if (useJsonFallback || !dbInstance) {
    const existing: Partial<UserRecord> = memoryStore.users[user.id] || {};
    const updated: UserRecord = {
      ...existing,
      ...user,
      created_at: existing.created_at || new Date().toISOString()
    };
    memoryStore.users[user.id] = updated;
    saveJsonStore();
    return updated;
  }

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
  if (useJsonFallback || !dbInstance) {
    return memoryStore.users[id] || null;
  }
  const row = dbInstance.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return (row as UserRecord) || null;
}

export function generateSlug(title: string, id: string): string {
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
export function createQuiz(quiz: QuizRecord, questions: QuestionRecord[]): QuizRecord {
  const quizId = quiz.id || generateId();
  const now = new Date().toISOString();
  const slug = quiz.slug || generateSlug(quiz.title, quizId);
  const category = quiz.category || quiz.subject || 'Umumiy';
  const visibility = quiz.visibility || (quiz.is_public === 0 ? 'private' : 'public');

  if (useJsonFallback || !dbInstance) {
    const record: QuizRecord = {
      ...quiz,
      id: quizId,
      slug,
      category,
      visibility,
      total_questions: questions.length,
      created_at: now
    };
    memoryStore.quizzes[quizId] = record;
    memoryStore.questions[quizId] = questions.map((q, idx) => ({
      ...q,
      order_num: idx,
      quiz_id: quizId
    }));
    saveJsonStore();
    return { ...record, questions };
  }

  const insertQuiz = dbInstance.prepare(`
    INSERT INTO quizzes (
      id, user_id, title, subject, source_type, total_questions, time_limit_minutes,
      is_public, slug, visibility, status, category, views_count, is_featured, forked_from, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  insertQuiz.run(
    quizId,
    quiz.user_id,
    quiz.title,
    quiz.subject || 'Umumiy',
    quiz.source_type || 'hemis',
    questions.length,
    quiz.time_limit_minutes || 0,
    quiz.is_public !== undefined ? quiz.is_public : 1,
    slug,
    visibility,
    quiz.status || 'published',
    category,
    quiz.views_count || 0,
    quiz.is_featured || 0,
    quiz.forked_from || null
  );

  const insertQuestion = dbInstance.prepare(`
    INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, explanation, order_num)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  questions.forEach((q, idx) => {
    const qId = `${quizId}_q${idx + 1}_${generateId().substring(0, 6)}`;
    insertQuestion.run(
      qId,
      quizId,
      q.question || (q as any).question_text || '',
      JSON.stringify(q.options || []),
      q.correctAnswer !== undefined ? q.correctAnswer : ((q as any).correct_answer ?? 0),
      q.explanation || null,
      idx
    );
  });

  return getQuiz(quizId) || quiz;
}

export function getQuiz(id: string): QuizRecord | null {
  if (useJsonFallback || !dbInstance) {
    const q = memoryStore.quizzes[id];
    if (!q) return null;
    return {
      ...q,
      questions: memoryStore.questions[id] || []
    };
  }

  const quiz = dbInstance.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as QuizRecord;
  if (!quiz) return null;

  const rows = dbInstance.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_num ASC').all(id) as any[];
  const questions: QuestionRecord[] = rows.map(r => ({
    id: r.id,
    quiz_id: r.quiz_id,
    question: r.question_text,
    options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options,
    correctAnswer: r.correct_answer,
    explanation: r.explanation,
    order_num: r.order_num
  }));

  return {
    ...quiz,
    questions
  };
}

// Testdagi savollarni alohida olish (quiz bilan birgalikda emas)
export function getQuizQuestions(quizId: string): QuestionRecord[] {
  if (useJsonFallback || !dbInstance) {
    return memoryStore.questions[quizId] || [];
  }

  const rows = dbInstance.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_num ASC').all(quizId) as any[];
  return rows.map(r => ({
    id: r.id,
    quiz_id: r.quiz_id,
    question: r.question_text,
    options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options,
    correctAnswer: r.correct_answer,
    explanation: r.explanation,
    order_num: r.order_num
  }));
}

export function getUserQuizzes(userId: string): QuizRecord[] {
  if (useJsonFallback || !dbInstance) {
    return Object.values(memoryStore.quizzes)
      .filter(q => q.user_id === userId)
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }

  const rows = dbInstance.prepare('SELECT * FROM quizzes WHERE user_id = ? ORDER BY created_at DESC').all(userId) as QuizRecord[];
  return rows;
}

export function getPublicQuizzes(limit = 20): QuizRecord[] {
  if (useJsonFallback || !dbInstance) {
    return Object.values(memoryStore.quizzes)
      .filter(q => q.is_public === 1)
      .slice(0, limit);
  }

  const rows = dbInstance.prepare('SELECT * FROM quizzes WHERE is_public = 1 ORDER BY created_at DESC LIMIT ?').all(limit) as QuizRecord[];
  return rows;
}

export function updateQuiz(id: string, quizData: Partial<QuizRecord>, questions?: QuestionRecord[]): QuizRecord | null {
  const existing = getQuiz(id);
  if (!existing) return null;

  if (useJsonFallback || !dbInstance) {
    memoryStore.quizzes[id] = {
      ...existing,
      ...quizData,
      total_questions: questions ? questions.length : existing.total_questions
    };
    if (questions) {
      memoryStore.questions[id] = questions;
    }
    saveJsonStore();
    return getQuiz(id);
  }

  if (quizData.title || quizData.subject || quizData.time_limit_minutes !== undefined) {
    dbInstance.prepare(`
      UPDATE quizzes SET
        title = COALESCE(?, title),
        subject = COALESCE(?, subject),
        time_limit_minutes = COALESCE(?, time_limit_minutes),
        is_public = COALESCE(?, is_public),
        visibility = CASE WHEN ? IS NULL THEN visibility WHEN ? = 1 THEN 'public' ELSE 'private' END,
        total_questions = ?
      WHERE id = ?
    `).run(
      quizData.title || null,
      quizData.subject || null,
      quizData.time_limit_minutes !== undefined ? quizData.time_limit_minutes : null,
      quizData.is_public !== undefined ? quizData.is_public : null,
      quizData.is_public !== undefined ? quizData.is_public : null,
      quizData.is_public !== undefined ? quizData.is_public : null,
      questions ? questions.length : existing.total_questions,
      id
    );
  }

  if (questions) {
    dbInstance.prepare('DELETE FROM questions WHERE quiz_id = ?').run(id);
    const insertQuestion = dbInstance.prepare(`
      INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, explanation, order_num)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    questions.forEach((q, idx) => {
      insertQuestion.run(
        q.id || `${id}_q${idx + 1}`,
        id,
        q.question,
        JSON.stringify(q.options),
        q.correctAnswer,
        q.explanation || null,
        idx
      );
    });
  }

  return getQuiz(id);
}

export function deleteQuiz(id: string, userId: string): boolean {
  if (useJsonFallback || !dbInstance) {
    const q = memoryStore.quizzes[id];
    if (q && q.user_id === userId) {
      delete memoryStore.quizzes[id];
      delete memoryStore.questions[id];
      saveJsonStore();
      return true;
    }
    return false;
  }

  const result = dbInstance.prepare('DELETE FROM quizzes WHERE id = ? AND user_id = ?').run(id, userId);
  dbInstance.prepare('DELETE FROM questions WHERE quiz_id = ?').run(id);
  return result.changes > 0;
}

// ===================================================
// KUTUBXONA MODULI (M6 — Library Moduli)
// ===================================================

// 1. Kutubxonaga saqlash
export function saveQuizToLibrary(userId: string, quizId: string, folderId?: string): { success: boolean; message?: string } {
  if (useJsonFallback || !dbInstance) {
    return { success: true };
  }

  // Allaqachon saqlanganmi?
  const existing = dbInstance.prepare('SELECT id FROM saved_quizzes WHERE user_id = ? AND quiz_id = ?').get(userId, quizId);
  if (existing) {
    return { success: true, message: "Test allaqachon kutubxonangizda mavjud." };
  }

  // Saqlash limiti (Tarif bo'yicha)
  const countRow = dbInstance.prepare('SELECT COUNT(*) as count FROM saved_quizzes WHERE user_id = ?').get(userId) as any;
  const currentCount = countRow ? countRow.count : 0;
  
  const user = getUser(userId);
  const plan = user?.subscription_plan || 'free';
  let maxSaves = 20;
  if (plan === 'start') maxSaves = 50;
  if (plan === 'pro') maxSaves = 200;
  if (plan === 'master') maxSaves = 99999;

  if (currentCount >= maxSaves) {
    return { 
      success: false, 
      message: `Tarifingiz (${plan.toUpperCase()}) bo'yicha kutubxonada saqlash limitingiz (${maxSaves} ta) to'lgan. Limitni oshirish uchun tarifingizni yangilang.` 
    };
  }

  const id = generateId();
  dbInstance.prepare(`
    INSERT INTO saved_quizzes (id, user_id, quiz_id, folder_id, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `).run(id, userId, quizId, folderId || null);

  return { success: true, message: "Test kutubxonangizga muvaffaqiyatli saqlandi." };
}

// 2. Kutubxonadan olib tashlash
export function removeQuizFromLibrary(userId: string, quizId: string): boolean {
  if (useJsonFallback || !dbInstance) return true;
  const res = dbInstance.prepare('DELETE FROM saved_quizzes WHERE user_id = ? AND quiz_id = ?').run(userId, quizId);
  return res.changes > 0;
}

// 3. Test foydalanuvchi tomonidan saqlanganmi tekshirish
export function isQuizSavedByUser(userId: string, quizId: string): boolean {
  if (useJsonFallback || !dbInstance) return false;
  const row = dbInstance.prepare('SELECT id FROM saved_quizzes WHERE user_id = ? AND quiz_id = ?').get(userId, quizId);
  return Boolean(row);
}

// 4. Foydalanuvchi saqlagan barcha testlar
export function getUserSavedQuizzes(userId: string): any[] {
  if (useJsonFallback || !dbInstance) return [];
  const rows = dbInstance.prepare(`
    SELECT s.id as save_id, s.folder_id, s.created_at as saved_at,
           q.id, q.title, q.subject, q.category, q.total_questions, q.time_limit_minutes,
           q.slug, q.visibility, q.status, q.source_type, q.created_at,
           u.first_name as author_name, u.username as author_username,
           f.name as folder_name,
           (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id) as attempts_count
    FROM saved_quizzes s
    JOIN quizzes q ON s.quiz_id = q.id
    LEFT JOIN users u ON q.user_id = u.id
    LEFT JOIN library_folders f ON s.folder_id = f.id
    WHERE s.user_id = ?
    ORDER BY s.created_at DESC
  `).all(userId) as any[];

  return rows;
}

// 5. Ommaviy testlarni qidirish va filtrlash
export function searchPublicQuizzes(params: {
  q?: string;
  category?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}): any[] {
  if (useJsonFallback || !dbInstance) {
    return Object.values(memoryStore.quizzes).filter(q => q.is_public === 1);
  }

  const limit = params.limit || 20;
  const offset = params.offset || 0;
  const conditions: string[] = [
    "(q.is_public = 1 OR q.visibility = 'public')",
    "(q.status != 'hidden_by_admin' AND (q.status = 'published' OR q.status = 'active' OR q.status IS NULL))"
  ];
  const queryParams: any[] = [];

  if (params.q) {
    conditions.push("(q.title LIKE ? OR q.subject LIKE ? OR q.category LIKE ?)");
    const searchTerm = `%${params.q}%`;
    queryParams.push(searchTerm, searchTerm, searchTerm);
  }

  if (params.category && params.category !== 'all' && params.category !== 'Barchasi') {
    conditions.push("(q.category = ? OR q.subject = ?)");
    queryParams.push(params.category, params.category);
  }

  let orderBy = "q.created_at DESC";
  if (params.sort === 'popular') {
    orderBy = "q.views_count DESC, q.created_at DESC";
  } else if (params.sort === 'most_played') {
    orderBy = "attempts_count DESC, q.created_at DESC";
  } else if (params.sort === 'questions') {
    orderBy = "q.total_questions DESC";
  }

  const sql = `
    SELECT q.*, 
           u.first_name as author_name, u.username as author_username,
           (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id) as attempts_count,
           (SELECT ROUND(AVG(percentage)) FROM attempts a WHERE a.quiz_id = q.id AND (a.status = 'completed' OR a.status IS NULL)) as avg_score
    FROM quizzes q
    LEFT JOIN users u ON q.user_id = u.id
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  queryParams.push(limit, offset);

  return dbInstance.prepare(sql).all(...queryParams) as any[];
}

// 6. Tanlangan (Featured) testlar
export function getFeaturedQuizzes(limit = 6): any[] {
  if (useJsonFallback || !dbInstance) return [];
  const rows = dbInstance.prepare(`
    SELECT q.*, u.first_name as author_name,
           (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id) as attempts_count
    FROM quizzes q
    LEFT JOIN users u ON q.user_id = u.id
    WHERE (q.is_featured = 1 OR q.total_questions >= 20) 
      AND (q.is_public = 1 OR q.visibility = 'public')
      AND (q.status != 'hidden_by_admin' AND (q.status = 'published' OR q.status = 'active' OR q.status IS NULL))
    ORDER BY q.views_count DESC, q.created_at DESC
    LIMIT ?
  `).all(limit) as any[];
  return rows;
}

// 7. Slug yoki ID bo'yicha testni olish
export function getQuizBySlug(slugOrId: string): QuizRecord | null {
  if (useJsonFallback || !dbInstance) {
    return memoryStore.quizzes[slugOrId] || null;
  }

  let quiz = dbInstance.prepare(`
    SELECT q.*, u.first_name as author_name, u.username as author_username
    FROM quizzes q
    LEFT JOIN users u ON q.user_id = u.id
    WHERE q.slug = ? OR q.id = ?
  `).get(slugOrId, slugOrId) as QuizRecord;

  if (!quiz) return null;

  // Ko'rishlar sonini oshirish
  try {
    dbInstance.prepare('UPDATE quizzes SET views_count = COALESCE(views_count, 0) + 1 WHERE id = ?').run(quiz.id);
  } catch (e) {}

  const rows = dbInstance.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_num ASC').all(quiz.id) as any[];
  const questions: QuestionRecord[] = rows.map(r => ({
    id: r.id,
    quiz_id: r.quiz_id,
    question: r.question_text,
    options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options,
    correctAnswer: r.correct_answer,
    explanation: r.explanation,
    order_num: r.order_num
  }));

  return {
    ...quiz,
    questions
  };
}

// 8. Testdan nusxa olish (Fork)
export function forkQuiz(arg1: string, arg2: string): QuizRecord | null {
  const q1 = getQuiz(arg1);
  const q2 = getQuiz(arg2);
  let original: QuizRecord | null = null;
  let userId = '';

  if (q1 && !q2) {
    original = q1;
    userId = arg2;
  } else {
    original = q2 || q1;
    userId = arg1;
  }

  if (!original || !original.questions || original.questions.length === 0) {
    return null;
  }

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
    forked_from: original.id
  };

  const newQuestions: QuestionRecord[] = original.questions.map((q, idx) => ({
    id: generateId(),
    quiz_id: newQuizId,
    question: q.question,
    options: q.options,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    order_num: idx
  }));

  return createQuiz(newQuizRecord, newQuestions);
}

// 9. Shikoyat qilish (Report) — 5 ta shikoyatdan so'ng test avtomatik yashiriladi
export function reportQuiz(arg1: string, arg2: string, reason: string, details?: string): { success: boolean; hidden: boolean } {
  if (useJsonFallback || !dbInstance) return { success: true, hidden: false };

  const q1 = getQuiz(arg1);
  const q2 = getQuiz(arg2);
  let quizId = '';
  let reporterId = '';

  if (q1 && !q2) {
    quizId = arg1;
    reporterId = arg2;
  } else {
    reporterId = arg1;
    quizId = arg2;
  }

  const reportId = generateId();
  dbInstance.prepare(`
    INSERT INTO quiz_reports (id, reporter_id, quiz_id, reason, status, created_at)
    VALUES (?, ?, ?, ?, 'pending', datetime('now'))
  `).run(reportId, reporterId, quizId, reason);

  const countRow = dbInstance.prepare('SELECT COUNT(*) as count FROM quiz_reports WHERE quiz_id = ?').get(quizId) as any;
  const count = countRow ? countRow.count : 0;

  let hidden = false;
  if (count >= 5) {
    dbInstance.prepare(`UPDATE quizzes SET status = 'hidden_by_admin' WHERE id = ?`).run(quizId);
    hidden = true;
  }

  return { success: true, hidden };
}

// 10. Papkalar boshqaruvi
export function createLibraryFolder(userId: string, name: string, color = '#3b82f6'): any {
  if (useJsonFallback || !dbInstance) return { id: generateId(), user_id: userId, name, color };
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
  if (useJsonFallback || !dbInstance) return [];
  return dbInstance.prepare('SELECT * FROM library_folders WHERE user_id = ? ORDER BY created_at ASC').all(userId) as any[];
}

export function deleteLibraryFolder(arg1: string, arg2: string): boolean {
  if (useJsonFallback || !dbInstance) return true;
  const stmt = dbInstance.prepare(`
    DELETE FROM library_folders 
    WHERE (user_id = ? AND id = ?) OR (id = ? AND user_id = ?)
  `);
  dbInstance.prepare(`
    UPDATE saved_quizzes SET folder_id = NULL 
    WHERE folder_id = ? OR folder_id = ?
  `).run(arg1, arg2);
  const res = stmt.run(arg1, arg2, arg1, arg2);
  return res.changes > 0;
}

// 3. NATIJALAR / URINISHLAR (Attempts)
export function saveAttempt(attempt: AttemptRecord): AttemptRecord {
  const attemptId = attempt.id || generateId();
  const mode = attempt.mode || 'exam';
  const status = attempt.status || 'completed';

  if (useJsonFallback || !dbInstance) {
    const q = memoryStore.quizzes[attempt.quiz_id];
    const record: AttemptRecord = {
      ...attempt,
      id: attemptId,
      mode,
      status,
      quiz_title: q ? q.title : undefined,
      completed_at: attempt.completed_at || new Date().toISOString()
    };
    memoryStore.attempts[attemptId] = record;
    saveJsonStore();
    return record;
  }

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
  total: number;
  time_limit_minutes?: number;
  question_order?: number[];
  initial_answers?: (number | null)[];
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

  if (useJsonFallback || !dbInstance) {
    const q = memoryStore.quizzes[data.quiz_id];
    const record: AttemptRecord = {
      id: attemptId,
      user_id: data.user_id,
      quiz_id: data.quiz_id,
      mode,
      status: 'in_progress',
      started_at: startedAt,
      deadline_at: deadlineAt || undefined,
      score: 0,
      total: data.total,
      percentage: 0,
      time_spent_seconds: 0,
      answers_given: initialAnswers,
      question_order: data.question_order,
      quiz_title: q ? q.title : undefined
    };
    memoryStore.attempts[attemptId] = record;
    saveJsonStore();
    return record;
  }

  const stmt = dbInstance.prepare(`
    INSERT INTO attempts (
      id, user_id, quiz_id, mode, status, started_at, deadline_at,
      score, total, percentage, time_spent_seconds, answers_given, question_order
    )
    VALUES (?, ?, ?, ?, 'in_progress', datetime('now'), ?, 0, ?, 0, 0, ?, ?)
  `);

  stmt.run(
    attemptId,
    data.user_id,
    data.quiz_id,
    mode,
    deadlineAt,
    data.total,
    JSON.stringify(initialAnswers),
    data.question_order ? JSON.stringify(data.question_order) : null
  );

  return getAttempt(attemptId)!;
}

export function getAttempt(id: string): AttemptRecord | null {
  if (useJsonFallback || !dbInstance) {
    return memoryStore.attempts[id] || null;
  }

  const row = dbInstance.prepare(`
    SELECT a.*, q.title as quiz_title
    FROM attempts a
    LEFT JOIN quizzes q ON a.quiz_id = q.id
    WHERE a.id = ?
  `).get(id) as any;

  if (!row) return null;

  return {
    id: row.id,
    user_id: row.user_id,
    quiz_id: row.quiz_id,
    mode: row.mode || 'exam',
    status: row.status || 'completed',
    started_at: row.started_at,
    deadline_at: row.deadline_at,
    completed_at: row.completed_at,
    score: row.score,
    total: row.total,
    percentage: row.percentage,
    time_spent_seconds: row.time_spent_seconds,
    answers_given: typeof row.answers_given === 'string' ? JSON.parse(row.answers_given) : row.answers_given,
    question_order: row.question_order ? (typeof row.question_order === 'string' ? JSON.parse(row.question_order) : row.question_order) : undefined,
    wrong_questions: row.wrong_questions ? (typeof row.wrong_questions === 'string' ? JSON.parse(row.wrong_questions) : row.wrong_questions) : undefined,
    quiz_title: row.quiz_title
  };
}

export function getActiveAttempt(userId: string, quizId: string): AttemptRecord | null {
  if (useJsonFallback || !dbInstance) {
    const found = Object.values(memoryStore.attempts).find(
      a => a.user_id === userId && a.quiz_id === quizId && a.status === 'in_progress'
    );
    return found || null;
  }

  const row = dbInstance.prepare(`
    SELECT a.*, q.title as quiz_title
    FROM attempts a
    LEFT JOIN quizzes q ON a.quiz_id = q.id
    WHERE a.user_id = ? AND a.quiz_id = ? AND a.status = 'in_progress'
    ORDER BY a.started_at DESC LIMIT 1
  `).get(userId, quizId) as any;

  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    quiz_id: row.quiz_id,
    mode: row.mode || 'exam',
    status: row.status,
    started_at: row.started_at,
    deadline_at: row.deadline_at,
    completed_at: row.completed_at,
    score: row.score,
    total: row.total,
    percentage: row.percentage,
    time_spent_seconds: row.time_spent_seconds,
    answers_given: typeof row.answers_given === 'string' ? JSON.parse(row.answers_given) : row.answers_given,
    question_order: row.question_order ? (typeof row.question_order === 'string' ? JSON.parse(row.question_order) : row.question_order) : undefined,
    wrong_questions: row.wrong_questions ? (typeof row.wrong_questions === 'string' ? JSON.parse(row.wrong_questions) : row.wrong_questions) : undefined,
    quiz_title: row.quiz_title
  };
}

export function updateAttemptAnswers(id: string, answers: (number | null)[], timeSpentSeconds?: number): boolean {
  if (useJsonFallback || !dbInstance) {
    const a = memoryStore.attempts[id];
    if (!a) return false;
    a.answers_given = answers;
    if (typeof timeSpentSeconds === 'number') {
      a.time_spent_seconds = timeSpentSeconds;
    }
    saveJsonStore();
    return true;
  }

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

  if (useJsonFallback || !dbInstance) {
    const a = memoryStore.attempts[id];
    if (!a) return null;
    a.score = updates.score;
    a.total = updates.total;
    a.percentage = updates.percentage;
    a.time_spent_seconds = updates.time_spent_seconds;
    a.answers_given = updates.answers_given;
    a.wrong_questions = updates.wrong_questions;
    a.status = status;
    a.completed_at = new Date().toISOString();
    saveJsonStore();
    return a;
  }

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
  if (useJsonFallback || !dbInstance) {
    return Object.values(memoryStore.attempts)
      .filter(a => a.user_id === userId)
      .sort((a, b) => (b.completed_at || b.started_at || '').localeCompare(a.completed_at || a.started_at || ''));
  }

  const rows = dbInstance.prepare(`
    SELECT a.*, q.title as quiz_title
    FROM attempts a
    LEFT JOIN quizzes q ON a.quiz_id = q.id
    WHERE a.user_id = ?
    ORDER BY COALESCE(a.completed_at, a.started_at) DESC
  `).all(userId) as any[];

  return rows.map(r => ({
    id: r.id,
    user_id: r.user_id,
    quiz_id: r.quiz_id,
    mode: r.mode || 'exam',
    status: r.status || 'completed',
    started_at: r.started_at,
    deadline_at: r.deadline_at,
    completed_at: r.completed_at,
    score: r.score,
    total: r.total,
    percentage: r.percentage,
    time_spent_seconds: r.time_spent_seconds,
    answers_given: typeof r.answers_given === 'string' ? JSON.parse(r.answers_given) : r.answers_given,
    question_order: r.question_order ? (typeof r.question_order === 'string' ? JSON.parse(r.question_order) : r.question_order) : undefined,
    wrong_questions: r.wrong_questions ? (typeof r.wrong_questions === 'string' ? JSON.parse(r.wrong_questions) : r.wrong_questions) : undefined,
    quiz_title: r.quiz_title
  }));
}

export function updateUserGamification(userId: string, xpEarned: number): {
  streak_days: number;
  xp: number;
  streak_extended: boolean;
} {
  const user = getUser(userId);
  if (!user) {
    return { streak_days: 0, xp: xpEarned, streak_extended: false };
  }

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);

  let currentStreak = user.streak_days || 0;
  let streakExtended = false;

  if (user.streak_updated_on === today) {
    // Bugun allaqachon streak yangilangan
  } else if (user.streak_updated_on === yesterday) {
    currentStreak += 1;
    streakExtended = true;
  } else {
    currentStreak = 1;
    streakExtended = true;
  }

  const newXp = (user.xp || 0) + xpEarned;

  if (useJsonFallback || !dbInstance) {
    if (memoryStore.users[userId]) {
      memoryStore.users[userId].streak_days = currentStreak;
      memoryStore.users[userId].streak_updated_on = today;
      memoryStore.users[userId].xp = newXp;
      saveJsonStore();
    }
  } else {
    dbInstance.prepare(`
      UPDATE users 
      SET streak_days = ?, streak_updated_on = ?, xp = ?
      WHERE id = ?
    `).run(currentStreak, today, newXp, userId);
  }

  return {
    streak_days: currentStreak,
    xp: newXp,
    streak_extended: streakExtended
  };
}

export function getUserStats(userId: string) {
  const user = getUser(userId);
  const userAttempts = getUserAttempts(userId);
  const completedAttempts = userAttempts.filter(a => a.status === 'completed' || !a.status);
  
  const totalAttempts = completedAttempts.length;
  const totalScore = completedAttempts.reduce((sum, a) => sum + (a.percentage || 0), 0);
  const avgPercentage = totalAttempts > 0 ? Math.round(totalScore / totalAttempts) : 0;
  const bestScore = completedAttempts.reduce((max, a) => Math.max(max, a.percentage || 0), 0);

  let quizzesCreated = 0;
  if (useJsonFallback || !dbInstance) {
    quizzesCreated = Object.values(memoryStore.quizzes).filter(q => q.user_id === userId).length;
  } else {
    const row = dbInstance.prepare('SELECT COUNT(*) as count FROM quizzes WHERE user_id = ?').get(userId) as any;
    quizzesCreated = row ? row.count : 0;
  }

  const xp = user?.xp || 0;
  const streakDays = user?.streak_days || 0;

  let rankTitle = 'Yangi talaba';
  let rankLevel = 1;
  let nextLevelXp = 100;

  if (xp >= 3000) {
    rankTitle = 'Grand Master';
    rankLevel = 6;
    nextLevelXp = 5000;
  } else if (xp >= 1500) {
    rankTitle = 'Usta (Master)';
    rankLevel = 5;
    nextLevelXp = 3000;
  } else if (xp >= 700) {
    rankTitle = 'Bilimdon';
    rankLevel = 4;
    nextLevelXp = 1500;
  } else if (xp >= 300) {
    rankTitle = 'Faol talaba';
    rankLevel = 3;
    nextLevelXp = 700;
  } else if (xp >= 100) {
    rankTitle = 'Izlanuvchi';
    rankLevel = 2;
    nextLevelXp = 300;
  }

  return {
    total_attempts: totalAttempts,
    total_quizzes_created: quizzesCreated,
    avg_percentage: avgPercentage,
    best_score: bestScore,
    streak_days: streakDays,
    xp,
    rank_title: rankTitle,
    rank_level: rankLevel,
    next_level_xp: nextLevelXp,
    recent_attempts: completedAttempts.slice(0, 10)
  };
}

export function getQuizLeaderboard(quizId: string, limit = 10) {
  if (useJsonFallback || !dbInstance) {
    const list = Object.values(memoryStore.attempts)
      .filter(a => a.quiz_id === quizId && (a.status === 'completed' || !a.status))
      .sort((a, b) => b.percentage - a.percentage || a.time_spent_seconds - b.time_spent_seconds)
      .slice(0, limit);

    return list.map(a => {
      const u = memoryStore.users[a.user_id];
      return {
        user_id: a.user_id,
        first_name: u?.first_name || 'Foydalanuvchi',
        username: u?.username,
        photo_url: u?.photo_url,
        score: a.score,
        total: a.total,
        percentage: a.percentage,
        time_spent_seconds: a.time_spent_seconds,
        completed_at: a.completed_at || ''
      };
    });
  }

  const rows = dbInstance.prepare(`
    SELECT a.user_id, a.score, a.total, a.percentage, a.time_spent_seconds, a.completed_at,
           u.first_name, u.username, u.photo_url
    FROM attempts a
    LEFT JOIN users u ON a.user_id = u.id
    WHERE a.quiz_id = ? AND (a.status = 'completed' OR a.status IS NULL)
    ORDER BY a.percentage DESC, a.time_spent_seconds ASC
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
export const PRICING_PLANS = {
  start: {
    id: 'start',
    name: 'Talaba Start',
    subtitle: 'Ekspress tayyorgarlik',
    price: 7999,
    priceFormatted: "7 999 so'm",
    durationDays: 7,
    dailyAiLimit: 10,
    features: [
      "7 kunlik to'liq kirish",
      "Cheksiz HEMIS Word (.docx) test yuklash",
      "Kuniga 10 tagacha Gemini AI test",
      "Natijalar va xatoliklar tahlili",
      "Mobil va Telegram TMA qulayligi"
    ],
    badge: "Tezkor"
  },
  pro: {
    id: 'pro',
    name: 'Sessiya Pro',
    subtitle: 'Butun sessiya uchun a\'lo',
    price: 29999,
    priceFormatted: "29 999 so'm",
    durationDays: 30,
    dailyAiLimit: 50,
    popular: true,
    features: [
      "30 kunlik (1 oy) to'liq obuna",
      "Cheksiz HEMIS test yuklash (Tezkor)",
      "Kuniga 50 tagacha Gemini AI test",
      "3D Interaktiv Flashcardlar",
      "Test Muharriri (Editor) & HEMIS .txt eksport",
      "Faqat xatolar ustida qayta ishlash",
      "Guruhlarga 10 tagacha test ulashish"
    ],
    badge: "Eng Ommabop"
  },
  master: {
    id: 'master',
    name: 'Grand Master',
    subtitle: 'VIP va Cheksiz Imkoniyat',
    price: 59900,
    priceFormatted: "59 900 so'm",
    durationDays: 90,
    dailyAiLimit: 99999,
    features: [
      "90 kunlik (1 semestr) to'liq obuna",
      "CHEKSIZ Gemini AI test generatsiyasi",
      "CHEKSIZ HEMIS va erkin matn yuklash",
      "Barcha formatlarda eksport (HEMIS, Word, Excel)",
      "Cheksiz ochiq guruh havolalari",
      "VIP ustuvor server tezligi",
      "24/7 Shaxsiy Telegram yordam"
    ],
    badge: "VIP & Cheksiz"
  }
};

export function updateUserSubscription(userId: string, plan: 'start' | 'pro' | 'master', durationDays: number): UserRecord | null {
  let user = getUser(userId);
  if (!user) {
    user = upsertUser({
      id: userId,
      first_name: 'Foydalanuvchi',
      role: 'student'
    });
  }

  const now = Date.now();
  const currentExpiry = Number(user.subscription_expires_at) || 0;
  // Agar foydalanuvchida hali muddati tugamagan obuna bo'lsa, ustiga qo'shiladi
  const baseTime = currentExpiry > now ? currentExpiry : now;
  const newExpiry = baseTime + (durationDays * 24 * 60 * 60 * 1000);

  if (useJsonFallback || !dbInstance) {
    if (memoryStore.users[userId]) {
      memoryStore.users[userId].subscription_plan = plan;
      memoryStore.users[userId].subscription_expires_at = newExpiry;
      saveJsonStore();
      return memoryStore.users[userId];
    }
    return null;
  }

  const stmt = dbInstance.prepare(`
    UPDATE users 
    SET subscription_plan = ?, subscription_expires_at = ?
    WHERE id = ?
  `);
  stmt.run(plan, newExpiry, userId);

  return getUser(userId);
}

export function getUserSubscription(userId: string) {
  const user = getUser(userId);
  if (!user) {
    return {
      plan: 'free',
      is_active: false,
      expires_at: 0,
      days_left: 0,
      daily_ai_limit: 3,
      ai_tests_today: 0,
      ai_tests_remaining: 3
    };
  }

  const now = Date.now();
  const expiresAt = Number(user.subscription_expires_at) || 0;
  const isActive = expiresAt > now && Boolean(user.subscription_plan) && user.subscription_plan !== 'free';
  const plan = isActive ? (user.subscription_plan as 'start' | 'pro' | 'master') : 'free';
  const daysLeft = isActive ? Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24)) : 0;

  // AI kunlik limit hisobi
  const todayStr = new Date().toISOString().slice(0, 10);
  const testsToday = user.last_ai_date === todayStr ? (user.ai_tests_today || 0) : 0;
  const limit = plan === 'master' ? 99999 : plan === 'pro' ? 50 : plan === 'start' ? 10 : 3;
  const remaining = Math.max(0, limit - testsToday);

  return {
    plan,
    is_active: isActive,
    expires_at: expiresAt,
    days_left: daysLeft,
    daily_ai_limit: limit,
    ai_tests_today: testsToday,
    ai_tests_remaining: remaining
  };
}

export function canGenerateAiTest(userId: string): { allowed: boolean; reason?: string; remaining: number } {
  const status = getUserSubscription(userId);
  if (status.ai_tests_remaining <= 0) {
    return {
      allowed: false,
      reason: `Bugungi AI test generatsiya limitingiz (${status.daily_ai_limit} ta) tugadi. Qo'shimcha testlar uchun obuna tarifini oshiring yoki HEMIS testlaridan mutlaqo BEPUL foydalaning!`,
      remaining: 0
    };
  }
  return {
    allowed: true,
    remaining: status.ai_tests_remaining
  };
}

export function cancelUserSubscription(userId: string, reason: string = 'Admin tomonidan bekor qilindi'): boolean {
  if (useJsonFallback || !dbInstance) {
    if (memoryStore.users[userId]) {
      memoryStore.users[userId].subscription_plan = 'free';
      memoryStore.users[userId].subscription_expires_at = 0;
      saveJsonStore();
    }
    return true;
  }

  dbInstance.prepare(`
    UPDATE subscriptions 
    SET status = 'cancelled', note = ? 
    WHERE user_id = ? AND status = 'active'
  `).run(reason, userId);

  dbInstance.prepare(`
    UPDATE users 
    SET subscription_plan = 'free', subscription_expires_at = 0 
    WHERE id = ?
  `).run(userId);

  return true;
}

export function recordAiTest(userId: string) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const user = getUser(userId);
  if (!user) return;

  const currentToday = user.last_ai_date === todayStr ? (user.ai_tests_today || 0) + 1 : 1;

  if (useJsonFallback || !dbInstance) {
    if (memoryStore.users[userId]) {
      memoryStore.users[userId].ai_tests_today = currentToday;
      memoryStore.users[userId].last_ai_date = todayStr;
      saveJsonStore();
    }
    return;
  }

  const stmt = dbInstance.prepare(`
    UPDATE users 
    SET ai_tests_today = ?, last_ai_date = ?
    WHERE id = ?
  `);
  stmt.run(currentToday, todayStr, userId);
}

// 5. TO'LOV VA BUYURTMALAR (Orders)
export function createOrder(data: {
  userId: string;
  plan: 'start' | 'pro' | 'master';
  paymentMethod?: 'click' | 'payme' | 'telegram' | 'manual' | 'demo';
}): OrderRecord {
  const planInfo = PRICING_PLANS[data.plan];
  const orderId = 'ORD-' + Math.floor(100000 + Math.random() * 900000);
  const now = new Date().toISOString();

  const record: OrderRecord = {
    id: orderId,
    user_id: data.userId,
    plan: data.plan,
    amount: planInfo.price,
    status: 'pending',
    payment_method: data.paymentMethod || 'demo',
    created_at: now
  };

  if (useJsonFallback || !dbInstance) {
    memoryStore.orders[orderId] = record;
    saveJsonStore();
    return record;
  }

  const stmt = dbInstance.prepare(`
    INSERT INTO orders (id, user_id, plan, amount, status, payment_method, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  stmt.run(orderId, data.userId, data.plan, planInfo.price, 'pending', data.paymentMethod || 'demo');

  return record;
}

export function getOrder(orderId: string): OrderRecord | null {
  if (useJsonFallback || !dbInstance) {
    return memoryStore.orders[orderId] || null;
  }
  const row = dbInstance.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  return (row as OrderRecord) || null;
}

export function completeOrder(orderId: string, paymentMethod?: 'click' | 'payme' | 'telegram' | 'manual' | 'demo'): { success: boolean; user?: UserRecord; order?: OrderRecord; message?: string } {
  const order = getOrder(orderId);
  if (!order) {
    return { success: false, message: "Buyurtma topilmadi" };
  }

  // S5 fix — Allaqachon bajarilgan buyurtmani qayta bajartirish mumkin emas
  if (order.status === 'completed') {
    return { success: false, message: "Bu buyurtma allaqachon bajarilgan. Ikki marta to'lov mumkin emas." };
  }

  if (order.status === 'cancelled') {
    return { success: false, message: "Bekor qilingan buyurtmani bajarib bo'lmaydi." };
  }

  const planInfo = PRICING_PLANS[order.plan];
  if (!planInfo) {
    return { success: false, message: "Tarif ma'lumoti xato" };
  }

  // Foydalanuvchi obunasini yangilaymiz (M1: activateSubscription orqali)
  const actRes = activateSubscription(order.user_id, order.plan, {
    source: 'payment',
    orderId
  });
  const updatedUser = getUser(order.user_id);

  const completedAt = new Date().toISOString();

  if (useJsonFallback || !dbInstance) {
    if (memoryStore.orders[orderId]) {
      memoryStore.orders[orderId].status = 'completed';
      memoryStore.orders[orderId].payment_method = paymentMethod || order.payment_method;
      memoryStore.orders[orderId].completed_at = completedAt;
      saveJsonStore();
    }
  } else {
    const stmt = dbInstance.prepare(`
      UPDATE orders 
      SET status = 'completed', payment_method = ?, completed_at = datetime('now')
      WHERE id = ?
    `);
    stmt.run(paymentMethod || order.payment_method, orderId);
  }

  const updatedOrder = getOrder(orderId);
  return {
    success: true,
    user: updatedUser || undefined,
    order: updatedOrder || undefined
  };
}

export function getUserOrders(userId: string): OrderRecord[] {
  if (useJsonFallback || !dbInstance) {
    return Object.values(memoryStore.orders)
      .filter(o => o.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  const rows = dbInstance.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId);
  return (rows as OrderRecord[]) || [];
}

// ===================================================
// PAYME, CLICK VA MANUAL TO'LOV HELPERLARI
// ===================================================

export function savePaymeTransaction(tx: PaymeTxRecord) {
  if (useJsonFallback || !dbInstance) return;
  const stmt = dbInstance.prepare(`
    INSERT INTO payme_transactions (id, order_id, state, amount, create_time, perform_time, cancel_time, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(tx.id, tx.order_id, tx.state, tx.amount, tx.create_time, tx.perform_time || 0, tx.cancel_time || 0, tx.reason || null);
}

export function getPaymeTransaction(id: string): PaymeTxRecord | null {
  if (useJsonFallback || !dbInstance) return null;
  const row = dbInstance.prepare('SELECT * FROM payme_transactions WHERE id = ?').get(id);
  return (row as PaymeTxRecord) || null;
}

export function getPaymeTransactionByOrderId(orderId: string): PaymeTxRecord | null {
  if (useJsonFallback || !dbInstance) return null;
  const row = dbInstance.prepare('SELECT * FROM payme_transactions WHERE order_id = ?').get(orderId);
  return (row as PaymeTxRecord) || null;
}

export function updatePaymeTransaction(id: string, updates: Partial<PaymeTxRecord>) {
  if (useJsonFallback || !dbInstance) return;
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
  if (useJsonFallback || !dbInstance) return [];
  const rows = dbInstance.prepare('SELECT * FROM payme_transactions WHERE create_time >= ? AND create_time <= ?').all(from, to);
  return (rows as PaymeTxRecord[]) || [];
}

export function saveClickTransaction(tx: ClickTxRecord) {
  if (useJsonFallback || !dbInstance) return;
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
  if (useJsonFallback || !dbInstance) return null;
  const row = dbInstance.prepare('SELECT * FROM click_transactions WHERE click_trans_id = ?').get(String(clickTransId));
  return (row as ClickTxRecord) || null;
}

export function getClickTransactionByOrderId(orderId: string): ClickTxRecord | null {
  if (useJsonFallback || !dbInstance) return null;
  const row = dbInstance.prepare('SELECT * FROM click_transactions WHERE merchant_trans_id = ?').get(orderId);
  return (row as ClickTxRecord) || null;
}

export function updateClickTransaction(clickTransId: string, updates: Partial<ClickTxRecord>) {
  if (useJsonFallback || !dbInstance) return;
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

export function submitOrderProof(orderId: string, proofUrl: string): boolean {
  if (useJsonFallback || !dbInstance) {
    if (memoryStore.orders[orderId]) {
      memoryStore.orders[orderId].status = 'pending_review';
      memoryStore.orders[orderId].payment_method = 'manual';
      memoryStore.orders[orderId].proof_image = proofUrl;
      saveJsonStore();
      return true;
    }
    return false;
  }
  const res = dbInstance.prepare(`
    UPDATE orders 
    SET status = 'pending_review', payment_method = 'manual', proof_image = ?
    WHERE id = ? AND status = 'pending'
  `).run(proofUrl, orderId);
  return res.changes > 0;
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

  if (useJsonFallback || !dbInstance) {
    if (memoryStore.orders[orderId]) {
      memoryStore.orders[orderId].status = 'cancelled';
      memoryStore.orders[orderId].admin_note = reason;
      saveJsonStore();
    }
    return { success: true };
  }
  dbInstance.prepare(`
    UPDATE orders 
    SET status = 'cancelled', reviewed_by = ?, reviewed_at = datetime('now'), admin_note = ?
    WHERE id = ?
  `).run(adminId, reason || null, orderId);
  return { success: true };
}

// Tarif darajasi (taqqoslash uchun)
export function getPlanLevel(plan: string): number {
  const levels: Record<string, number> = { free: 0, start: 1, pro: 2, master: 3 };
  return levels[plan] ?? 0;
}

// 6. TELEGRAM BROWSER AUTH TOKENS (Qat'iy Telegram orqali xavfsiz kirish)
//
// Oqim (login-CSRF / phishing'dan himoyalangan):
//  1. Brauzer so'raydi -> server `token` (ommaviy, botga ketadi) va `secret` (faqat shu brauzerda qoladi) beradi.
//     Bazada faqat sha256(secret) saqlanadi.
//  2. Foydalanuvchi botda token bilan ochadi va [Tasdiqlash]/[Rad etish] tugmasini bosadi.
//  3. Brauzer token + secret bilan so'raydi; faqat secret mos kelsa va holat 'authorized' bo'lsa,
//     sessiya beriladi va token bir martalik 'consumed' bo'ladi.
import crypto from 'crypto';

export const AUTH_TOKEN_TTL_MS = 5 * 60 * 1000; // 5 daqiqa

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function createAuthToken(): AuthTokenRecord & { secret: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const secret = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + AUTH_TOKEN_TTL_MS;

  dbInstance.prepare(`
    INSERT INTO auth_tokens (token, secret_hash, status, created_at, expires_at)
    VALUES (?, ?, 'pending', ?, ?)
  `).run(token, hashSecret(secret), now, expiresAt);

  // Eskirgan yozuvlarni tozalash
  dbInstance.prepare('DELETE FROM auth_tokens WHERE expires_at < ?').run(now - 60 * 60 * 1000);

  return { token, secret, status: 'pending', created_at: now, expires_at: expiresAt };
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
    console.warn("addAuditLog xatosi:", err.message);
  }
}

export function getAuditLogs(limit = 50, offset = 0) {
  if (!dbInstance) return [];
  try {
    const rows = dbInstance.prepare(`
      SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ? OFFSET ?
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
  if (!dbInstance) {
    return {
      totalUsers: 0,
      totalQuizzes: 0,
      totalAttempts: 0,
      totalOrders: 0,
      totalRevenue: 0,
      activeSubscriptions: { free: 0, start: 0, pro: 0, master: 0 }
    };
  }

  try {
    const userCount = (dbInstance.prepare('SELECT count(*) as count FROM users').get() as any)?.count || 0;
    const quizCount = (dbInstance.prepare('SELECT count(*) as count FROM quizzes').get() as any)?.count || 0;
    const attemptCount = (dbInstance.prepare('SELECT count(*) as count FROM attempts').get() as any)?.count || 0;
    const orderCount = (dbInstance.prepare('SELECT count(*) as count FROM orders').get() as any)?.count || 0;
    const revenueSum = (dbInstance.prepare("SELECT sum(amount) as sum FROM orders WHERE status = 'completed'").get() as any)?.sum || 0;

    const now = Date.now();
    const subRows = dbInstance.prepare(`
      SELECT plan_id, count(*) as count FROM subscriptions 
      WHERE status = 'active' AND expires_at > ?
      GROUP BY plan_id
    `).all(now) as any[];

    const activeSubs: Record<string, number> = { free: 0, start: 0, pro: 0, master: 0 };
    for (const r of subRows) {
      if (r.plan_id in activeSubs) {
        activeSubs[r.plan_id] = r.count;
      }
    }

    return {
      totalUsers: userCount,
      totalQuizzes: quizCount,
      totalAttempts: attemptCount,
      totalOrders: orderCount,
      totalRevenue: revenueSum,
      activeSubscriptions: activeSubs
    };
  } catch (err: any) {
    console.warn("getAdminStats xatosi:", err.message);
    return {
      totalUsers: 0,
      totalQuizzes: 0,
      totalAttempts: 0,
      totalOrders: 0,
      totalRevenue: 0,
      activeSubscriptions: { free: 0, start: 0, pro: 0, master: 0 }
    };
  }
}

export function searchUsers(q = '', limit = 30, offset = 0) {
  if (!dbInstance) return [];
  try {
    const queryTerm = `%${q.trim()}%`;
    const rows = dbInstance.prepare(`
      SELECT id, first_name, last_name, username, photo_url, role, subscription_plan, subscription_expires_at, created_at
      FROM users
      WHERE id LIKE ? OR first_name LIKE ? OR username LIKE ?
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(queryTerm, queryTerm, queryTerm, limit, offset);
    return rows;
  } catch {
    return [];
  }
}

export function getAllSubscriptions(status = '', limit = 50, offset = 0) {
  if (!dbInstance) return [];
  try {
    let sql = `
      SELECT s.*, u.first_name, u.username 
      FROM subscriptions s
      LEFT JOIN users u ON s.user_id = u.id
    `;
    const params: any[] = [];
    if (status) {
      sql += ' WHERE s.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY s.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    return dbInstance.prepare(sql).all(...params);
  } catch {
    return [];
  }
}

export function getAllOrders(status = '', limit = 50, offset = 0) {
  if (!dbInstance) return [];
  try {
    let sql = `
      SELECT o.*, u.first_name, u.username
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
    `;
    const params: any[] = [];
    if (status) {
      sql += ' WHERE o.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY o.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    return dbInstance.prepare(sql).all(...params);
  } catch {
    return [];
  }
}


// ===================================================
// 8. ADMIN V2 FUNKSIYALARI (M8)
// ===================================================

export function banUser(userId: string, reason: string, adminId: string): boolean {
  if (!dbInstance) return false;
  try {
    dbInstance.prepare('UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?').run(reason, userId);
    addAuditLog(adminId, 'ban_user', 'user', userId, { reason });
    return true;
  } catch {
    return false;
  }
}

export function unbanUser(userId: string, adminId: string): boolean {
  if (!dbInstance) return false;
  try {
    dbInstance.prepare('UPDATE users SET is_banned = 0, ban_reason = NULL WHERE id = ?').run(userId);
    addAuditLog(adminId, 'unban_user', 'user', userId, {});
    return true;
  } catch {
    return false;
  }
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
      updateUserSubscription(userRow.id, plan, durationDays);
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

export function createBroadcast(adminId: string, message: string, segment = 'all', totalCount = 0): any {
  if (!dbInstance) return { id: generateId(), message, segment };
  const id = generateId();
  dbInstance.prepare(`
    INSERT INTO broadcasts (id, admin_id, message, segment, status, total_count, sent_count, failed_count, created_at, completed_at)
    VALUES (?, ?, ?, ?, 'completed', ?, ?, 0, datetime('now'), datetime('now'))
  `).run(id, adminId, message, segment, totalCount, totalCount);
  addAuditLog(adminId, 'broadcast_create', 'broadcast', id, { segment, totalCount });
  return { id, admin_id: adminId, message, segment, total_count: totalCount, sent_count: totalCount };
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
             q.title as quiz_title, q.status as quiz_status, q.visibility, q.user_id as author_id,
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

    if (action === 'dismiss') {
      dbInstance.prepare("UPDATE quiz_reports SET status = 'resolved' WHERE id = ?").run(reportId);
    } else if (action === 'hide') {
      dbInstance.prepare("UPDATE quiz_reports SET status = 'resolved' WHERE id = ?").run(reportId);
      dbInstance.prepare("UPDATE quizzes SET status = 'hidden_by_admin' WHERE id = ?").run(report.quiz_id);
    } else if (action === 'delete') {
      dbInstance.prepare("UPDATE quiz_reports SET status = 'resolved' WHERE id = ?").run(reportId);
      dbInstance.prepare("DELETE FROM quizzes WHERE id = ?").run(report.quiz_id);
    }

    addAuditLog(adminId, `resolve_report_${action}`, 'quiz_report', reportId, { quiz_id: report.quiz_id });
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
    dbInstance.prepare('UPDATE quizzes SET status = ? WHERE id = ?').run(status, quizId);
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
  expiresDays = 30
): any {
  if (!dbInstance) return { id: generateId(), code, type, value };
  const id = generateId();
  const cleanCode = code.trim().toUpperCase();
  const expiresAt = Date.now() + (expiresDays * 24 * 60 * 60 * 1000);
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

export function validatePromoCode(code: string, planId: string): {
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

export function deletePromoCode(id: string): boolean {
  if (!dbInstance) return true;
  try {
    const res = dbInstance.prepare('DELETE FROM promo_codes WHERE id = ?').run(id);
    return res.changes > 0;
  } catch {
    return false;
  }
}

export function exportUsersCsv(): string {
  if (!dbInstance) return "id,first_name,username,role,subscription_plan,created_at\n";
  const users = dbInstance.prepare('SELECT id, first_name, username, role, subscription_plan, created_at FROM users').all() as any[];
  const header = "id,first_name,username,role,subscription_plan,created_at\n";
  const rows = users.map(u => 
    `"${u.id}","${(u.first_name || '').replace(/"/g, '""')}","${(u.username || '').replace(/"/g, '""')}","${u.role}","${u.subscription_plan || 'free'}","${u.created_at}"`
  ).join("\n");
  return header + rows;
}

export function exportQuizzesCsv(): string {
  if (!dbInstance) return "id,title,category,total_questions,visibility,status,views_count,created_at\n";
  const quizzes = dbInstance.prepare('SELECT id, title, category, total_questions, visibility, status, views_count, created_at FROM quizzes').all() as any[];
  const header = "id,title,category,total_questions,visibility,status,views_count,created_at\n";
  const rows = quizzes.map(q => 
    `"${q.id}","${(q.title || '').replace(/"/g, '""')}","${q.category || 'Umumiy'}",${q.total_questions || 0},"${q.visibility || 'public'}","${q.status || 'published'}",${q.views_count || 0},"${q.created_at}"`
  ).join("\n");
  return header + rows;
}
