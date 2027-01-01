/**
 * M1 — Versiyalangan migratsiyalar.
 *
 * `schema_migrations` jadvalida qaysi versiyalar qo'llangani saqlanadi; har migratsiya tranzaksiyada bajariladi
 * va faqat bir marta ishlaydi. Yangi o'zgarish = yangi migratsiya qo'shish (eskisini tahrirlamaslik).
 */
import crypto from 'crypto';
import { PLAN_SEEDS, loadPlansFromDb } from './plan-defaults.ts';
import { backfillMistakes } from './mistakes.ts';
import { fileMark } from './file-mark.ts';
import { SUBJECTS, UNIVERSITIES } from './places-seed.ts';
import { slugOf } from '../../shared/slug.ts';

export interface Migration {
  version: number;
  name: string;
  up: (db: any) => void;
}

function tryExec(db: any, sql: string) {
  try {
    db.exec(sql);
  } catch {
    /* ustun/indeks allaqachon mavjud */
  }
}

/** 001 — joriy sxema (v2 dan meros). Mavjud bazalarda ham xavfsiz (IF NOT EXISTS / ALTER try). */
function migrate001Baseline(db: any) {
  db.exec(`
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
      db.exec(`ALTER TABLE users ADD COLUMN ${col}`);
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
      db.exec(`ALTER TABLE orders ADD COLUMN ${col}`);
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
      db.exec(`ALTER TABLE attempts ADD COLUMN ${col}`);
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
      db.exec(`ALTER TABLE users ADD COLUMN ${col}`);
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
      db.exec(`ALTER TABLE quizzes ADD COLUMN ${col}`);
    } catch (e) {}
  }

  try {
    db.exec(`ALTER TABLE auth_tokens ADD COLUMN secret_hash TEXT`);
  } catch (e) {}

  try {
    db.exec(`ALTER TABLE library_folders ADD COLUMN color TEXT DEFAULT '#3b82f6'`);
  } catch (e) {}

}

/** 002 — M1 domen jadvallari: payments, categories, plans (seed), obuna eslatmalari va indekslar. */
function migrate002Domain(db: any) {
  for (const col of ['badge TEXT', 'features TEXT', 'popular INTEGER DEFAULT 0']) {
    tryExec(db, `ALTER TABLE plans ADD COLUMN ${col}`);
  }
  tryExec(db, 'ALTER TABLE subscriptions ADD COLUMN reminded_3d INTEGER DEFAULT 0');
  tryExec(db, 'ALTER TABLE subscriptions ADD COLUMN reminded_1d INTEGER DEFAULT 0');

  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_tx_id TEXT,
      amount_tiyin INTEGER NOT NULL,
      status TEXT NOT NULL,
      raw TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(provider, provider_tx_id)
    );
    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      sort INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );

    CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id, quiz_id);
    CREATE INDEX IF NOT EXISTS idx_quizzes_user ON quizzes(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
  `);

  tryExec(db, 'CREATE INDEX IF NOT EXISTS idx_subscriptions_order ON subscriptions(order_id)');

  const insPlan = db.prepare(`
    INSERT OR IGNORE INTO plans (id, name, description, price_tiyin, duration_days, entitlements, is_active, is_public, sort, badge, features, popular)
    VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)
  `);
  for (const s of PLAN_SEEDS) {
    insPlan.run(
      s.id, s.name, s.subtitle, s.price * 100, s.durationDays, JSON.stringify(s.entitlements),
      s.sort, s.badge || null, JSON.stringify(s.features), s.popular ? 1 : 0
    );
  }

  const cats = ['Umumiy', 'Tibbiyot', 'Iqtisodiyot', 'Axborot texnologiyalari', 'Huquq', 'Tillar', 'Aniq fanlar', 'Ijtimoiy fanlar'];
  const insCat = db.prepare('INSERT OR IGNORE INTO categories (id, name, sort) VALUES (?, ?, ?)');
  cats.forEach((name, i) => insCat.run(`cat_${i + 1}`, name, i));
}

/** 003 — `saved_quizzes` jadvali TZ dagi `library` nomiga o'tkaziladi. */
function migrate003Library(db: any) {
  const has = (n: string) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(n));
  if (has('saved_quizzes') && !has('library')) {
    db.exec('ALTER TABLE saved_quizzes RENAME TO library');
  } else if (has('saved_quizzes') && has('library')) {
    db.exec('INSERT OR IGNORE INTO library SELECT * FROM saved_quizzes; DROP TABLE saved_quizzes;');
  }
}

/** 004 — v2 dan qolgan, faqat `users` da yozilgan faol obunalarni `subscriptions` jadvaliga ko'chiradi. */
function migrate004BackfillSubscriptions(db: any) {
  const now = Date.now();
  const rows = db.prepare(`
    SELECT id, subscription_plan, subscription_expires_at FROM users
    WHERE subscription_plan IN ('start','pro','master') AND subscription_expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = users.id AND s.status IN ('active','scheduled') AND s.expires_at > ?)
  `).all(now, now) as any[];
  const ins = db.prepare(`
    INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at, status, source, note)
    VALUES (?, ?, ?, ?, ?, 'active', 'admin_grant', 'Migratsiya: users jadvalidan ko''chirildi')
  `);
  for (const r of rows) ins.run(crypto.randomUUID(), r.id, r.subscription_plan, now - 1000, r.subscription_expires_at);
}

/** 005 — M2: sozlamalar (AI o'chirgich), foydalanuvchi AI limiti override, promo ishlatilishi, buyurtmada promo. */
function migrate005AdminV3(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      id TEXT PRIMARY KEY,
      promo_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      order_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(promo_id, user_id)
    );
  `);
  tryExec(db, 'ALTER TABLE users ADD COLUMN ai_limit_override INTEGER DEFAULT NULL');
  tryExec(db, 'ALTER TABLE orders ADD COLUMN promo_code TEXT DEFAULT NULL');
  tryExec(db, 'ALTER TABLE orders ADD COLUMN discount INTEGER DEFAULT 0');
}

/** 006 — M4: bot ustasi holati (bazada) va chatdagi (poll) yechish holati. */
function migrate006BotSessions(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_sessions (
      user_id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bot_polls (
      poll_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      attempt_id TEXT NOT NULL,
      question_index INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bot_polls_attempt ON bot_polls(attempt_id);
  `);
}

/** 007 — M5: AI fon vazifalari. */
function migrate007AiJobs(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      prompt TEXT NOT NULL,
      count INTEGER NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      source TEXT NOT NULL DEFAULT 'web',
      chat_id TEXT,
      result TEXT,
      error TEXT,
      quota_day TEXT,
      refunded INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_jobs_user ON ai_jobs(user_id, created_at);
  `);
}

/** 008 — M6: eski `is_public=0` testlar ALTER default sababli `visibility='public'` bo'lib qolgan edi — to'g'rilanadi. */
function migrate008VisibilityFix(db: any) {
  db.exec(`
    UPDATE quizzes SET visibility = 'private' WHERE is_public = 0 AND (visibility IS NULL OR visibility = 'public');
    UPDATE quizzes SET is_public = CASE WHEN visibility = 'public' THEN 1 ELSE 0 END WHERE is_public <> CASE WHEN visibility = 'public' THEN 1 ELSE 0 END;
    CREATE INDEX IF NOT EXISTS idx_quizzes_vis ON quizzes(visibility, status);
    CREATE INDEX IF NOT EXISTS idx_reports_quiz ON quiz_reports(quiz_id, status);
  `);
}

/** 009 — M7: flashcards oraliq takrorlash jarayoni. */
function migrate009Flashcards(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS flashcard_progress (
      user_id TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      box INTEGER NOT NULL DEFAULT 0,
      due_at INTEGER NOT NULL,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, quiz_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_flash_due ON flashcard_progress(user_id, quiz_id, due_at);
  `);
}

/** 010 — v5/F0.14: Telegram havolasi uchun qisqa kod (start parametri 64 belgidan oshmaydi). Brauzer tokeni o'zgarmaydi. */
function migrate010LoginStartCode(db: any) {
  tryExec(db, 'ALTER TABLE auth_tokens ADD COLUMN start_code TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_tokens_start_code ON auth_tokens(start_code)');
}

/** 011 — v5/F1: javobi noaniq savollar (egasi belgilaydi) va botni bloklagan foydalanuvchilar. Faqat ustun qo'shiladi. */
function migrate011ReviewAndBlocked(db: any) {
  tryExec(db, 'ALTER TABLE questions ADD COLUMN needs_review INTEGER DEFAULT 0');
  tryExec(db, 'ALTER TABLE questions ADD COLUMN review_reason TEXT');
  tryExec(db, 'ALTER TABLE questions ADD COLUMN source_text TEXT');
  tryExec(db, 'ALTER TABLE users ADD COLUMN bot_blocked_at TEXT');
}

/** 012 — v5/F2: AI xarajati va fayl keshi. Faqat jadval qo'shiladi. */
function migrate012AiCost(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_usage (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      cost_usd_micro INTEGER NOT NULL,
      file_hash TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at);
    CREATE TABLE IF NOT EXISTS file_cache (
      file_hash TEXT NOT NULL,
      kind TEXT NOT NULL,
      version TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL,
      result TEXT NOT NULL,
      PRIMARY KEY (file_hash, kind, version)
    );
  `);
}

/**
 * 013 — v5 F5: chipta raqami, xatolar daftari, aralash urinish.
 *  - quizzes.ticket_no: egasi bo'yicha 1, 2, 3… Mavjud testlarga yaratilgan tartibda beriladi.
 *  - user_mistakes: xato javobda ochiladi, "Xatolarim" mashqida to'g'ri topilsa yopiladi (resolved_at).
 *    question_id ga tashqi kalit yo'q: muharrir savollarni o'chirib qayta yozadi, yozuv esa saqlanib qolishi kerak.
 *  - attempts.scope = 'mistakes': savollari bir nechta testdan olingan urinish.
 */
function migrate013Screens(db: any) {
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN ticket_no INTEGER');
  tryExec(db, "ALTER TABLE attempts ADD COLUMN scope TEXT NOT NULL DEFAULT 'quiz'");
  db.exec(`
    UPDATE quizzes SET ticket_no = n.no
    FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at, rowid) AS no FROM quizzes) AS n
    WHERE quizzes.id = n.id AND quizzes.ticket_no IS NULL;
    CREATE INDEX IF NOT EXISTS idx_quizzes_ticket ON quizzes(user_id, ticket_no);
    CREATE INDEX IF NOT EXISTS idx_attempts_quiz ON attempts(quiz_id, status);
    CREATE INDEX IF NOT EXISTS idx_questions_quiz ON questions(quiz_id, order_num);
    CREATE TABLE IF NOT EXISTS user_mistakes (
      user_id TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      wrong_count INTEGER NOT NULL DEFAULT 1,
      last_wrong_at TEXT NOT NULL,
      resolved_at TEXT,
      PRIMARY KEY (user_id, quiz_id, question_id),
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_mistakes_open ON user_mistakes(user_id, resolved_at);
  `);
  backfillMistakes(db);
}

/**
 * 014 — v5 F8: guruh xonasi, sessiya taqvimi, kunlik eslatma, voqealar, Stars narxi. Faqat qo'shiladi.
 *  - rooms.message_id: NULL — guruhda xabar yo'q, yangisi yuboriladi; 0 — odamlar o'chirgan yoki bot chiqarilgan, qayta yuborilmaydi.
 *  - rooms.shown_at: xabar oxirgi yangilangan vaqt (ms), 30 soniyalik chegara server qayta yonganda ham saqlanadi.
 *  - room_results: xonaga kirgan odam. attempt_id NULL — hali yechmagan.
 *  - exams.exam_date, reminders.last_sent_on: Toshkent kuni ("2026-01-05").
 *  - plans.stars_price: NULL — Stars bilan sotilmaydi (E3 hal bo'lmagan). orders.stars_amount: shu buyurtmaning Stars narxi (amount doim so'mda).
 */
function migrate014Groups(db: any) {
  tryExec(db, 'ALTER TABLE plans ADD COLUMN stars_price INTEGER');
  tryExec(db, 'ALTER TABLE orders ADD COLUMN stars_amount INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      message_id INTEGER,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      shown_at INTEGER NOT NULL DEFAULT 0,
      UNIQUE (chat_id, quiz_id),
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_rooms_quiz ON rooms(quiz_id);

    CREATE TABLE IF NOT EXISTS room_results (
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      attempt_id TEXT,
      percentage INTEGER,
      completed_at TEXT,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (room_id, user_id),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_room_results_user ON room_results(user_id);

    CREATE TABLE IF NOT EXISTS exams (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      quiz_id TEXT,
      exam_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exams_user ON exams(user_id, exam_date);

    CREATE TABLE IF NOT EXISTS reminders (
      user_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      send_at TEXT NOT NULL DEFAULT '09:00',
      last_sent_on TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(enabled, send_at);

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      user_id TEXT,
      props TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_events_name ON events(name, created_at);
    CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, created_at);
  `);
}

/** 015 — v5 admin panel: chek rasmining izi. Bitta chek ikkinchi buyurtmaga yuborilsa, admin ogohlantiriladi. */
function migrate015ProofHash(db: any) {
  tryExec(db, 'ALTER TABLE orders ADD COLUMN proof_hash TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_proof_hash ON orders(proof_hash) WHERE proof_hash IS NOT NULL');
}

/**
 * 016 — v6/F1: imtihon sozlamasi. Faqat ustun qo'shiladi, eski versiya bu bazada ishlayveradi.
 *  - quizzes.bundle_id: bitta fayldan chiqqan qismlarda bir xil. Limit fayl bo'yicha sanaladi, qismlar birga yechiladi.
 *  - quizzes.expires_at (ms): saqlashga joy yetmagan test, shu vaqtdan keyin o'chadi. NULL — saqlangan.
 *  - attempts.partial: to'liq imtihon emas, reytingga kirmaydi. setup: tanlangan sozlama (JSON). room_id: xona imtihoni.
 *  - rooms.count, rooms.minutes: xonada hammaga bir xil sozlama. NULL — testning o'ziniki.
 */
function migrate016ExamSetup(db: any) {
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN bundle_id TEXT');
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN expires_at INTEGER');
  tryExec(db, 'ALTER TABLE attempts ADD COLUMN partial INTEGER NOT NULL DEFAULT 0');
  tryExec(db, 'ALTER TABLE attempts ADD COLUMN setup TEXT');
  tryExec(db, 'ALTER TABLE attempts ADD COLUMN room_id TEXT');
  tryExec(db, 'ALTER TABLE rooms ADD COLUMN count INTEGER');
  tryExec(db, 'ALTER TABLE rooms ADD COLUMN minutes INTEGER');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_quizzes_bundle ON quizzes(bundle_id) WHERE bundle_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_quizzes_expires ON quizzes(expires_at) WHERE expires_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_attempts_bundle ON attempts(scope) WHERE scope = 'bundle';
  `);
}

/**
 * 017 — v6/F4: katak daftar, kunlik reja va muhrlar. Faqat jadval va ustun qo'shiladi.
 *  - question_progress: har odamning har savoldagi holati. streak: turli kunda ketma-ket to'g'ri topilgani (0 — oxirgi javob xato).
 *    filled_in: katak oxirgi marta qaysi urinishda to'lgani. Bo'sh bo'lsa, hali to'lmagan va XP berilmagan.
 *  - study_days: Toshkent kuni bo'yicha nima qilingani. goal_*: shu kun boshidagi reja, kun davomida o'zgarmaydi.
 *  - attempts.counted: urinish daftarga yozilganmi. Eski urinishlarni fon ishi bo'laklab yozadi (lib/progress.ts). Oldingi versiyaga
 *    qaytilsa, u yozgan urinishlar 0 bo'lib qoladi va keyingi yangilanishda daftarga qo'shiladi.
 *  - users.rest_day: oxirgi dam olish kuni (haftada bitta o'tkazib yuborilgan kun hisobni uzmaydi).
 */
function migrate017Progress(db: any) {
  tryExec(db, 'ALTER TABLE attempts ADD COLUMN counted INTEGER NOT NULL DEFAULT 0');
  tryExec(db, 'ALTER TABLE users ADD COLUMN rest_day TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS question_progress (
      user_id TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen INTEGER NOT NULL DEFAULT 0,
      right_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      last_at INTEGER NOT NULL,
      filled_in TEXT,
      PRIMARY KEY (user_id, quiz_id, question_id)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS study_days (
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      answered INTEGER NOT NULL DEFAULT 0,
      filled INTEGER NOT NULL DEFAULT 0,
      goal_key TEXT,
      goal_fresh INTEGER NOT NULL DEFAULT 0,
      goal_wrong INTEGER NOT NULL DEFAULT 0,
      goal_again INTEGER NOT NULL DEFAULT 0,
      goal_exam INTEGER NOT NULL DEFAULT 0,
      done_fresh INTEGER NOT NULL DEFAULT 0,
      done_wrong INTEGER NOT NULL DEFAULT 0,
      done_again INTEGER NOT NULL DEFAULT 0,
      done_exam INTEGER NOT NULL DEFAULT 0,
      sealed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS user_seals (
      user_id TEXT NOT NULL,
      seal TEXT NOT NULL,
      attempt_id TEXT,
      earned_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, seal)
    ) WITHOUT ROWID;

    CREATE INDEX IF NOT EXISTS idx_attempts_uncounted ON attempts(user_id) WHERE counted = 0;
  `);
}

/**
 * v6/F2: savoldagi rasmlar. `media_files`: diskdagi har bir rasm bir marta (sha256 bo'yicha). `question_media`: qaysi savolning qayerida.
 * slot: 'question' yoki variantning raqami ('0' dan). Bitta joydagi rasmlar tartibi `id` bo'yicha.
 */
function migrate018Media(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS media_files (
      file TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL UNIQUE,
      mime TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      bytes INTEGER NOT NULL,
      held_until INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT,
      created_at INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS question_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      slot TEXT NOT NULL,
      file TEXT NOT NULL REFERENCES media_files(file)
    );
    CREATE INDEX IF NOT EXISTS idx_question_media_question ON question_media(question_id);
    CREATE INDEX IF NOT EXISTS idx_question_media_file ON question_media(file);
    CREATE INDEX IF NOT EXISTS idx_media_files_owner ON media_files(uploaded_by);
  `);
}

/**
 * 19 — v6/F3: "Javob xato" belgilari, talaba izohlari va AI izohi keshi.
 *
 * Faqat yangi jadvallar. Avvalgi versiya ularni bilmaydi va ishlayveradi (rollback). Izohlardan shikoyat `quiz_reports` ga
 * yozilmaydi: u yerdagi yozuvlar soni testni kutubxonadan yashiradi.
 * question_reports.option_index — variantning testdagi (aralashmagan) o'rni; NULL — to'g'risi variantlar orasida yo'q.
 * question_reports.status — open: egasini kutmoqda, kept: egasi javobni qoldirgan, fixed: javob yoki variantlar o'zgargan.
 */
function migrate019Notes(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS question_reports (
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      quiz_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      option_index INTEGER,
      status TEXT NOT NULL DEFAULT 'open',
      notified_at INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (question_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_question_reports_quiz ON question_reports(quiz_id, status);

    CREATE TABLE IF NOT EXISTS question_notes (
      id TEXT PRIMARY KEY,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'visible',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE (question_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS note_votes (
      note_id TEXT NOT NULL REFERENCES question_notes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (note_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS note_reports (
      note_id TEXT NOT NULL REFERENCES question_notes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (note_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_note_reports_pending ON note_reports(status) WHERE status = 'pending';

    CREATE TABLE IF NOT EXISTS explanations (
      content_hash TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      verdict TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
}

/**
 * 020 — v6/F5: xonaning muddati. closes_at: millisekund, bo'sh bo'lsa muddat yo'q. Oldingi versiya bu ustunni bilmaydi va xonani
 * ochiq deb hisoblaydi: qaytarilganda yozgan natijalari joyida qoladi.
 */
function migrate020RoomDeadline(db: any) {
  tryExec(db, 'ALTER TABLE rooms ADD COLUMN closes_at INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_rooms_closes ON rooms(closes_at) WHERE closes_at IS NOT NULL');
}

/**
 * 021 — v6/F6: OTM va fan, takror testlar, do'st taklif qilish. Faqat jadval va ustun qo'shiladi.
 *  - quizzes.university, subject_slug: egasi ixtiyoriy belgilaydi. quizzes.file_mark: fayl izi (lib/file-mark.ts), faqat fayldan ochilgan
 *    testlarda. Ilgari yuklanganlariga shu yerda yoziladi. Oldingi versiyaga qaytib, yana yangilansa, orada yuklanganlari izsiz qoladi.
 *  - users.ref_code: taklif havolasidagi tasodifiy kod, birinchi so'ralganda yoziladi.
 *  - referrals: bitta do'st bitta qator. qualified_at: birinchi testini tugatgan vaqti (ms), cancelled_at: admin hisobdan chiqargan.
 *  - referral_rewards: berilgan mukofotlar. subscription_id: qaysi obunaga qo'shilgani, bekor qilinganda kunlar shundan olinadi.
 *    until_ms: obuna boshidan mukofot kunlari tugaguncha. Undan keyin sotib olingan kunlar shu obunaning davomida turadi.
 */
function migrate021Growth(db: any) {
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN university TEXT');
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN subject_slug TEXT');
  tryExec(db, 'ALTER TABLE quizzes ADD COLUMN file_mark TEXT');
  tryExec(db, 'ALTER TABLE users ADD COLUMN ref_code TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS universities (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short TEXT,
      aliases TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 1000
    );
    CREATE TABLE IF NOT EXISTS subjects (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      seeded INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_quizzes_section ON quizzes(university, subject_slug) WHERE university IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_attempts_solved ON attempts(quiz_id, scope, status); -- necha marta yechilgani: kutubxonada har so'rovda sanaladi
    CREATE INDEX IF NOT EXISTS idx_quizzes_file_mark ON quizzes(file_mark) WHERE file_mark IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code) WHERE ref_code IS NOT NULL;

    CREATE TABLE IF NOT EXISTS referrals (
      friend_id TEXT PRIMARY KEY,
      referrer_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      qualified_at INTEGER,
      attempt_id TEXT,
      cancelled_at INTEGER,
      cancelled_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);

    CREATE TABLE IF NOT EXISTS referral_rewards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      subscription_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      days INTEGER NOT NULL,
      until_ms INTEGER,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER,
      days_taken INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_referral_rewards_user ON referral_rewards(user_id);
  `);
  const university = db.prepare('INSERT OR IGNORE INTO universities (slug, name, short, aliases, sort) VALUES (?, ?, ?, ?, ?)');
  UNIVERSITIES.forEach(([slug, name, short, aliases], i) => university.run(slug, name, short ?? null, aliases ?? null, i));
  const subject = db.prepare('INSERT OR IGNORE INTO subjects (slug, name, seeded) VALUES (?, ?, 1)');
  for (const name of SUBJECTS) subject.run(slugOf(name), name);

  const questions = db.prepare('SELECT question_text, options, correct_answer, review_reason FROM questions WHERE quiz_id = ?');
  const mark = db.prepare('UPDATE quizzes SET file_mark = ? WHERE id = ?');
  const fromFile = db.prepare("SELECT id FROM quizzes WHERE source_type IN ('hemis', 'gemini') AND file_mark IS NULL AND COALESCE(status, '') <> 'deleted'").all() as { id: string }[];
  for (const { id } of fromFile) {
    const rows = questions.all(id) as any[];
    if (rows.length) mark.run(fileMark(rows.map((r) => ({ question: r.question_text, options: JSON.parse(r.options), correctAnswer: r.correct_answer, unclear: Boolean(r.review_reason) }))), id);
  }
}

/**
 * 022 — v6/F8.2: shaxsiy chatdagi Telegram quizi. Faqat jadval qo'shiladi.
 *
 * Quiz davom etayotganda bitta yozuv, tugagach o'chadi. Javoblar va savollar tartibi avvalgidek `attempts` da.
 *  - current_index: hozir so'ralayotgan savol, to'xtab turgan quizda davom ettiriladigan savol.
 *  - message_id: shu savolning so'rovnomasi. NULL — hali yuborilmagan: next_at kelganda qayta yuboriladi.
 *  - parts_sent: uzun savolning nechta xabari ketgani. Uzilish yoki 429 dan keyin matn ikki marta kelmaydi.
 *  - missed_at: ketma-ket javobsiz qolgan birinchi savol. app_only: Telegram'ga sig'magan savollar soni.
 */
function migrate022BotQuiz(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_quizzes (
      attempt_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      current_index INTEGER NOT NULL DEFAULT 0,
      message_id INTEGER,
      parts_sent INTEGER NOT NULL DEFAULT 0,
      missed_at INTEGER,
      seconds INTEGER NOT NULL DEFAULT 0,
      app_only INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bot_quizzes_user ON bot_quizzes(user_id);
    CREATE INDEX IF NOT EXISTS idx_bot_quizzes_due ON bot_quizzes(next_at) WHERE next_at IS NOT NULL;
  `);
}

/**
 * 023 — v6/F8.3: guruhda jonli quiz. Faqat jadval va bitta ustun qo'shiladi.
 *
 * Ism odam bo'yicha bir marta (live_players), har javobda emas. "Tayyorman" bosgan ham shu yerda: ready = 1.
 * live_sends: guruhga oxirgi daqiqada ketgan xabarlar. Bazada, chunki server o'yin o'rtasida qayta yonadi, Telegram esa sanashda davom etadi.
 * bot_polls.game_id: shu so'rovnoma guruh o'yiniga tegishli. Unda user_id va attempt_id bo'sh satr.
 */
function migrate023LiveGames(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      title TEXT NOT NULL,
      started_by TEXT,
      starter_name TEXT,
      status TEXT NOT NULL DEFAULT 'waiting',
      question_order TEXT NOT NULL,
      current_index INTEGER NOT NULL DEFAULT 0,
      seconds INTEGER NOT NULL,
      next_at INTEGER,
      message_id INTEGER,
      parts_sent INTEGER NOT NULL DEFAULT 0,
      asked_at INTEGER,
      correct INTEGER,
      empty_run INTEGER NOT NULL DEFAULT 0,
      lobby_id INTEGER,
      redraw_at INTEGER,
      drawn_at INTEGER NOT NULL DEFAULT 0,
      board_id INTEGER,
      board_at INTEGER NOT NULL DEFAULT 0,
      app_only INTEGER NOT NULL DEFAULT 0,
      queued_at INTEGER,
      ended TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_live_games_chat ON live_games(chat_id) WHERE status IN ('waiting', 'queued', 'running', 'ending');
    CREATE INDEX IF NOT EXISTS idx_live_games_next ON live_games(next_at) WHERE next_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_live_games_redraw ON live_games(redraw_at) WHERE redraw_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_live_games_status ON live_games(status);

    CREATE TABLE IF NOT EXISTS live_players (
      game_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      ready INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (game_id, user_id),
      FOREIGN KEY (game_id) REFERENCES live_games(id) ON DELETE CASCADE
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS live_answers (
      game_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      question_index INTEGER NOT NULL,
      option_index INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      ms INTEGER NOT NULL,
      PRIMARY KEY (game_id, user_id, question_index),
      FOREIGN KEY (game_id) REFERENCES live_games(id) ON DELETE CASCADE
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_live_answers_user ON live_answers(user_id);

    CREATE TABLE IF NOT EXISTS live_sends (chat_id TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_live_sends ON live_sends(at);

    ALTER TABLE bot_polls ADD COLUMN game_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_bot_polls_game ON bot_polls(game_id) WHERE game_id IS NOT NULL;
  `);
}

/** 024 — v6/F9.2: botdagi savol adminlarga qaysi xabar bo'lib borgani (src/lib/support.ts). Har adminga bitta qator. */
function migrate024Support(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS support_messages (
      admin_id TEXT NOT NULL,
      message_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      user_message_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (admin_id, message_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_support_user ON support_messages(user_id, kind, created_at);
  `);
}

/** 025 — v6/F9.3: majburiy obuna (src/services/gate.ts). Kanallar, kim so'ralgani va obunani kutib turgan fayllar. */
function migrate025Gate(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gate_channels (
      chat_id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      ends_on TEXT,
      problem TEXT,
      told TEXT,
      told_at INTEGER,
      created_at INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS gate_asks (
      user_id TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      asked_at INTEGER NOT NULL,
      joined_at INTEGER,
      left_at INTEGER,
      PRIMARY KEY (user_id, chat_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_gate_asks_chat ON gate_asks(chat_id, joined_at);

    CREATE TABLE IF NOT EXISTS gate_waits (
      user_id TEXT PRIMARY KEY,
      files TEXT NOT NULL,
      message_id INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
  `);
}

export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'baseline', up: migrate001Baseline },
  { version: 2, name: 'domain_tables_plans_categories', up: migrate002Domain },
  { version: 3, name: 'rename_saved_quizzes_to_library', up: migrate003Library },
  { version: 4, name: 'backfill_subscriptions', up: migrate004BackfillSubscriptions },
  { version: 5, name: 'admin_settings_promo_override', up: migrate005AdminV3 },
  { version: 6, name: 'bot_sessions_polls', up: migrate006BotSessions },
  { version: 7, name: 'ai_jobs', up: migrate007AiJobs },
  { version: 8, name: 'visibility_fix', up: migrate008VisibilityFix },
  { version: 9, name: 'flashcards_srs', up: migrate009Flashcards },
  { version: 10, name: 'login_start_code', up: migrate010LoginStartCode },
  { version: 11, name: 'question_review_bot_blocked', up: migrate011ReviewAndBlocked },
  { version: 12, name: 'ai_usage_file_cache', up: migrate012AiCost },
  { version: 13, name: 'tickets_mistakes', up: migrate013Screens },
  { version: 14, name: 'groups_exams_reminders_events', up: migrate014Groups },
  { version: 15, name: 'order_proof_hash', up: migrate015ProofHash },
  { version: 16, name: 'exam_setup', up: migrate016ExamSetup },
  { version: 17, name: 'question_progress', up: migrate017Progress },
  { version: 18, name: 'question_media', up: migrate018Media },
  { version: 19, name: 'question_notes', up: migrate019Notes },
  { version: 20, name: 'room_deadline', up: migrate020RoomDeadline },
  { version: 21, name: 'places_referrals_file_mark', up: migrate021Growth },
  { version: 22, name: 'bot_quizzes', up: migrate022BotQuiz },
  { version: 23, name: 'live_games', up: migrate023LiveGames },
  { version: 24, name: 'support_messages', up: migrate024Support },
  { version: 25, name: 'subscription_gate', up: migrate025Gate },
];

export function runMigrations(db: any): { applied: number[] } {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT DEFAULT (datetime('now'))
    )
  `);
  const done = new Set<number>((db.prepare('SELECT version FROM schema_migrations').all() as any[]).map((r) => r.version));
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    db.exec('BEGIN');
    try {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(m.version, m.name);
      db.exec('COMMIT');
      applied.push(m.version);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migratsiya ${m.version} (${m.name}) bajarilmadi: ${(err as Error).message}`);
    }
  }
  loadPlansFromDb(db);
  return { applied };
}
