/**
 * QUIZGEN v3 — Server (M0 xavfsizlik bosqichi)
 * 
 * M0 da hal qilingan xavfsizlik muammolari:
 * S2  — JWT server sessiyasi (userId hech qachon so'rovdan olinmaydi)
 * S3  — Demo auth faqat ENABLE_DEMO_AUTH=true && NODE_ENV!==production da
 * S4  — pay-demo faqat test muhitida
 * S5  — completeOrder ikki marta chaqirilsa bloklanadi
 * S6  — AI kvota req.user.uid dan (body dan emas)
 * S7  — Kriptorafik xavfsiz login token (crypto.randomBytes)
 * S8  — TMA initData HMAC tekshiruvi serverda
 * S9  — TMA da localStorage eski foydalanuvchi tozalanadi (client tomonda)
 * S10 — To'g'ri javoblar klientga yuborilmaydi (quiz GET da correctAnswer yo'q)
 * S11 — Quiz GET/PUT/DELETE da egalilik tekshiruvi
 * S12 — Telegram xabarlarida HTML escape
 * S13 — helmet, rate-limit, CORS, magic-bytes
 * S14 — Production da express.static faqat dist/ ni ko'rsatadi
 */

import express from 'express';
import 'dotenv/config';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { z } from 'zod';

import { verifyTelegramWidgetAuth, verifyTelegramWebAppData } from './src/lib/telegram-auth.ts';
import { 
  DATA_DIR,
  initDatabase, 
  upsertUser, 
  createQuiz, 
  getQuiz, 
  getUserQuizzes, 
  getPublicQuizzes, 
  updateQuiz, 
  deleteQuiz, 
  getAttempt, 
  getUserAttempts,
  listAttempts,
  createAttempt,
  getActiveAttempt,
  updateAttemptAnswers,
  finishAttempt,
  getUserStats,
  currentStreak,
  getQuizLeaderboard,
  updateUserGamification,
  getQuizQuestions,
  PRICING_PLANS,
  createOrder,
  getOrder,
  completeOrder,
  getUserOrders,
  getUserSubscription,
  createAuthToken,
  getAuthToken,
  pollAuthToken,
  getUser,
  getPlanLevel,
  getAdminStats,
  addAuditLog,
  cancelUserSubscription,
  saveQuizToLibrary,
  removeQuizFromLibrary,
  isQuizSavedByUser,
  getUserSavedQuizzes,
  searchPublicQuizzes,
  countPublicQuizzes,
  getSavedQuizIds,
  getDashboard,
  getFeaturedQuizzes,
  getQuizBySlug,
  forkQuiz,
  countUserFiles,
  deleteQuizFile,
  keepTemporary,
  dropTemporary,
  getDatabase,
  reportQuiz,
  createLibraryFolder,
  getUserLibraryFolders,
  deleteLibraryFolder,
  generateSlug,
  banUser,
  unbanUser,
  bulkGrantSubscriptions,
  getBroadcasts,
  recoverBroadcasts,
  getReportedQuestions,
  getReviewQuestions,
  setReviewAnswer,
  setReviewRemoved,
  setQuizVisibility,
  getReportedQuizzes,
  resolveReport,
  featureQuiz,
  hideQuiz,
  exportUsersCsv,
  exportQuizzesCsv
} from './src/lib/db.ts';
import { giftText, sendTelegramMessage, canTellAdmins, tellAdmins } from './src/services/telegram-bot.ts';
import { flushErrors, reportError, routeOf, serverError, startErrorReports } from './src/lib/error-report.ts';
import { sendWeeklyReport } from './src/services/weekly-report.ts';
import { prepareBot, launchBot, createWebhookHandler, botMode, getBot, stopBot } from './src/bot/index.ts';
import { runQuizTimers } from './src/bot/chat-solve.ts';
import { runLiveTimers } from './src/bot/live-game.ts';
import { cameFromLive } from './src/bot/live-results.ts';
import { dropOldLive, wakeLive } from './src/lib/live-games.ts';
import {
  createPromoCode, deletePromoCode, getPromoCodes, MIN_ORDER_SOM, PROMO_TRIES, promoByCode, promoCodeById, promoLink, promoOffer, promoPost,
  promoProblem, promoTry, promoUses, redeemFreeDaysPromo, validatePromoCode
} from './src/lib/promos.ts';
import { 
  createAccessToken, 
  createRefreshToken, 
  verifyRefreshToken,
  requireAuth,
  optionalAuth,
  requireAdmin,
  sessionUid
} from './src/middleware/auth.ts';
import { 
  generateSecureToken, 
  generateId, 
  sanitizeString
} from './src/lib/security.ts';
import {
  getEffectiveEntitlements,
  publicPlanLimits,
  requireFeature,
  requireExportFormat,
  requireAiQuota,
  checkAndExpireSubscriptions,
  activateSubscription,
  clearEntitlementsCache
} from './src/lib/entitlements.ts';
import { 
  handleClickPrepare, 
  handleClickComplete, 
  generateClickPaymentUrl 
} from './src/services/payments/click.ts';
import { 
  handlePaymeRpc, 
  verifyPaymeAuth, 
  generatePaymePaymentUrl 
} from './src/services/payments/payme.ts';
import { 
  MANUAL_PAYMENT_CONFIG, 
  receiveProof, 
  handleApproveManualPayment, 
  handleRejectManualPayment 
} from './src/services/payments/manual.ts';
import { getOrderByProofUrl } from './src/lib/db.ts';
import { proofUrl, proofFilePath } from './src/lib/proofs.ts';
import { env, parseTrustProxy } from './src/lib/env.ts';
import { pingDatabase, closeDatabase } from './src/lib/db.ts';
import { FileParseError, closeParsePool, parsePoolStats } from './src/lib/file-parse.ts';
import { mountSpa, resolveDistPath } from './src/lib/spa.ts';
import { mountSeo } from './src/lib/seo.ts';
import { createShutdown } from './src/lib/shutdown.ts';
import { runSubscriptionCron } from './src/services/subscription-cron.ts';
import { createAttemptsRouter, publicAttempt } from './src/routes/attempts.ts';
import { createShareRouter } from './src/routes/share.ts';
import { createRoomsRouter } from './src/routes/rooms.ts';
import { createPlannerRouter } from './src/routes/planner.ts';
import { createProgressRouter } from './src/routes/progress.ts';
import { startCatchUp } from './src/lib/progress.ts';
import { track } from './src/lib/events.ts';
import { starsPrices } from './src/services/payments/stars.ts';
import { runReminders } from './src/services/reminders.ts';
import { closeGateAsks, gateFor } from './src/services/gate.ts';
import { gateLeft, gateTitle, type GateAction } from './shared/gate.ts';
import { CACHE_LIMITS, sweepCache } from './src/lib/file-cache.ts';
import { tellWrongAnswers } from './src/services/wrong-answers.ts';
import { createNotesRouter } from './src/routes/notes.ts';
import { closeRooms, resumeRooms, stopRooms } from './src/services/room-board.ts';
import { createAdminRouter } from './src/routes/admin.ts';
import { buildSession as buildFlashSession, review as reviewFlashcard } from './src/services/flashcards.ts';
import { exportQuiz, contentDisposition, EXPORT_FORMATS, type ExportFormat } from './src/services/export.ts';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getAbout } from './src/lib/about.ts';
import { MEDIA_TYPES, mediaDir, mediaPath, onMediaFull, saveImage, sweepMedia, sweepStaging } from './src/lib/media.ts';
import { shownImages } from './src/lib/question-order.ts';
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_PLACE } from './shared/media.ts';
import { enqueueAiJob, getAiJob, publicJobError, recoverAiJobs } from './src/services/ai-jobs.ts';
import { AiBudgetError, AI_FAILED_MESSAGE, isKnownModel, onAiBudgetExhausted, onAiModelMissing } from './src/services/ai.service.ts';
import { countReasons } from './shared/draft.ts';
import { BROADCAST_MAX_LENGTH, startBroadcast, stopBroadcast } from './src/services/broadcast.ts';
import { getProvider, listConfiguredProviders } from './src/services/payments/providers.ts';
import { joinByLink } from './src/lib/referrals.ts';
import { createReferralRouter } from './src/routes/referrals.ts';
import { FAN_MAX, getSection, listPlaces, listSections, placeOf, subjectSlug, universityExists } from './src/lib/places.ts';
import { slugOf } from './shared/slug.ts';
import { canViewQuiz, canEditQuiz, canSeeAnswers, isAdminActor, sanitizeQuizForClient } from './src/lib/access.ts';
import { validateBody, validateQuery } from './src/lib/validate.ts';
import { MAX_QUESTIONS_CEILING } from './src/lib/plan-defaults.ts';
import { QuizCreationService } from './src/services/quiz-creation.service.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** /api/health uchun versiya: package.json (manbada — yonida, bundle'da — dist/ ning ota papkasida) */
const APP_VERSION: string = (() => {
  for (const p of [path.join(__dirname, 'package.json'), path.join(__dirname, '..', 'package.json')]) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')).version; } catch { /* keyingisi */ }
  }
  return process.env.npm_package_version || 'unknown';
})();

// S13 / F0.7 — multer: hajm chegarasi MAX_UPLOAD_MB (default 5). Parse worker thread'da (src/lib/file-parse.ts)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });

/** Fayl bilan ishlovchi marshrutlar uchun: FileParseError (429 navbat to'la, 422 timeout, 400 yaroqsiz) → mos status */
function sendFileError(res: express.Response, err: any, fallbackStatus: number) {
  if (err instanceof FileParseError) return res.status(err.status).json({ error: err.message, code: err.code });
  // Kutubxona yoki Gemini xatosining matni odamga chiqmaydi, faqat logga
  reportError(routeOf(res.req), err);
  return res.status(fallbackStatus).json({ error: "Faylni qayta ishlab bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
}

// === SERVER ISHGA TUSHIRISH ===
async function startServer() {
  // Ma'lumotlar bazasini ishga tushirish
  initDatabase();
  const recovered = recoverAiJobs();
  if (recovered) console.log(`Yarim qolgan ${recovered} ta AI vazifasi bekor qilindi, kvota qaytarildi.`);
  const cutBroadcasts = recoverBroadcasts();
  if (cutBroadcasts) console.warn(`${cutBroadcasts} ta xabarnoma server o'chgani uchun oxirigacha yuborilmagan (admin panelda "to'xtagan").`);

  const app = express();
  // F0.3 — nginx orqasida haqiqiy klient IP (rate-limit har foydalanuvchiga alohida bo'lishi uchun)
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));
  const PORT = env.PORT;
  const APP_URL = env.APP_URL;
  const isDev = env.isDev;

  // === S13 — Helmet (HTTP xavfsizlik sarlavhalari) ===
  app.use(helmet({
    contentSecurityPolicy: isDev ? false : {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://telegram.org"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:", "blob:"],
        connectSrc: ["'self'", "https://api.telegram.org"],
        // Telegram Login vidjeti shu iframe ichida ishlaydi
        frameSrc: ["https://oauth.telegram.org"],
        // Telegram Web / Mini App sahifani iframe ichida ochadi
        frameAncestors: ["'self'", "https://web.telegram.org", "https://*.telegram.org"],
      }
    },
    frameguard: false, // X-Frame-Options o'rniga CSP frame-ancestors
    // Vidjet kirish oynasi (popup) natijani sahifaga qaytara olishi uchun
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
  }));

  // === S13 — CORS ===
  app.use((req, res, next) => {
    const allowedOrigins = [
      `http://localhost:${PORT}`,
      APP_URL,
      'https://telegram.org'
    ];
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else if (isDev) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());

  // === S13 — Rate Limiting ===
  // Yotoqxona Wi-Fi'sida yuzlab talaba bitta IP'da o'tiradi: kirgan foydalanuvchi uid bo'yicha,
  // mehmon esa IP bo'yicha keng limit bilan sanaladi (docs/TZ_V5.md, "Limitlar").
  const HOUR = 60 * 60 * 1000;
  const limit = (n: number) => (env.NODE_ENV === 'test' ? 100000 : n);
  const ipKey = (req: express.Request) => `ip:${ipKeyGenerator(req.ip || '')}`;
  const TOO_MANY = { error: "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.", code: 'RATE_LIMITED' };
  const limiterBase = { standardHeaders: true, legacyHeaders: false, message: TOO_MANY };

  // telegram-code, telegram-widget
  const loginStartLimiter = rateLimit({ ...limiterBase, windowMs: HOUR, max: limit(200), keyGenerator: ipKey });

  // Kirishni kutish: daqiqasiga 60 ta (3 daqiqalik oynada 180), har bir kirish so'rovi alohida. Yo'q token IP bo'yicha.
  const loginPollLimiter = rateLimit({
    ...limiterBase,
    windowMs: 3 * 60 * 1000,
    max: limit(180),
    keyGenerator: (req) => {
      const token = String(req.query.token || req.body?.token || '');
      return /^[0-9a-f]{64}$/.test(token) && getAuthToken(token) ? `login:${token}` : ipKey(req);
    },
  });

  // auth/tma: imzo to'g'ri bo'lsa Telegram ID bo'yicha, noto'g'ri bo'lsa IP bo'yicha (tekshiruv natijasi res.locals.tma da)
  const tmaUserLimiter = rateLimit({
    ...limiterBase, windowMs: HOUR, max: limit(60),
    keyGenerator: (_req, res) => `tg:${res.locals.tma?.user?.id}`,
    skip: (_req, res) => !res.locals.tma?.user,
  });
  const tmaBadSignatureLimiter = rateLimit({
    ...limiterBase, windowMs: HOUR, max: limit(100), keyGenerator: ipKey,
    skip: (_req, res) => Boolean(res.locals.tma?.user),
  });

  // v6/F9.1: promokodni tanlab topishga qarshi. Tekshirish, ishlatish, kodli buyurtma va botdagi urinish bitta hisobda
  const promoGuard: express.RequestHandler = (req, res, next) => {
    const ok = req.user ? promoTry(`u:${req.user.uid}`, limit(PROMO_TRIES.user)) : promoTry(ipKey(req), limit(PROMO_TRIES.guest));
    if (ok) next(); else res.status(429).json(TOO_MANY);
  };

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 daqiqa
    max: env.NODE_ENV === 'test' ? 100000 : 5,
    message: { error: "Juda ko'p AI so'rov. Biroz kuting." },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.uid || ipKeyGenerator(req.ip || ''),
  });

  // v6/F3: izoh, "Foydali", shikoyat va "Javob xato". O'z faylidagi xatolarni ketma-ket belgilab chiqadigan odamga ham yetadi
  const noteLimiter = rateLimit({ ...limiterBase, windowMs: HOUR, max: limit(300), keyGenerator: (req) => `u:${req.user!.uid}` });
  // Tayyor AI izohi limitdan yechilmaydi, shuning uchun bosishlar soni alohida chegaralanadi
  const explainLimiter = rateLimit({ ...limiterBase, windowMs: 60 * 1000, max: limit(20), keyGenerator: (req) => `u:${req.user!.uid}` });

  // v6/F9.3: majburiy obuna. Yangi fayl va yangi test oldida turadi, mehmonga va o'chiq bo'lsa hech kimga ta'sir qilmaydi
  const gate = (action: GateAction): express.RequestHandler => async (req, res, next) => {
    const channels = await gateFor(req.user?.uid, action);
    if (!channels) return next();
    res.status(403).json({ error: `${gateTitle(channels)}: ${channels.map((c) => c.title).join(', ')}.`, code: 'SUBSCRIBE', channels });
  };
  const gateLimiter = rateLimit({ ...limiterBase, windowMs: 60 * 1000, max: limit(20), keyGenerator: (req) => `u:${req.user!.uid}` });

  // v6/F5: xona tahlili hamma javobni qayta o'qiydi, Excel va yangi test ham shundan
  const roomAnalysisLimiter = rateLimit({ ...limiterBase, windowMs: 60 * 1000, max: limit(30), keyGenerator: (req) => `u:${req.user!.uid}` });

  // O'z limiti bor yoki limitsiz yo'llar: kirish, monitoring, Telegram va to'lov webhook'lari (ular imzo bilan himoyalangan)
  const OWN_LIMIT = /^\/(health|telegram\/webhook|auth\/(check-login-code|telegram-code|telegram-widget|tma)|payments\/(click(\/(prepare|complete))?|payme))\/?$/;
  // v6/F2 — savollardagi rasmlar. Ruxsat nomning o'zida (src/lib/media.ts), limitga kirmaydi: 200 rasmli test odatdagi statik fayl kabi ochiladi.
  // ETag va Last-Modified yuborilmaydi: fayl vaqti variantlarning asl tartibini bildirib qo'yardi
  app.get('/api/media/:file', (req, res) => {
    const { file } = req.params;
    if (!mediaPath(file)) return res.status(404).json({ error: 'Rasm topilmadi.' });
    res.sendFile(file, { root: mediaDir(), etag: false, lastModified: false, maxAge: '365d', immutable: true, headers: { 'Content-Type': MEDIA_TYPES[file.split('.')[1]], 'X-Content-Type-Options': 'nosniff' } }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Rasm topilmadi.' });
    });
  });

  const generalLimiter = rateLimit({
    ...limiterBase,
    windowMs: 15 * 60 * 1000,
    max: (req) => limit(sessionUid(req) ? 900 : 3000),
    keyGenerator: (req) => {
      const uid = sessionUid(req);
      return uid ? `u:${uid}` : ipKey(req);
    },
    skip: (req) => OWN_LIMIT.test(req.path),
  });

  app.use('/api/', generalLimiter);

  // v5/F8.6: tarif talab qilgan har javob (402) bitta joyda sanaladi
  app.use('/api/', (req, res, next) => {
    res.on('finish', () => { if (res.statusCode === 402 && req.user) track('paywall_view', req.user.uid, { from: 'limit' }); });
    next();
  });

  // === Sessiya cookie'lari (httpOnly) ===
  function setSessionCookies(res: express.Response, accessToken: string, refreshToken: string) {
    const base = { httpOnly: true, secure: !isDev, sameSite: 'strict' as const };
    res.cookie('access_token', accessToken, { ...base, path: '/', maxAge: 15 * 60 * 1000 });
    res.cookie('refresh_token', refreshToken, { ...base, path: '/api/auth', maxAge: 30 * 24 * 60 * 60 * 1000 });
  }

  /** Sessiya egasi: /auth/me va /auth/refresh javobida bir xil */
  const sessionUser = (user: NonNullable<ReturnType<typeof getUser>>, role: string) => ({
    uid: user.id,
    displayName: [user.first_name, user.last_name].filter(Boolean).join(' '),
    username: user.username,
    photoURL: user.photo_url,
    role,
    streak_days: currentStreak(user),
    xp: user.xp || 0,
    authType: 'telegram'
  });

  // === CSRF himoyasi: cookie bilan keladigan o'zgartiruvchi so'rovlar Origin tekshiruvidan o'tadi ===
  app.use('/api/', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.headers.authorization) return next(); // Bearer — CSRF xavfi yo'q
    if (req.path.startsWith('/payments/')) return next(); // webhooklar o'z imzosi bilan himoyalangan
    if (!req.cookies?.access_token && !req.cookies?.refresh_token) return next();
    const origin = req.headers.origin || (req.headers.referer ? new URL(String(req.headers.referer)).origin : '');
    const allowed = [APP_URL, `http://localhost:${PORT}`];
    if (origin && allowed.includes(origin)) return next();
    return res.status(403).json({ error: "So'rov manbasi ruxsat etilmagan.", code: 'CSRF' });
  });

  // === Gemini AI ===
  if (!env.GEMINI_API_KEY) console.warn("GEMINI_API_KEY topilmadi. HEMIS testlari ishlashda davom etadi.");
  else console.log(`[AI] model: ${env.GEMINI_MODEL}, kunlik budjet: $${env.AI_DAILY_BUDGET_USD}`);
  if (!isKnownModel(env.GEMINI_MODEL)) console.warn(`[DIQQAT] ${env.GEMINI_MODEL} narxi jadvalda yo'q: xarajat eng qimmat model narxida hisoblanadi (src/services/ai.service.ts)`);

  for (const w of env.warnings) console.warn(`[DIQQAT] ${w}`);

  const telegramBotToken = env.TELEGRAM_BOT_TOKEN || '';
  const telegramBotUsername = env.TELEGRAM_BOT_USERNAME;
  const adminIds = env.ADMIN_TELEGRAM_IDS;

  // Kunlik AI budjeti tugasa adminga bitta xabar (kuniga bir marta)
  onAiBudgetExhausted(({ spentUsd, budgetUsd }) => {
    const text = `<b>Bugungi AI budjeti tugadi</b>\n\nSarflandi: $${spentUsd.toFixed(2)}, budjet: $${budgetUsd}.\nAI ertaga (Toshkent vaqti bilan 00:00 da) o'zi yoqiladi. HEMIS fayl o'qish ishlayapti.\n\nKim qancha sarflagani: Admin panel, Tariflar bo'limi. Budjetni oshirish: .env dagi AI_DAILY_BUDGET_USD.`;
    for (const id of adminIds) sendTelegramMessage(telegramBotToken, id, text);
  });

  // Google modelni topmasa (404): kuniga bir marta, qaysi sozlamani o'zgartirish bilan
  onAiModelMissing((text) => { for (const id of adminIds) sendTelegramMessage(telegramBotToken, id, text); });

  // Rasmlar uchun joy tugasa: savollar rasmsiz saqlanaveradi, adminga kuniga bir marta xabar
  onMediaFull((bytes) => {
    const text = `<b>Rasmlar uchun joy tugadi</b>\n\nSavollardagi rasmlar ${(bytes / 1024 ** 3).toFixed(1)} GB joy egalladi. Yangi fayllarning matni saqlanyapti, rasmi esa qo'shilmayapti.\n\nNima qilish kerak: docs/RUNBOOK.md, "Disk to'lganda".`;
    for (const id of adminIds) sendTelegramMessage(telegramBotToken, id, text);
  });

  // Telegram Bot ishga tushirish
  if (telegramBotToken && env.NODE_ENV !== 'test') {
    const tgBot = prepareBot(telegramBotToken, APP_URL)!;
    if (botMode() === 'webhook') {
      // Telegram secret_token sarlavhasini yuboradi, grammY uni tekshiradi. Marshrut SPA/404 dan OLDIN ulanadi.
      app.post('/api/telegram/webhook', createWebhookHandler(tgBot));
    }
    launchBot(tgBot, APP_URL).catch((e) => reportError('Bot ishga tushmadi', e));
  }

  // ===================================================
  // 1. TIZIM KONFIGURATSIYASI (ochiq endpoint)
  // ===================================================
  // F0.6 — monitoring/HEALTHCHECK uchun (auth talab qilinmaydi, rate-limitdan tashqarida)
  app.get('/api/health', (req, res) => {
    const db = pingDatabase();
    res.status(db ? 200 : 503).setHeader('Cache-Control', 'no-store');
    res.json({
      ok: db,
      db: db ? 'ok' : 'error',
      uptime: Math.round(process.uptime()),
      version: APP_VERSION,
      memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
      parse: parsePoolStats(),
    });
  });

  app.get('/api/config', (req, res) => {
    res.json({
      hasGeminiKey: Boolean(env.GEMINI_API_KEY),
      hasTelegramBot: Boolean(env.TELEGRAM_BOT_TOKEN),
      telegramBotUsername,
      appUrl: APP_URL,
      maxUploadMb: env.MAX_UPLOAD_MB,
      hasAbout: getAbout() !== null
    });
  });
  // v6/F9.2 — loyiha muallifi. null: admin ko'rsatishni yoqmagan
  app.get('/api/about', (_req, res) => res.json({ about: getAbout() }));

  // ===================================================
  // 2. AUTENTIFIKATSIYA (Auth)
  // ===================================================

  // 2.1 — TMA initData server tekshiruvi (S8 fix)
  // S8 — HMAC va auth_date (24 soat) serverda tekshiriladi; natija limit kaliti uchun ham kerak
  const verifyInitData: express.RequestHandler = (req, res, next) => {
    if (!telegramBotToken) return res.status(503).json({ error: "Bot sozlanmagan." });
    const v = verifyTelegramWebAppData(req.body.initData, telegramBotToken);
    res.locals.tma = v.valid ? { user: v.user, startParam: v.startParam } : {};
    next();
  };
  app.post('/api/auth/tma', validateBody(z.object({ initData: z.string().min(10).max(4096) })), verifyInitData, tmaBadSignatureLimiter, tmaUserLimiter, async (req, res) => {
    try {
      const tgUser = res.locals.tma.user;
      if (!tgUser) {
        return res.status(401).json({ error: "Telegram ma'lumotlari haqiqiy emas yoki eskirgan. Ilovani qayta oching." });
      }
      const isAdmin = adminIds.includes(String(tgUser.id));
      const isNew = !getUser(String(tgUser.id));

      const user = upsertUser({
        id: String(tgUser.id),
        first_name: tgUser.first_name,
        last_name: tgUser.last_name,
        username: tgUser.username,
        photo_url: tgUser.photo_url,
        role: isAdmin ? 'admin' : 'student'
      });
      if (isNew) joinByLink(user.id, res.locals.tma.startParam);

      if ((getUser(user.id) as any)?.is_banned) {
        return res.status(403).json({ error: "Hisobingiz bloklangan.", code: 'BANNED' });
      }
      cameFromLive(telegramBotToken, user.id, res.locals.tma.startParam);
      const sub = getUserSubscription(String(tgUser.id));
      const accessToken = createAccessToken({
        uid: user.id,
        role: isAdmin ? 'admin' : 'student',
        plan: (sub.plan as any) || 'free'
      });
      const refreshToken = createRefreshToken(user.id);

      // S2 — Refresh token httpOnly cookie da saqlanadi
      setSessionCookies(res, accessToken, refreshToken);

      return res.json({ 
        success: true, 
        user: {
          uid: user.id,
          displayName: [user.first_name, user.last_name].filter(Boolean).join(' '),
          username: user.username,
          photoURL: user.photo_url,
          role: isAdmin ? 'admin' : (user.role || 'student'),
          streak_days: currentStreak(user),
          xp: user.xp || 0,
          authType: 'tma'
        },
        accessToken,
        subscription: sub
      });
    } catch (err: any) {
      serverError(res, err, err.message || "TMA autentifikatsiyada xatolik");
    }
  });

  // 2.2 — Telegram Widget auth
  app.post('/api/auth/telegram-widget', loginStartLimiter, validateBody(z.object({ widgetData: z.record(z.string(), z.any()) })), (req, res) => {
    try {
      const { widgetData } = req.body;
      if (!widgetData) {
        return res.status(400).json({ error: "widgetData talab qilinadi." });
      }

      if (!telegramBotToken) {
        return res.status(503).json({ error: "Bot sozlanmagan." });
      }
      if (!verifyTelegramWidgetAuth(widgetData, telegramBotToken)) {
        return res.status(401).json({ error: "Telegram widget imzosi mos kelmadi yoki eskirgan." });
      }

      const isAdmin = adminIds.includes(String(widgetData.id));
      const user = upsertUser({
        id: String(widgetData.id),
        first_name: widgetData.first_name,
        last_name: widgetData.last_name,
        username: widgetData.username,
        photo_url: widgetData.photo_url,
        role: isAdmin ? 'admin' : 'student'
      });

      if ((getUser(user.id) as any)?.is_banned) {
        return res.status(403).json({ error: "Hisobingiz bloklangan.", code: 'BANNED' });
      }
      const sub = getUserSubscription(user.id);
      const accessToken = createAccessToken({
        uid: user.id,
        role: isAdmin ? 'admin' : 'student',
        plan: (sub.plan as any) || 'free'
      });
      const refreshToken = createRefreshToken(user.id);

      setSessionCookies(res, accessToken, refreshToken);

      return res.json({ 
        success: true,
        user: {
          uid: user.id,
          displayName: [user.first_name, user.last_name].filter(Boolean).join(' '),
          username: user.username,
          photoURL: user.photo_url,
          role: isAdmin ? 'admin' : (user.role || 'student'),
          streak_days: currentStreak(user),
          xp: user.xp || 0,
          authType: 'widget'
        },
        accessToken,
        subscription: sub
      });
    } catch (err: any) {
      serverError(res, err, err.message || "Autentifikatsiyada xatolik");
    }
  });

  // 2.3 — Token yangilash (Refresh)
  app.post('/api/auth/refresh', (req, res) => {
    try {
      const refreshToken = req.cookies?.refresh_token;
      if (!refreshToken) {
        return res.status(401).json({ error: "Refresh token topilmadi." });
      }

      const payload = verifyRefreshToken(refreshToken);
      if (!payload) {
        res.clearCookie('refresh_token', { path: '/api/auth' });
        return res.status(401).json({ error: "Refresh token yaroqsiz." });
      }

      const user = getUser(payload.uid);
      if (!user) {
        res.clearCookie('refresh_token', { path: '/api/auth' });
        return res.status(401).json({ error: "Foydalanuvchi topilmadi." });
      }
      if ((user as any).is_banned) {
        res.clearCookie('refresh_token', { path: '/api/auth' });
        res.clearCookie('access_token', { path: '/' });
        return res.status(403).json({ error: "Hisobingiz bloklangan.", code: 'BANNED' });
      }

      const isAdmin = adminIds.includes(String(user.id));
      const role = isAdmin ? 'admin' : ((user.role as any) || 'student');
      const sub = getUserSubscription(user.id);
      const newAccessToken = createAccessToken({
        uid: user.id,
        role,
        plan: (sub.plan as any) || 'free'
      });

      res.cookie('access_token', newAccessToken, { httpOnly: true, secure: !isDev, sameSite: 'strict', path: '/', maxAge: 15 * 60 * 1000 });
      // Token sahifada saqlanmaydi: yangi ochilgan sahifa kim kirganini ham shu javobdan biladi (v6/F7.5)
      res.json({ success: true, accessToken: newAccessToken, subscription: sub, role, user: sessionUser(user, role) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 2.4 — Chiqish (Logout)
  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('refresh_token', { path: '/api/auth' });
    res.clearCookie('access_token', { path: '/' });
    res.json({ success: true });
  });

  // 2.5 — Demo auth (S3 fix — faqat test muhitida)
  if (isDev && env.ENABLE_DEMO_AUTH) {
    app.post('/api/auth/demo', loginStartLimiter, (req, res) => {
      const demoId = 'demo_' + generateId().substring(0, 8);
      const user = upsertUser({
        id: demoId,
        first_name: 'Demo Foydalanuvchi',
        role: 'student'
      });
      const accessToken = createAccessToken({ uid: demoId, role: 'student', plan: 'free' });
      setSessionCookies(res, accessToken, createRefreshToken(demoId));
      res.json({ success: true, user, accessToken });
    });
  }

  // 2.6 — Telegram orqali brauzerga kirish: token + secret (faqat shu brauzerga), start_code (havola orqali botga)
  app.post('/api/auth/telegram-code', loginStartLimiter, (req, res) => {
    try {
      if (env.isProduction && !telegramBotToken) return res.status(503).json({ error: "Telegram orqali kirish hozircha sozlanmagan." });
      const rec = createAuthToken();
      const botUrl = `https://t.me/${telegramBotUsername}?start=login_${rec.start_code}`;
      res.json({
        success: true,
        token: rec.token,
        secret: rec.secret, // faqat bir marta qaytariladi; botga/URL ga qo'yilmaydi
        botUrl,
        expiresAt: rec.expires_at
      });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 2.7 — Brauzer login holati. GET faqat holatni aytadi (sessiya bermaydi), shuning uchun kutish paytida shu so'raladi.
  // Sessiya faqat POST + secret bilan, bir marta beriladi.
  app.get('/api/auth/check-login-code', loginPollLimiter, (req, res) => {
    const rec = getAuthToken(String(req.query.token || ''));
    let status: string = rec?.status || 'invalid';
    if (status === 'consumed') status = 'invalid';
    else if (rec && (status === 'pending' || status === 'authorized') && rec.expires_at < Date.now()) status = 'expired';
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status });
  });

  const loginPollSchema = z.object({
    token: z.string().regex(/^[0-9a-f]{64}$/, "Token noto'g'ri formatda"),
    secret: z.string().regex(/^[0-9a-f]{64}$/, "Secret noto'g'ri formatda"),
  });
  app.post('/api/auth/check-login-code', loginPollLimiter, validateBody(loginPollSchema), (req, res) => {
    try {
      const { token, secret } = req.body as z.infer<typeof loginPollSchema>;
      const result = pollAuthToken(token, secret);
      if (result.state !== 'authorized') {
        return res.json({ authorized: false, status: result.state });
      }
      const u = result.user;
      const isAdmin = adminIds.includes(String(u.id));
      const role = isAdmin ? 'admin' : (u.role || 'student');
      if ((u as any).is_banned) {
        return res.status(403).json({ error: "Hisobingiz bloklangan.", code: 'BANNED' });
      }
      const sub = getUserSubscription(u.id);
      const accessToken = createAccessToken({ uid: u.id, role: role as any, plan: (sub.plan as any) || 'free' });
      setSessionCookies(res, accessToken, createRefreshToken(u.id));
      return res.json({
        authorized: true,
        status: 'authorized',
        user: {
          uid: u.id,
          displayName: [u.first_name, u.last_name].filter(Boolean).join(' '),
          username: u.username,
          role,
          authType: 'telegram'
        },
        accessToken,
        subscription: sub
      });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 2.8 — Joriy foydalanuvchi ma'lumotlari (sessiyadagi)
  app.get('/api/auth/me', requireAuth, (req, res) => {
    const user = getUser(req.user!.uid);
    if (!user) {
      return res.status(404).json({ error: "Foydalanuvchi topilmadi." });
    }
    const isAdmin = adminIds.includes(String(user.id));
    const role = isAdmin ? 'admin' : (user.role || 'student');
    const sub = getUserSubscription(user.id);
    res.json({ success: true, user: sessionUser(user, role), subscription: sub });
  });

  // ===================================================
  // 3. TARIFLAR VA OBUNA
  // ===================================================

  // Tariflar sahifasi ochildi (qolgan voqealarni server o'zi yozadi)
  app.post('/api/events/paywall', requireAuth, (req, res) => {
    track('paywall_view', req.user!.uid, { from: 'pricing' });
    res.json({ success: true });
  });

  // Tariflar ro'yxati (ochiq)
  app.get('/api/pricing/plans', (req, res) => {
    res.json({ success: true, plans: PRICING_PLANS, limits: publicPlanLimits() });
  });

  // Kabinet: davom etayotgan urinish, testlar, ketma-ket kunlar, xatolar
  app.get('/api/me/dashboard', requireAuth, (req, res) => {
    try {
      res.json({ success: true, ...getDashboard(req.user!.uid) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // M1: Foydalanuvchining to'liq huquq va limitlari (entitlements)
  app.get('/api/me/entitlements', requireAuth, (req, res) => {
    try {
      const entitlements = getEffectiveEntitlements(req.user!.uid);
      res.json({ success: true, entitlements });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Joriy foydalanuvchi obuna holati (S2: req.user dan)
  app.get('/api/subscriptions/status', requireAuth, (req, res) => {
    try {
      const status = getUserSubscription(req.user!.uid);
      const effective = getEffectiveEntitlements(req.user!.uid);
      res.json({ success: true, subscription: status, entitlements: effective });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Yangi buyurtma yaratish (S2: userId req.user dan)
  const orderSchema = z.object({
    plan: z.enum(['start', 'pro', 'master']),
    paymentMethod: z.enum(['click', 'payme', 'telegram', 'stars', 'manual', 'demo', 'pending']).optional(),
    promoCode: z.string().trim().max(40).optional(),
  });
  app.post('/api/subscriptions/order', requireAuth, validateBody(orderSchema), (req, res, next) => (req.body.promoCode ? promoGuard(req, res, next) : next()), (req, res) => {
    try {
      const { plan, paymentMethod, promoCode } = req.body as z.infer<typeof orderSchema>;
      const order = createOrder({
        userId: req.user!.uid,
        plan,
        paymentMethod: paymentMethod || 'pending',
        promoCode
      });
      res.json({ success: true, order });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // S4/S5 fix — Demo to'lov faqat test muhitida + qayta to'lov bloklanadi
  if (isDev && env.ENABLE_DEMO_AUTH) {
    app.post('/api/subscriptions/pay-demo', requireAuth, (req, res) => {
      try {
        const { orderId } = req.body;
        if (!orderId) {
          return res.status(400).json({ error: "orderId talab qilinadi." });
        }
        // S5 — Buyurtma egasini tekshirish
        const order = getOrder(orderId);
        if (!order) {
          return res.status(404).json({ error: "Buyurtma topilmadi." });
        }
        if (order.user_id !== req.user!.uid) {
          return res.status(403).json({ error: "Bu buyurtma sizniki emas." });
        }
        // S5 — Allaqachon bajarilgan buyurtmani qayta bajartirish mumkin emas
        if (order.status === 'completed') {
          return res.status(400).json({ error: "Bu buyurtma allaqachon bajarilgan." });
        }
        const result = completeOrder(orderId, 'demo');
        if (!result.success) {
          return res.status(400).json({ error: result.message || "To'lov amalga oshmadi." });
        }
        res.json({ success: true, user: result.user, order: result.order });
      } catch (err: any) {
        serverError(res, err);
      }
    });
  }

  // Foydalanuvchi buyurtmalari tarixi
  app.get('/api/subscriptions/orders', requireAuth, (req, res) => {
    try {
      const orders = getUserOrders(req.user!.uid);
      res.json({ success: true, orders });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 3.1. TO'LOV TIZIMLARI (Click, Payme, Manual) — M3
  // ===================================================

  // To'lov konfiguratsiyasi (ochiq)
  app.get('/api/payments/config', (req, res) => {
    const providers = listConfiguredProviders();
    const ids = providers.map((p) => p.id);
    res.json({
      success: true,
      providers,
      click: ids.includes('click'),
      payme: ids.includes('payme'),
      telegram: ids.includes('telegram'),
      stars: starsPrices(),
      manual: ids.includes('manual'),
      demoEnabled: isDev && env.ENABLE_DEMO_AUTH,
      manualConfig: ids.includes('manual')
        ? { cardNumber: MANUAL_PAYMENT_CONFIG.cardNumber, cardHolder: MANUAL_PAYMENT_CONFIG.cardHolder, bankName: MANUAL_PAYMENT_CONFIG.bankName }
        : null
    });
  });

  // Checkout: provayder reyestri orqali (click | payme | manual | telegram). Buyurtmani "paid" qilmaydi — faqat to'lov ma'lumotini beradi.
  app.post('/api/payments/checkout/:provider', requireAuth, validateBody(z.object({ orderId: z.string().min(1).max(100) })), async (req, res) => {
    try {
      const provider = getProvider(req.params.provider);
      if (!provider) return res.status(404).json({ error: "To'lov usuli topilmadi." });
      if (!provider.isConfigured()) return res.status(503).json({ error: "Bu to'lov usuli hozircha sozlanmagan.", code: 'PROVIDER_NOT_CONFIGURED' });
      const order = getOrder(req.body.orderId);
      if (!order) return res.status(404).json({ error: "Buyurtma topilmadi." });
      if (order.user_id !== req.user!.uid) return res.status(403).json({ error: "Ruxsat yo'q." });
      if (order.status === 'completed') return res.status(400).json({ error: "Buyurtma allaqachon to'langan." });
      if (order.status === 'cancelled' || order.status === 'refunded') return res.status(400).json({ error: "Buyurtma bekor qilingan." });
      const promo = promoProblem(order);
      if (promo) return res.status(409).json({ error: promo });

      const co = await provider.createCheckout(order, `${APP_URL}/pricing?paid=1&order=${order.id}`);
      res.json({ success: true, ...co, redirectUrl: co.url });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Click Webhook (Prepare & Complete)
  const clickWebhookHandler = (req: any, res: any) => {
    const secretKey = env.CLICK_SECRET_KEY;
    if (!secretKey) return res.status(503).json({ error: -9, error_note: "Click sozlanmagan" });
    const action = Number(req.body?.action);

    if (action === 0) {
      const result = handleClickPrepare(req.body, secretKey, env.CLICK_SERVICE_ID);
      return res.json(result);
    } else if (action === 1) {
      const result = handleClickComplete(req.body, secretKey, env.CLICK_SERVICE_ID);
      return res.json(result);
    } else {
      return res.json({
        click_trans_id: req.body?.click_trans_id,
        merchant_trans_id: req.body?.merchant_trans_id,
        error: -3,
        error_note: "Noma'lum amal (action)"
      });
    }
  };

  app.post('/api/payments/click', express.urlencoded({ extended: true }), express.json(), clickWebhookHandler);
  app.post('/api/payments/click/prepare', express.urlencoded({ extended: true }), express.json(), (req, res) => {
    const secretKey = env.CLICK_SECRET_KEY;
    if (!secretKey) return res.status(503).json({ error: -9, error_note: "Click sozlanmagan" });
    res.json(handleClickPrepare(req.body, secretKey, env.CLICK_SERVICE_ID));
  });
  app.post('/api/payments/click/complete', express.urlencoded({ extended: true }), express.json(), (req, res) => {
    const secretKey = env.CLICK_SECRET_KEY;
    if (!secretKey) return res.status(503).json({ error: -9, error_note: "Click sozlanmagan" });
    res.json(handleClickComplete(req.body, secretKey, env.CLICK_SERVICE_ID));
  });

  // Payme Webhook (JSON-RPC 2.0)
  app.post('/api/payments/payme', async (req, res) => {
    const paymeKey = env.PAYME_KEY;
    if (!paymeKey) return res.status(503).json({ jsonrpc: '2.0', id: req.body?.id || null, error: { code: -32504, message: "Payme sozlanmagan" } });
    const authHeader = req.headers.authorization;

    if (!verifyPaymeAuth(authHeader, paymeKey)) {
      return res.json({
        jsonrpc: '2.0',
        id: req.body?.id || null,
        error: { code: -32504, message: "Kirish huquqi yo'q (Avtorizatsiya xatosi)" }
      });
    }

    const response = await handlePaymeRpc(req.body);
    res.json(response);
  });

  // Qo'lda to'lov chekini yuklash (Proof image upload)
  app.post('/api/orders/:id/proof', requireAuth, upload.single('proof'), async (req, res) => {
    try {
      const orderId = req.params.id;
      const order = getOrder(orderId);
      if (!order) return res.status(404).json({ error: "Buyurtma topilmadi." });
      if (order.user_id !== req.user!.uid) return res.status(403).json({ error: "Bu buyurtma sizniki emas." });
      if (order.status === 'completed') return res.status(400).json({ error: "Buyurtma allaqachon to'langan." });
      if (order.status === 'pending_review') return res.status(409).json({ error: "Chek allaqachon yuborilgan. Administrator uni ko'rib chiqmoqda.", code: 'PROOF_ALREADY_SENT' });
      if (order.status !== 'pending') return res.status(400).json({ error: "Buyurtma bekor qilingan. Tarifni qaytadan tanlang." });
      if (!getProvider('manual')?.isConfigured()) return res.status(503).json({ error: "Karta orqali to'lov hozircha sozlanmagan.", code: 'PROVIDER_NOT_CONFIGURED' });

      const file = req.file;
      if (!file) return res.status(400).json({ error: "Chek rasmi yuklanmadi." });
      const r = receiveProof(order, file.buffer, file.originalname.split('.').pop() || 'jpg', { botToken: telegramBotToken, appUrl: APP_URL });
      if (r.ok === false) return res.status(r.status).json({ error: r.message });

      res.json({ success: true, message: "Chek qabul qilindi. Tez orada administrator tomonidan tasdiqlanadi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Chek rasmi: faqat buyurtma egasi va admin (begonaga chek borligi ham aytilmaydi)
  app.get('/api/proofs/:filename', requireAuth, (req, res) => {
    const url = proofUrl(req.params.filename);
    const order = getOrderByProofUrl(url);
    const allowed = order && (order.user_id === req.user!.uid || isAdminActor(req.user));
    const file = allowed ? proofFilePath(url) : null;
    if (!file) return res.status(404).json({ error: "Rasm topilmadi." });
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });

  // Admin chekni tasdiqlashi (Approve)
  app.post('/api/admin/orders/:id/approve', requireAuth, requireAdmin, async (req, res) => {
    try {
      const { note } = req.body;
      const result = await handleApproveManualPayment(req.params.id, req.user!.uid, note, telegramBotToken);
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }
      res.json({ success: true, message: "To'lov tasdiqlandi va obuna faollashtirildi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Admin chekni rad etishi (Reject)
  app.post('/api/admin/orders/:id/reject', requireAuth, requireAdmin, async (req, res) => {
    try {
      const { reason } = req.body;
      const result = await handleRejectManualPayment(req.params.id, req.user!.uid, reason, telegramBotToken);
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }
      res.json({ success: true, message: "Buyurtma rad etildi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 4. TEST GENERATSIYA (AI + HEMIS)
  // ===================================================
  const AI_FILE_STATUS = { AI_DISABLED: 503, AI_BUDGET: 503, AI_NO_KEY: 400, QUOTA_EXCEEDED: 402, AI_FAILED: 500 } as const;
  // "A'zo bo'ldim": faqat tekshiradi, to'xtagan ishni sahifaning o'zi davom ettiradi
  app.post('/api/gate/check', requireAuth, gateLimiter, validateBody(z.object({ action: z.enum(['file', 'create']) }).strict()), async (req, res) => {
    const channels = await gateFor(req.user!.uid, req.body.action, { pressed: true });
    res.json(channels ? { joined: false, channels, message: gateLeft(channels.map((c) => c.title)) } : { joined: true });
  });
  app.post('/api/generate-quiz', optionalAuth, aiLimiter, upload.single('file'), gate('file'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Hech qanday fayl yuklanmadi." });
      }
      const title = sanitizeString(req.file.originalname.replace(/\.[^/.]+$/, ""), 200);

      // 1-QADAM: HEMIS formati (bepul, kirish talab qilmaydi). Mehmonning fayli keshga yozilmaydi.
      const draft = await QuizCreationService.draftFromFile(req.file.buffer, req.file.originalname, req.file.mimetype, { store: Boolean(req.user), forAi: true, userId: req.user?.uid });
      if (draft.success) {
        track('file_upload', req.user?.uid ?? null, { from: 'web', questions: draft.questions.length, unclear: draft.review.length });
        const unclear = countReasons(draft.review).answer;
        // S10: HEMIS da to'g'ri javoblar ichki indeks sifatida qaytariladi (ular zararli emas chunki HEMIS format ochiq)
        return res.json({
          questions: draft.questions,
          review: draft.review, // javobi noaniq savollar: egasi belgilaydi
          source: 'hemis',
          formatType: draft.report.formatType,
          total: draft.questions.length,
          title,
          message: `${draft.questions.length} ta savol o'qildi.` + (unclear ? ` ${unclear} ta savolda javob aniqlanmadi.` : ''),
          notice: draft.notice
        });
      }
      if (!draft.text && !draft.aiCached) return res.status(400).json({ error: draft.message });

      // 2-QADAM: AI — foydalanuvchi kirgan bo'lishi shart
      if (!req.user) {
        return res.status(401).json({
          error: "Bu faylda HEMIS test shabloni topilmadi. AI bilan test tuzish uchun Telegram orqali kiring.",
          code: 'UNAUTHORIZED'
        });
      }
      const ai = await QuizCreationService.draftFromFileWithAi({ userId: req.user.uid, hash: draft.hash, text: draft.text, cached: draft.aiCached });
      if (ai.success === false) {
        const limit = ai.code === 'QUOTA_EXCEEDED';
        return res.status(AI_FILE_STATUS[ai.code]).json({ error: ai.message, code: ai.code, ...(limit && { isLimitReached: true, paywall: true }) });
      }
      track('file_upload', req.user.uid, { from: 'web', questions: ai.questions.length, ai: true });
      return res.json({ questions: ai.questions, source: 'gemini', total: ai.questions.length, title, notice: ai.notice });
    } catch (err: any) {
      sendFileError(res, err, 500);
    }
  });

  // 4.1. Fayldan test yaratish (HEMIS & Docx parser) — M4
  app.post('/api/quizzes/from-file', requireAuth, upload.single('file'), gate('file'), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fayl yuklanmadi." });
      const result = await QuizCreationService.createFromFile({
        buffer: req.file.buffer,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        userId: req.user!.uid,
        title: req.body?.title,
        timeLimitMinutes: req.body?.timeLimitMinutes ? parseInt(req.body.timeLimitMinutes) : undefined,
        visibility: visibilitySchema.safeParse(req.body?.visibility).data,
        category: typeof req.body?.category === 'string' ? req.body.category.slice(0, 60) : undefined
      });
      if (!result.success) {
        return res.status(400).json({ error: result.message, report: result.report });
      }
      track('file_upload', req.user!.uid, { from: 'web', questions: result.quiz?.total_questions, unclear: result.quiz?.review_count });
      res.json({ success: true, quiz: result.quiz, report: result.report });
    } catch (err: any) {
      sendFileError(res, err, 500);
    }
  });

  // 4.2. Matndan test yaratish
  // Umumiy sxemalar: barcha yaratish yo'llari (web, bot) bir xil qoidalar bilan QuizCreationService.publish dan o'tadi
  const visibilitySchema = z.enum(['private', 'unlisted', 'public']);
  // Rasm avval alohida yuklanadi (fayldan o'qiladi yoki /api/media), savolda faqat nomi keladi. O'lchamini server o'zi biladi
  const imageList = z.array(z.object({ file: z.string().max(60), w: z.number(), h: z.number() })).max(MAX_IMAGES_PER_PLACE);
  const imageFields = { images: imageList.optional(), optionImages: z.array(imageList).max(6).optional() };
  const draftQuestionSchema = z.object({
    ...imageFields,
    question: z.string().trim().min(1).max(2000),
    options: z.array(z.string().trim().min(1).max(1000)).min(2).max(6),
    correctAnswer: z.number().int().min(-1).max(5),
    explanation: z.string().max(2000).optional().nullable(),
    // To'liq o'qilmagan savol (javobi noaniq, rasmi yoki formulasi bor): saqlanadi, lekin egasi tekshirguncha urinishga kirmaydi
    needsReview: z.boolean().optional(),
    reviewReason: z.enum(['none', 'multiple', 'image', 'formula']).optional(),
    sourceText: z.string().max(4000).optional(),
  }).refine((q) => q.needsReview || (q.correctAnswer >= 0 && q.correctAnswer < q.options.length), { message: "correctAnswer variantlar ichida bo'lishi kerak", path: ['correctAnswer'] });
  const publishMeta = {
    title: z.string().trim().min(1).max(200).optional(),
    category: z.string().trim().min(1).max(60).optional(),
    timeLimitMinutes: z.coerce.number().int().min(0).max(600).optional(),
    visibility: visibilitySchema.optional(),
    // v6/F6: qaysi OTM (ro'yxatdagi nomi) va qaysi fan. Bo'sh yoki null: belgilanmagan
    otm: z.string().trim().max(80).nullish().refine((v) => !v || universityExists(v), { message: "Bu OTM ro'yxatda yo'q." }),
    fan: z.string().trim().max(FAN_MAX).nullish().refine((v) => !v || slugOf(v), { message: 'Fan nomini harflar bilan yozing.' }),
  };
  const textQuizSchema = z.object({ text: z.string().trim().min(10).max(2_000_000), ...publishMeta });
  const quizCreateSchema = z.object({
    ...publishMeta,
    subject: z.string().trim().max(100).optional(),
    sourceType: z.enum(['hemis', 'gemini', 'manual']).optional(),
    // Son chegarasi yo'q: ortig'ini publish() tarifga qarab kesadi va buni javobda aytadi. So'rov hajmini express.json cheklaydi.
    questions: z.array(draftQuestionSchema).min(1),
    /** Testlar limiti to'lgan bo'lsa, 402 o'rniga vaqtincha saqlansin (quiz.expires_at gacha) */
    temporary: z.boolean().optional(),
  });
  const quizLimitResponse = (res: express.Response, message?: string) =>
    res.status(402).json({ error: message || "Testlar limiti to'lgan.", code: 'QUIZ_LIMIT_EXCEEDED', paywall: true });

  app.post('/api/quizzes/from-text', requireAuth, validateBody(textQuizSchema), gate('create'), (req, res) => {
    try {
      const { text, title, timeLimitMinutes, visibility, category, otm, fan } = req.body as z.infer<typeof textQuizSchema>;
      const result = QuizCreationService.createFromText({
        text,
        userId: req.user!.uid,
        title,
        category,
        timeLimitMinutes,
        visibility,
        otm,
        fan
      });
      if (!result.success) {
        if (/limit/i.test(result.message || '')) return quizLimitResponse(res, result.message);
        return res.status(400).json({ error: result.message, report: result.report });
      }
      res.json({ success: true, quiz: result.quiz, report: result.report });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Veb ustasi uchun QORALAMA: tahlil qiladi va hisobot beradi, test YARATMAYDI (nashr — POST /api/quizzes)
  app.post('/api/drafts/text', requireAuth, validateBody(z.object({ text: z.string().trim().min(10).max(2_000_000) })), gate('create'), (req, res) => {
    const d = QuizCreationService.draftFromText(req.body.text);
    if (!d.success) return res.status(400).json({ error: d.message, report: { ...d.report, questions: undefined } });
    res.json({ success: true, questions: d.questions, review: d.review, report: { ...d.report, questions: undefined } });
  });
  app.post('/api/drafts/file', requireAuth, upload.single('file'), gate('file'), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Fayl yuklanmadi.' });
      const d = await QuizCreationService.draftFromFile(req.file.buffer, req.file.originalname, req.file.mimetype, { userId: req.user!.uid });
      if (!d.success) return res.status(400).json({ error: d.message, report: { ...d.report, questions: undefined } });
      track('file_upload', req.user!.uid, { from: 'web', questions: d.questions.length, unclear: d.review.length });
      res.json({
        success: true,
        questions: d.questions,
        review: d.review,
        notice: d.notice,
        suggestedTitle: sanitizeString(req.file.originalname.replace(/\.[^/.]+$/, ''), 200),
        report: { ...d.report, questions: undefined }
      });
    } catch (err: any) {
      sendFileError(res, err, 400);
    }
  });

  // 4.3. AI orqali test yaratish
  app.post('/api/quizzes/from-ai', requireAuth, aiLimiter, gate('create'), async (req, res) => {
    try {
      const { prompt, count, difficulty, subject } = req.body;
      if (!prompt || !prompt.trim()) return res.status(400).json({ error: "Mavzu yoki matn kiritilmadi." });
      const result = await QuizCreationService.createFromAi({
        prompt,
        userId: req.user!.uid,
        count: count ? parseInt(count) : 10,
        difficulty,
        subject
      });
      if (!result.success) {
        const r: any = result;
        if (r.quotaExceeded) return res.status(402).json({ error: result.message, code: 'QUOTA_EXCEEDED', paywall: true });
        if (r.aiDisabled) return res.status(503).json({ error: result.message, code: 'AI_DISABLED' });
        if (r.budgetExhausted) return res.status(503).json({ error: result.message, code: 'AI_BUDGET' });
        return res.status(400).json({ error: result.message });
      }
      res.json({ success: true, quiz: result.quiz, remainingQuota: result.remainingQuota });
    } catch (err: any) {
      if (err instanceof AiBudgetError) return res.status(503).json({ error: err.message, code: 'AI_BUDGET' });
      console.error('[AI]', err?.stack || err);
      res.status(500).json({ error: AI_FAILED_MESSAGE });
    }
  });

  // 4.3b. AI fon vazifalari: darhol job id qaytadi, natija GET orqali olinadi (kvota navbatga qo'yilganda sarflanadi, xatoda qaytariladi)
  const aiJobSchema = z.object({
    prompt: z.string().trim().min(3).max(120_000),
    count: z.coerce.number().int().min(5).max(50).optional(),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  });
  app.post('/api/ai/jobs', requireAuth, aiLimiter, validateBody(aiJobSchema), gate('create'), (req, res) => {
    const r = enqueueAiJob({ userId: req.user!.uid, ...req.body, source: 'web' });
    if (r.ok === false) {
      const status = r.code === 'QUOTA_EXCEEDED' ? 402 : r.code === 'AI_DISABLED' || r.code === 'AI_BUDGET' ? 503 : r.code === 'TOO_MANY_JOBS' ? 429 : 400;
      return res.status(status).json({ error: r.message, code: r.code, paywall: r.code === 'QUOTA_EXCEEDED' });
    }
    res.status(202).json({ success: true, job: { id: r.job.id, status: r.job.status } });
  });
  app.get('/api/ai/jobs/:id', requireAuth, (req, res) => {
    const job = getAiJob(req.params.id, req.user!.uid);
    if (!job) return res.status(404).json({ error: 'Vazifa topilmadi.' });
    res.json({ success: true, job: { id: job.id, status: job.status, questions: job.questions, dropped: job.dropped, notice: job.notice, error: publicJobError(job) } });
  });

  // 4.4. Qo'lda savolma-savol test yaratish
  // 4.4. Qo'lda / nashr (qoralamadan): POST /api/quizzes/manual va POST /api/quizzes bir xil
  // v6/F2 — muharrirdagi savolga rasm qo'shish. Rasm savol saqlanganda testga bog'lanadi, saqlanmasa bir kundan keyin o'chadi
  const imageLimiter = rateLimit({ ...limiterBase, windowMs: 15 * 60 * 1000, max: limit(200), keyGenerator: (req) => `u:${req.user!.uid}` });
  app.post('/api/media', requireAuth, imageLimiter, (req, res, next) => imageUpload.single('file')(req, res, (err: any) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Rasm ${MAX_IMAGE_BYTES / 1024 / 1024} MB dan katta. Kichikroq rasm tanlang.`, code: 'FILE_TOO_LARGE' });
    next(err);
  }), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Rasm yuklanmadi.' });
    const saved = saveImage(req.file.buffer, req.user!.uid);
    if ('image' in saved) return res.json({ success: true, image: saved.image });
    if (saved.error === 'full') return res.status(507).json({ error: "Hozir rasm saqlashga joy yo'q. Savolni rasmsiz saqlang va keyinroq qayta urinib ko'ring.", code: 'MEDIA_FULL' });
    res.status(400).json({ error: 'Faqat PNG, JPEG, GIF yoki WebP rasm qo\'shiladi.', code: 'BAD_FILE' });
  });

  const publishHandler = (req: express.Request, res: express.Response) => {
    try {
      const b = req.body as z.infer<typeof quizCreateSchema>;
      const pub = QuizCreationService.publish({
        userId: req.user!.uid,
        title: b.title,
        category: b.category || b.subject,
        timeLimitMinutes: b.timeLimitMinutes,
        visibility: b.visibility,
        questions: b.questions as any,
        sourceType: b.sourceType || 'manual',
        temporary: b.temporary,
        otm: b.otm,
        fan: b.fan
      });
      if (!pub.success) {
        if (pub.quizLimit) return quizLimitResponse(res, pub.message);
        return res.status(400).json({ error: pub.message });
      }
      // Bitta testga sig'magan savollar bir nechta testga bo'lingan: qismlari alohida ro'yxatda
      const parts = pub.parts!.length > 1 ? pub.parts!.map((p) => ({ id: p.id, label: p.label, review_count: p.review_count || 0 })) : undefined;
      res.json({ success: true, quiz: pub.quiz, parts, notice: pub.notice, truncated: Boolean(pub.truncated), maxQuestions: pub.max });
    } catch (err: any) {
      serverError(res, err, err.message || 'Testni saqlashda xatolik');
    }
  };
  app.post('/api/quizzes/manual', requireAuth, validateBody(quizCreateSchema), gate('create'), publishHandler);

  // ===================================================
  // 5. TESTLAR BOSHQARUVI (CRUD)
  // ===================================================

  // Test yaratish — foydalanuvchi kirgan bo'lishi shart
  app.post('/api/quizzes', requireAuth, validateBody(quizCreateSchema), gate('create'), publishHandler);

  // Test sozlamalari (nom, kategoriya, vaqt, KO'RINISH) — faqat egasi; Editor (Pro) talab qilinmaydi: ulashish bepul
  const settingsSchema = z.object({ ...publishMeta }).strict();
  app.patch('/api/quizzes/:id/settings', requireAuth, validateBody(settingsSchema), (req, res) => {
    const quiz = getQuiz(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Test topilmadi.' });
    if (!canEditQuiz(quiz, req.user)) return res.status(403).json({ error: "Siz bu testni o'zgartira olmaysiz." });
    const b = req.body as z.infer<typeof settingsSchema>;
    const db = getDatabase();
    if (b.title !== undefined) db.prepare('UPDATE quizzes SET title = ? WHERE id = ?').run(b.title, quiz.id);
    if (b.category !== undefined) db.prepare('UPDATE quizzes SET category = ?, subject = ? WHERE id = ?').run(b.category, b.category, quiz.id);
    if (b.timeLimitMinutes !== undefined) db.prepare('UPDATE quizzes SET time_limit_minutes = ? WHERE id = ?').run(b.timeLimitMinutes, quiz.id);
    if (b.otm !== undefined) db.prepare('UPDATE quizzes SET university = ? WHERE id = ?').run(b.otm || null, quiz.id);
    if (b.fan !== undefined) db.prepare('UPDATE quizzes SET subject_slug = ? WHERE id = ?').run(b.fan ? subjectSlug(b.fan) : null, quiz.id);
    if (b.visibility !== undefined) setQuizVisibility(quiz.id, b.visibility);
    addAuditLog(req.user!.uid, 'quiz_settings', 'quiz', quiz.id, b);
    const saved = getQuiz(quiz.id)!;
    const place = placeOf(saved);
    res.json({ success: true, quiz: saved, ...(place && { place }) });
  });

  // Javobi noaniq savollar: faqat test egasi ko'radi va belgilaydi. Muharrir (Pro) huquqi talab qilinmaydi.
  const loadOwnQuiz = (req: express.Request, res: express.Response) => {
    const quiz = getQuiz(req.params.id);
    if (!quiz) { res.status(404).json({ error: 'Test topilmadi.' }); return null; }
    if (!canEditQuiz(quiz, req.user)) { res.status(403).json({ error: "Bu test sizga tegishli emas.", code: 'FORBIDDEN' }); return null; }
    return quiz;
  };
  app.get('/api/quizzes/:id/review', requireAuth, (req, res) => {
    const quiz = loadOwnQuiz(req, res);
    if (!quiz) return;
    const read = getReviewQuestions(quiz.id);
    const place = placeOf(quiz);
    const card = (q: (typeof read)[number]) => ({
      id: q.id, question: q.question, options: q.options, reviewReason: q.reviewReason, sourceText: q.sourceText, position: q.position, ...shownImages(q),
      // Belgilangan javob, yoki rasm va formula sabab to'xtagan savolda fayldagi javob
      ...(q.correctAnswer >= 0 && { correctAnswer: q.correctAnswer }),
    });
    res.json({
      success: true,
      quiz: { id: quiz.id, title: quiz.title, slug: quiz.slug, visibility: quiz.visibility, total_questions: quiz.total_questions, ...(quiz.expires_at && { expires_at: quiz.expires_at }), ...(place && { place }) },
      totalInFile: read[0]?.total ?? quiz.total_questions ?? 0,
      questions: read.filter((q) => q.needsReview).map(card),
      // Egasi belgilab bo'lganlari: sahifa qayta ochilganda ham ko'rinadi va o'zgartirsa bo'ladi
      answered: read.filter((q) => !q.needsReview && !q.removed).map(card),
      removed: read.filter((q) => q.removed).map(card),
      // Yechganlar "Javob xato" degan savollar (v6/F3.1)
      reported: getReportedQuestions(quiz.id).map((q) => ({
        id: q.id, question: q.question, options: q.options, correctAnswer: q.correctAnswer, position: q.position, suggested: q.suggested, none: q.none, people: q.people, ...shownImages(q),
      })),
    });
  });
  const reviewDone = (req: express.Request, res: express.Response, before: { id: string; review_count?: number }, extra: object) => {
    const updated = getQuiz(before.id)!;
    if (!updated.review_count && before.review_count) track('review_done', req.user!.uid, { quiz: before.id });
    res.json({ success: true, questionId: req.params.questionId, ...extra, remaining: updated.review_count || 0, total_questions: updated.total_questions });
  };
  const reviewAnswerSchema = z.object({ correctAnswer: z.number().int().min(0).max(5) });
  app.patch('/api/quizzes/:id/questions/:questionId/answer', requireAuth, validateBody(reviewAnswerSchema), (req, res) => {
    const quiz = loadOwnQuiz(req, res);
    if (!quiz) return;
    const result = setReviewAnswer(quiz.id, req.params.questionId, req.body.correctAnswer);
    if (result === 'not_found') return res.status(404).json({ error: 'Savol topilmadi.' });
    if (result === 'bad_option') return res.status(400).json({ error: "Bunday variant yo'q." });
    reviewDone(req, res, quiz, { correctAnswer: req.body.correctAnswer });
  });
  // Rasmi yoki formulasi o'tmagan savolni testdan olib tashlash va qaytarish
  app.patch('/api/quizzes/:id/questions/:questionId/removed', requireAuth, validateBody(z.object({ removed: z.boolean() })), (req, res) => {
    const quiz = loadOwnQuiz(req, res);
    if (!quiz) return;
    const result = setReviewRemoved(quiz.id, req.params.questionId, req.body.removed);
    if (result === 'not_found') return res.status(404).json({ error: 'Savol topilmadi.' });
    if (result === 'in_use') return res.status(409).json({ error: "Bu testni yechishgan, savol natijalarda turibdi. Uni testdan olib bo'lmaydi.", code: 'IN_USE' });
    reviewDone(req, res, quiz, { removed: req.body.removed });
  });

  // Testni olish — S10: Imtihon rejimida correctAnswer yashiriladi
  // S11: Yopiq testlar faqat egasiga ko'rinadi
  app.get('/api/quizzes/:id', optionalAuth, (req, res) => {
    try {
      const quiz = getQuiz(req.params.id);
      if (!quiz || !canViewQuiz(quiz, req.user)) {
        // Yopiq testning mavjudligini oshkor qilmaymiz
        return res.status(quiz ? 403 : 404).json({ error: quiz ? "Bu testga kirish huquqingiz yo'q." : "Test topilmadi." });
      }
      // S10 — to'g'ri javoblar faqat egasiga; yechuvchiga hech qachon (?mode=study ham ochmaydi)
      res.json({ success: true, quiz: sanitizeQuizForClient(quiz, canSeeAnswers(quiz, req.user)) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Foydalanuvchining testlari ro'yxati (S2: query userId emas, sessiyadan)
  app.get('/api/quizzes', optionalAuth, (req, res) => {
    try {
      if (req.user) {
        const quizzes = getUserQuizzes(req.user.uid);
        return res.json({ success: true, quizzes });
      }
      res.json({ success: true, quizzes: getPublicQuizzes().map((quiz) => libraryCard(quiz)) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Testni yangilash / Tahrirlash (S11: faqat egasi, M1: Pro+ Editor huquqi talab qilinadi)
  const quizUpdateSchema = z.object({
    title: z.string().trim().min(1).max(300).optional(),
    subject: z.string().trim().max(100).optional(),
    timeLimitMinutes: z.number().int().min(0).max(600).optional(),
    isPublic: z.union([z.literal(0), z.literal(1)]).optional(),
    questions: z.array(z.object({
      ...imageFields,
      id: z.string().max(100).optional(),
      question: z.string().trim().min(1).max(2000),
      options: z.array(z.string().max(1000)).min(2).max(6),
      correctAnswer: z.number().int().min(0).max(5),
      explanation: z.string().max(2000).optional().nullable(),
    }).refine(q => q.correctAnswer < q.options.length, { message: "correctAnswer variantlar ichida bo'lishi kerak" })).max(MAX_QUESTIONS_CEILING).optional(),
  });
  app.put('/api/quizzes/:id', requireAuth, requireFeature('editor'), validateBody(quizUpdateSchema), (req, res) => {
    try {
      const quiz = getQuiz(req.params.id);
      if (!quiz) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      if (!canEditQuiz(quiz, req.user)) {
        return res.status(403).json({ error: "Siz bu testni tahrirlash huquqiga ega emassiz." });
      }

      const { title, subject, timeLimitMinutes, isPublic, questions } = req.body as z.infer<typeof quizUpdateSchema>;
      const updated = updateQuiz(req.params.id, {
        title,
        subject,
        time_limit_minutes: timeLimitMinutes,
        is_public: isPublic
      }, questions as any);

      if (!updated) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      res.json({ success: true, quiz: updated });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // M1: 3D Flashcards ma'lumotlari (Faqat Pro+ obunachilar uchun)
  app.get('/api/quizzes/:id/flashcards', requireAuth, requireFeature('flashcards'), (req, res) => {
    try {
      const quiz = getQuiz(req.params.id);
      if (!quiz) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      if (!canViewQuiz(quiz, req.user)) {
        return res.status(403).json({ error: "Bu testga kirish huquqingiz yo'q." });
      }
      // Flashcards — o'rganish rejimi (yechish emas): javoblar Pro+ foydalanuvchiga ruxsat etiladi
      res.json({ success: true, quiz: sanitizeQuizForClient(quiz, true) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // M7: Flashcards — oraliq takrorlash sessiyasi va baholash (Pro+; ko'rish huquqi shart)
  app.get('/api/quizzes/:id/flashcards/session', requireAuth, requireFeature('flashcards'), (req, res) => {
    const quiz = getQuiz(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Test topilmadi.' });
    if (!canViewQuiz(quiz, req.user)) return res.status(403).json({ error: "Bu testga kirish huquqingiz yo'q." });
    const limit = Number(req.query.limit) || 20;
    const session = buildFlashSession(req.user!.uid, quiz.id, quiz.questions || [], { limit });
    res.json({ success: true, title: quiz.title, ...session });
  });
  const reviewSchema = z.object({ questionId: z.string().min(1).max(200), grade: z.enum(['again', 'hard', 'good', 'easy']) });
  app.post('/api/quizzes/:id/flashcards/review', requireAuth, requireFeature('flashcards'), validateBody(reviewSchema), (req, res) => {
    const quiz = getQuiz(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Test topilmadi.' });
    if (!canViewQuiz(quiz, req.user)) return res.status(403).json({ error: "Bu testga kirish huquqingiz yo'q." });
    if (!quiz.questions?.some((q) => q.id === req.body.questionId)) return res.status(404).json({ error: 'Savol topilmadi.' });
    const next = reviewFlashcard(req.user!.uid, quiz.id, req.body.questionId, req.body.grade);
    res.json({ success: true, box: next.box, dueAt: next.dueAt });
  });

  // M7: Eksport (txt / docx / xlsx / json). Format tarif bo'yicha serverda tekshiriladi (402), faqat test egasi.
  const exportFormatOf = (req: express.Request) => String(req.query.format || 'txt').toLowerCase();
  app.get('/api/quizzes/:id/export', requireAuth, requireExportFormat(exportFormatOf), async (req, res) => {
    try {
      const format = exportFormatOf(req) as ExportFormat;
      if (!EXPORT_FORMATS.includes(format)) return res.status(400).json({ error: "Format noto'g'ri (txt, docx, xlsx, json)." });
      const quiz = getQuiz(req.params.id);
      if (!quiz) return res.status(404).json({ error: 'Test topilmadi.' });
      if (!canEditQuiz(quiz, req.user)) return res.status(403).json({ error: 'Faqat test egasi eksport qila oladi.' });
      const out = await exportQuiz(format, quiz.title, (quiz.questions || []) as any);
      res.setHeader('Content-Type', out.contentType);
      res.setHeader('Content-Disposition', contentDisposition(quiz.title, out.ext));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (!(out.body instanceof Readable)) return res.send(out.body);
      // Yarmida xato chiqsa ulanish uziladi: brauzer chala faylni butun deb saqlamaydi
      await pipeline(out.body, res).catch((e) => console.warn('[Eksport]', e?.message || e));
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Testni o'chirish (S11: faqat egasi)
  // ?file=1: shu test bilan bitta fayldan chiqqan hamma qismlar birga o'chadi
  app.delete('/api/quizzes/:id', requireAuth, (req, res) => {
    try {
      const quiz = getQuiz(req.params.id);
      if (!quiz) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      if (!canEditQuiz(quiz, req.user)) {
        return res.status(403).json({ error: "Siz bu testni o'chirish huquqiga ega emassiz." });
      }
      const uid = req.user!.uid;
      const removed = req.query.file ? deleteQuizFile(quiz, uid) : deleteQuiz(req.params.id, uid) ? [quiz.id] : [];
      if (!removed.length) {
        return res.status(400).json({ error: "Test o'chirilmadi." });
      }
      sweepMedia(); // shu testdan boshqa joyda turmagan rasmlar
      // Joy bo'shadi: vaqtincha turgan test saqlanib qoladi
      const kept = keepTemporary(uid);
      res.json({ success: true, message: "Test muvaffaqiyatli o'chirildi.", removed, ...(kept.length && { kept }) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 5.1. KUTUBXONA ENDPOINTLARI (M6 — Library Moduli)
  // ===================================================

  /** Ro'yxatdagi begona test. Muallifning ID si (Telegram ID) va ichki ustunlar chiqarilmaydi. */
  const libraryCard = (quiz: any, uid?: string, saved?: Set<string>) => {
    const { user_id, ticket_no: _t, forked_from: _f, is_public: _p, author_username: _u, bundle_id: _b, expires_at: _e, university: _o, subject_slug: _s, file_mark: _m, ...rest } = quiz;
    return { ...rest, isOwn: Boolean(uid) && user_id === uid, isSaved: saved?.has(quiz.id) || false };
  };

  // 1. Mening testlarim
  app.get('/api/library/mine', requireAuth, (req, res) => {
    try {
      const quizzes = getUserQuizzes(req.user!.uid);
      res.json({ success: true, quizzes });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 2. Saqlangan testlar
  app.get('/api/library/saved', requireAuth, (req, res) => {
    try {
      const folderId = typeof req.query.folder_id === 'string' && req.query.folder_id ? req.query.folder_id : undefined;
      const saved = getUserSavedQuizzes(req.user!.uid, folderId);
      const folders = getUserLibraryFolders(req.user!.uid);
      res.json({ success: true, saved, folders });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 3. Ommaviy kutubxona (Qidiruv, saralash, kategoriyalar)
  app.get('/api/library/public', optionalAuth, (req, res) => {
    try {
      const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
      const int = (v: unknown, min: number, max: number, fallback: number) => {
        const n = parseInt(String(v), 10);
        return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
      };
      const q = text(req.query.q);
      const category = text(req.query.category);
      const limit = int(req.query.limit, 1, 100, 20);
      const page = int(req.query.page, 1, 100_000, 1);
      const offset = req.query.offset === undefined ? (page - 1) * limit : int(req.query.offset, 0, 10_000_000, 0);

      // OTM va fan birga keladi: bo'lim sahifasi. Yetarli test yig'ilmagan bo'lsa, u hali yo'q
      const [otm, fan] = [text(req.query.otm), text(req.query.fan)];
      const section = otm || fan ? getSection(otm, fan) : undefined;
      if (section === null) return res.status(404).json({ error: "Bunday bo'lim hali yo'q.", code: 'SECTION_NOT_FOUND' });
      const only = section && { otm, fan };
      const counts = countPublicQuizzes(q, only);
      const filtered = category && category !== 'all' && category !== 'Barchasi';
      const total = filtered ? counts[category] || 0 : Object.values(counts).reduce((s, n) => s + n, 0);
      const saved = new Set(req.user ? getSavedQuizIds(req.user.uid) : []);
      const quizzes = searchPublicQuizzes({ q, category, section: only, sort: text(req.query.sort), limit, offset })
        .map((quiz) => libraryCard(quiz, req.user?.uid, saved));
      res.json({ success: true, quizzes, counts, total, page, pages: Math.max(1, Math.ceil(total / limit)), ...(section && { section }) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // OTM va fan: test qo'shishda tanlash uchun ro'yxatlar, kutubxonada ochilgan bo'limlar
  app.get('/api/library/places', optionalAuth, (req, res) => { res.json({ success: true, ...listPlaces(req.user?.uid) }); });
  app.get('/api/library/sections', (_req, res) => { res.json({ success: true, sections: listSections() }); });

  // 4. Tanlangan (Featured) testlar
  app.get('/api/library/featured', (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 6, 1), 50);
      res.json({ success: true, featured: getFeaturedQuizzes(limit).map((quiz) => libraryCard(quiz)) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 5. Oxirgi yechilgan / tugallanmagan urinishlar
  app.get('/api/library/recent', requireAuth, (req, res) => {
    try {
      const attempts = getUserAttempts(req.user!.uid).map(publicAttempt);
      const inProgress = attempts.filter(a => a.status === 'in_progress');
      const completed = attempts.filter(a => a.status !== 'in_progress').slice(0, 5);
      res.json({ success: true, inProgress, recentCompleted: completed });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 6. Testni kutubxonaga saqlash
  app.post('/api/library/saved/:quizId', requireAuth, (req, res) => {
    try {
      const target = getQuiz(req.params.quizId);
      if (!target || !canViewQuiz(target, req.user)) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      const folderId = typeof req.body?.folderId === 'string' ? req.body.folderId : undefined;
      const result = saveQuizToLibrary(req.user!.uid, req.params.quizId, folderId);
      if (!result.success) {
        const status = result.code === 'FOLDER_NOT_FOUND' ? 404 : 402;
        return res.status(status).json({ error: result.message, code: result.code, paywall: status === 402 });
      }
      res.json({ success: true, message: result.message });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7. Testni kutubxonadan olib tashlash
  app.delete('/api/library/saved/:quizId', requireAuth, (req, res) => {
    try {
      removeQuizFromLibrary(req.user!.uid, req.params.quizId);
      res.json({ success: true, message: "Kutubxonadan olib tashlandi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 8. Test saqlanganmi tekshirish
  app.get('/api/library/saved/:quizId/status', requireAuth, (req, res) => {
    try {
      const isSaved = isQuizSavedByUser(req.user!.uid, req.params.quizId);
      res.json({ success: true, isSaved });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 9. Papkalar boshqaruvi
  app.get('/api/library/folders', requireAuth, (req, res) => {
    try {
      const folders = getUserLibraryFolders(req.user!.uid);
      res.json({ success: true, folders });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.post('/api/library/folders', requireAuth, (req, res) => {
    try {
      const { name } = req.body;
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ error: "Papka nomi talab qilinadi." });
      }
      const color = /^#[0-9a-f]{6}$/i.test(String(req.body.color)) ? req.body.color : undefined;
      const folder = createLibraryFolder(req.user!.uid, sanitizeString(name, 50), color);
      res.json({ success: true, folder });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.delete('/api/library/folders/:id', requireAuth, (req, res) => {
    try {
      if (!deleteLibraryFolder(req.user!.uid, req.params.id)) return res.status(404).json({ error: 'Papka topilmadi.' });
      res.json({ success: true });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 10. Slug bo'yicha testni olish (/q/:slug sahifasi uchun)
  app.get('/api/quizzes/slug/:slug', optionalAuth, (req, res) => {
    try {
      const quiz = getQuizBySlug(req.params.slug);
      if (!quiz) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      if (!canViewQuiz(quiz, req.user)) {
        return res.status(403).json({ error: "Bu test yopiq." });
      }
      res.json({ success: true, quiz: sanitizeQuizForClient(quiz, canSeeAnswers(quiz, req.user)) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 11. Testdan nusxa olish (Fork)
  app.post('/api/quizzes/:id/fork', requireAuth, (req, res) => {
    try {
      const original = getQuiz(req.params.id);
      if (!original) {
        return res.status(404).json({ error: "Asl test topilmadi." });
      }
      if (!canViewQuiz(original, req.user)) {
        return res.status(403).json({ error: "Yopiq testdan nusxa olib bo'lmaydi." });
      }

      const maxQuizzes = getEffectiveEntitlements(req.user!.uid).entitlements.max_quizzes;
      if (countUserFiles(req.user!.uid) >= maxQuizzes) {
        return res.status(402).json({ error: `Testlar limitingiz (${maxQuizzes} ta) to'lgan.`, code: 'QUIZ_LIMIT_EXCEEDED', paywall: true });
      }
      const forked = forkQuiz(req.user!.uid, original.id);
      if (!forked) {
        return res.status(400).json({ error: "Nusxa yaratib bo'lmadi." });
      }

      res.json({ success: true, quiz: forked, message: "Testdan muvaffaqiyatli nusxa olindi!" });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 12. Shikoyat qilish (Report)
  const reportSchema = z.object({ reason: z.string().trim().min(3).max(500), details: z.string().trim().max(500).optional() });
  app.post('/api/quizzes/:id/report', requireAuth, validateBody(reportSchema), (req, res) => {
    try {
      const reported = getQuiz(req.params.id);
      if (!reported || !canViewQuiz(reported, req.user)) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      const result = reportQuiz(req.user!.uid, req.params.id, req.body.reason, req.body.details);
      if (!result.success) return res.status(400).json({ error: result.message });
      res.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        message: result.duplicate
          ? "Siz bu testga allaqachon shikoyat qilgansiz."
          : result.hidden
            ? "Shikoyatingiz qabul qilindi. Administrator ko'rib chiqquncha test kutubxonada ko'rinmaydi."
            : "Shikoyatingiz qabul qilindi va moderatorlarga yuborildi."
      });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Kategoriyalar (kutubxona filtri va nashr uchun)
  app.get('/api/categories', (_req, res) => {
    const rows = getDatabase().prepare('SELECT name FROM categories WHERE is_active = 1 ORDER BY sort').all() as any[];
    res.json({ success: true, categories: rows.map((r) => r.name) });
  });

  // ===================================================
  // 6. NATIJALAR VA SERVER URINISHLARI (M5 — Attempts & Test Taking)
  // S10: ball serverda hisoblanadi, to'g'ri javoblar tarmoqqa sizmaydi
  // 8.5: server urinishlari (create, active, batch answers, study answer, finish)
  // ===================================================

  // 6.1–6.6. Urinishlar (yaratish, davom ettirish, javoblar, yakunlash, natija) — src/routes/attempts.ts
  app.use('/api/attempts', createAttemptsRouter({ botToken: telegramBotToken }));
  app.use('/api/questions', createNotesRouter({ botToken: telegramBotToken, writeLimiter: noteLimiter, explainLimiter }));
  app.use('/api/share', createShareRouter({ botToken: telegramBotToken, appUrl: APP_URL }));
  // v5/F8: guruh xonasi, sessiya taqvimi, kunlik eslatma
  app.use('/api/rooms', createRoomsRouter({ botToken: telegramBotToken, analysisLimiter: roomAnalysisLimiter }));
  app.use('/api', createPlannerRouter({ botToken: telegramBotToken }));
  app.use('/api', createProgressRouter());
  // v6/F6: do'st taklif qilish
  app.use('/api/me/referral', createReferralRouter());

  // 6.7. Foydalanuvchi barcha urinishlari (Tarix)
  app.get('/api/attempts', requireAuth, (req, res) => {
    try {
      const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 20, 1), 100);
      const offset = Math.max(Math.trunc(Number(req.query.offset)) || 0, 0);
      res.json({ success: true, ...listAttempts(req.user!.uid, limit, offset) });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 6.8. Shaxsiy statistika va gamifikatsiya (GET /api/users/me/stats)
  app.get('/api/users/me/stats', requireAuth, (req, res) => {
    try {
      const stats = getUserStats(req.user!.uid);
      res.json({ success: true, stats });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 6.9. Test bo'yicha reyting (Leaderboard)
  app.get('/api/quizzes/:id/leaderboard', optionalAuth, (req, res) => {
    try {
      const lbQuiz = getQuiz(req.params.id);
      if (!lbQuiz || !canViewQuiz(lbQuiz, req.user)) {
        return res.status(404).json({ error: "Test topilmadi." });
      }
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 10, 1), 100);
      const leaderboard = getQuizLeaderboard(req.params.id, limit).map(({ user_id, ...row }) => ({ ...row, isMe: user_id === req.user?.uid }));
      res.json({ success: true, leaderboard });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 7. ADMIN ENDPOINTLAR (M2: Barchasi requireAdmin va audit bilan)
  // ===================================================

  // Tariflar CRUD, AI limiti va o'chirgichi, promo tahrirlash, ommaviy obuna, foydalanuvchilar, audit; to'lov sozlamalari, buyurtmalar, tushum
  app.use('/api/admin', createAdminRouter({ botToken: telegramBotToken }));

  // 7.1. Dashboard ko'rsatkichlari
  app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
    try {
      const stats = getAdminStats();
      res.json({ success: true, stats });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.4. Foydalanuvchiga obuna berish / uzaytirish (TZ 6.3 oqimi)
  app.post('/api/admin/users/:id/subscription', requireAuth, requireAdmin, (req, res) => {
    try {
      const { plan, durationDays, reason, notifyUser } = req.body;
      if (!plan || !['start', 'pro', 'master'].includes(plan)) {
        return res.status(400).json({ error: "To'g'ri tarif tanlang: start, pro, yoki master." });
      }

      const days = parseInt(durationDays) || PRICING_PLANS[plan as 'start' | 'pro' | 'master'].durationDays;
      const actRes = activateSubscription(req.params.id, plan, {
        source: 'admin_grant',
        grantedBy: req.user!.uid,
        note: reason || "Admin tomonidan taqdim etildi",
        customDays: days
      });

      if (!actRes.success) {
        return res.status(400).json({ error: actRes.message || "Obuna berishda xatolik" });
      }

      // Audit log yozish
      addAuditLog(req.user!.uid, 'grant_subscription', 'user', req.params.id, {
        plan,
        durationDays: days,
        reason: reason || ''
      });

      // Foydalanuvchiga Telegramda bildirishnoma yuborish
      if (notifyUser !== false && telegramBotToken && !req.params.id.startsWith('demo_')) {
        const planName = PRICING_PLANS[plan as 'start' | 'pro' | 'master'].name;
        sendTelegramMessage(telegramBotToken, req.params.id, giftText(planName, days));
      }

      const updatedEnt = getEffectiveEntitlements(req.params.id);
      res.json({ success: true, entitlements: updatedEnt, message: "Obuna muvaffaqiyatli berildi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.5. Foydalanuvchi obunasini bekor qilish
  app.post('/api/admin/users/:id/cancel-subscription', requireAuth, requireAdmin, (req, res) => {
    try {
      const { reason } = req.body;
      cancelUserSubscription(req.params.id, reason || "Admin tomonidan bekor qilindi");
      addAuditLog(req.user!.uid, 'cancel_subscription', 'user', req.params.id, { reason });
      clearEntitlementsCache(req.params.id);

      res.json({ success: true, message: "Obuna bekor qilindi." });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 7.10. ADMIN V2 — Ommaviy obuna (Bulk Grant)
  // ===================================================
  // (Ommaviy obuna — src/routes/admin.ts: /api/admin/subscriptions/bulk)

  // 7.11. Foydalanuvchini bloklash / blokdan chiqarish (Ban / Unban)
  app.post('/api/admin/users/:id/ban', requireAuth, requireAdmin, (req, res) => {
    try {
      const { reason } = req.body;
      if (!banUser(req.params.id, reason || 'Qoidalarni buzganlik uchun', req.user!.uid)) return res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
      res.json({ success: true, message: 'Foydalanuvchi bloklandi.' });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.post('/api/admin/users/:id/unban', requireAuth, requireAdmin, (req, res) => {
    try {
      if (!unbanUser(req.params.id, req.user!.uid)) return res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
      res.json({ success: true, message: 'Foydalanuvchi blokdan chiqarildi.' });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.12. Xabarnoma (Broadcasts)
  app.get('/api/admin/broadcasts', requireAuth, requireAdmin, (req, res) => {
    try {
      const broadcasts = getBroadcasts();
      res.json({ success: true, broadcasts });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  const broadcastSchema = z.object({
    message: z.string().trim().min(1, 'Xabar matni kerak.').max(BROADCAST_MAX_LENGTH),
    segment: z.enum(['all', 'pro', 'free']).optional(),
  });
  // Yuborish fonda ketadi; holati GET /api/admin/broadcasts da yangilanib turadi
  app.post('/api/admin/broadcasts', requireAuth, requireAdmin, validateBody(broadcastSchema), (req, res) => {
    const b = startBroadcast({ adminId: req.user!.uid, message: req.body.message, segment: req.body.segment, botToken: telegramBotToken });
    if (b.ok === false) return res.status(b.code === 'BUSY' ? 409 : b.code === 'NO_BOT' ? 503 : 400).json({ error: b.message, code: b.code });
    res.status(202).json({ success: true, broadcast: b.broadcast });
  });

  // 7.13. Moderatsiya va Shikoyatlar (Reports)
  app.get('/api/admin/reports', requireAuth, requireAdmin, (req, res) => {
    try {
      const reports = getReportedQuizzes();
      res.json({ success: true, reports });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.post('/api/admin/reports/:id/resolve', requireAuth, requireAdmin, (req, res) => {
    try {
      const { action } = req.body; // 'dismiss' | 'hide' | 'delete'
      if (!['dismiss', 'hide', 'delete'].includes(action)) {
        return res.status(400).json({ error: "Noto'g'ri amal turi." });
      }
      const success = resolveReport(req.params.id, action, req.user!.uid);
      res.json({ success });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.14. Testni Tanlangan (Featured) qilish yoki Yashirish
  app.post('/api/admin/quizzes/:id/feature', requireAuth, requireAdmin, (req, res) => {
    try {
      const { isFeatured } = req.body;
      const success = featureQuiz(req.params.id, Boolean(isFeatured));
      res.json({ success });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.post('/api/admin/quizzes/:id/hide', requireAuth, requireAdmin, (req, res) => {
    try {
      const { isHidden } = req.body;
      const success = hideQuiz(req.params.id, Boolean(isHidden));
      res.json({ success });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.15. Promokodlar boshqaruvi
  app.get('/api/admin/promo-codes', requireAuth, requireAdmin, (req, res) => {
    try {
      const promos = getPromoCodes().map((p) => ({ ...p, link: promoLink(p.code), post: promoPost(p) }));
      res.json({ success: true, promos, minPrice: MIN_ORDER_SOM });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // Kimlar ishlatgani: ism, vaqt, buyurtma
  app.get('/api/admin/promo-codes/:id/uses', requireAuth, requireAdmin, (req, res) => {
    if (!promoCodeById(req.params.id)) return res.status(404).json({ error: 'Promokod topilmadi.' });
    res.json({ success: true, ...promoUses(req.params.id, Math.max(1, Number(req.query.limit) || 30), Math.max(0, Number(req.query.offset) || 0)) });
  });

  const promoCreateSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/, "Kod 3-32 ta harf/raqam bo'lishi kerak"),
    type: z.enum(['percent', 'fixed', 'free_days']),
    value: z.coerce.number().positive().max(100_000_000),
    planId: z.enum(['start', 'pro', 'master']).optional(),
    maxUses: z.coerce.number().int().min(0).max(1_000_000).optional(),
    expiresDays: z.coerce.number().int().min(0).max(3650).optional(),
  }).refine((v) => v.type !== 'percent' || v.value <= 100, { message: "Foiz 100 dan oshmasligi kerak", path: ['value'] });
  app.post('/api/admin/promo-codes', requireAuth, requireAdmin, validateBody(promoCreateSchema), (req, res) => {
    try {
      const { code, type, value, planId, maxUses, expiresDays } = req.body as z.infer<typeof promoCreateSchema>;
      if (promoByCode(code)) return res.status(409).json({ error: "Bu kod bor. Boshqa kod yozing yoki ro'yxatdagisini tahrirlang." });
      const promo = createPromoCode(code, type, value, planId, maxUses, expiresDays);
      addAuditLog(req.user!.uid, 'promo_create', 'promo', promo.id, { code: promo.code, type, value, planId, maxUses, expiresDays });
      res.json({ success: true, promo });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.delete('/api/admin/promo-codes/:id', requireAuth, requireAdmin, (req, res) => {
    try {
      const code = promoCodeById(req.params.id);
      const success = deletePromoCode(req.params.id);
      addAuditLog(req.user!.uid, 'promo_delete', 'promo', req.params.id, { code });
      res.json({ success });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // 7.16. Promokodni tekshirish: planId bilan bitta tarif uchun, usiz kod nima berishi (PromoOffer)
  app.post('/api/promos/validate', optionalAuth, validateBody(z.object({ code: z.string().trim().min(1).max(40), planId: z.string().max(20).optional() })), promoGuard, (req, res) => {
    try {
      const { code, planId } = req.body;
      res.json(planId === undefined ? promoOffer(code, req.user?.uid) : validatePromoCode(code, planId, req.user?.uid));
    } catch (err: any) {
      reportError(routeOf(req), err);
      res.status(500).json({ valid: false, discountAmount: 0, message: err.message });
    }
  });

  // Promokodni faollashtirish ('free_days' turi): obuna activateSubscription (source=promo) orqali beriladi
  app.post('/api/promos/redeem', requireAuth, validateBody(z.object({ code: z.string().trim().min(1).max(40) })), promoGuard, (req, res) => {
    const r = redeemFreeDaysPromo(req.user!.uid, req.body.code);
    if (!r.success) return res.status(400).json({ error: r.message });
    res.json({ ...r, entitlements: getEffectiveEntitlements(req.user!.uid) });
  });

  // 7.17. CSV Eksport
  app.get('/api/admin/export/users.csv', requireAuth, requireAdmin, (req, res) => {
    try {
      const csv = exportUsersCsv();
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="quizgen_users.csv"');
      res.send(csv);
    } catch (err: any) {
      serverError(res, err);
    }
  });

  app.get('/api/admin/export/quizzes.csv', requireAuth, requireAdmin, (req, res) => {
    try {
      const csv = exportQuizzesCsv();
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="quizgen_quizzes.csv"');
      res.send(csv);
    } catch (err: any) {
      serverError(res, err);
    }
  });

  // ===================================================
  // 8. FRONTEND SPA
  // S14 fix: production da faqat dist/ ko'rsatiladi
  // ===================================================
  // Noma'lum /api marshrutlari — JSON 404 (SPA fallback ga tushmasin)
  app.use('/api', (req, res) => res.status(404).json({ error: "Marshrut topilmadi.", code: 'NOT_FOUND' }));

  mountSeo(app); // robots.txt, sitemap.xml

  if (env.NODE_ENV === 'test') {
    // Avtomatik testlarda faqat API (Vite ishga tushirilmaydi)
  } else if (isDev) {
    // Vite faqat ishlab chiqishda kerak: productionda o'rnatilmaydi va xotira olmaydi
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // S14 / F0.1 — faqat dist/ (server bundle'lari bundan mustasno), src/lib/spa.ts
    mountSpa(app, resolveDistPath(__dirname));
  }

  // Global xato handler
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooBig ? 413 : 400).json({
        error: tooBig ? `Fayl hajmi ${env.MAX_UPLOAD_MB} MB dan oshmasligi kerak.` : "Fayl yuklashda xatolik.",
        code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
      });
      return;
    }
    // 4xx: buzuq so'rov yoki uzilgan yuklash. Bu serverning xatosi emas, adminga yozilmaydi
    const status = Number(err?.status ?? err?.statusCode);
    if (status >= 400 && status < 500) console.warn('[So\'rov]', err.message);
    else reportError(routeOf(req), err);
    if (req.path.startsWith('/api/')) {
       res.status(500).json({ error: "Ichki server xatoligi." });
       return;
    }
    next(err);
  });

  // M1: Obuna cron — tugash va 3/1 kun oldin Telegram eslatma (har 30 daqiqa; test rejimida o'chiq)
  const timers: NodeJS.Timeout[] = [];
  let stopCatchUp = () => {};
  if (env.NODE_ENV !== 'test') {
    // Bitta fon ishining xatosi boshqasini to'xtatmaydi
    const job = (name: string, run: () => unknown) => { Promise.resolve().then(run).catch((e) => reportError(`Fon ishi: ${name}`, e)); };
    const tick = () => {
      job('obuna muddati', () => runSubscriptionCron(telegramBotToken));
      job("o'zgargan javoblar xabari", () => tellWrongAnswers(telegramBotToken));
      job('vaqtincha testlar', () => {
        const gone = dropTemporary();
        if (gone) console.log(`[Vaqtincha testlar] muddati o'tgan ${gone} tasi o'chirildi`);
      });
      job('ishlatilmagan rasmlar', () => {
        const swept = sweepMedia();
        sweepStaging();
        if (swept) console.log(`[Rasmlar] hech qaysi testda turmagan ${swept} tasi o'chirildi`);
      });
      job('eski guruh quizlari', () => dropOldLive());
      job('majburiy obuna', () => void closeGateAsks());
      job('fayl keshi', async () => {
        const swept = await sweepCache();
        if (swept.files) console.log(`[Kesh] ${CACHE_LIMITS.unusedDays} kun ishlatilmagan ${swept.files} ta yozuv o'chirildi, ${Math.round(swept.bytes / 1024 ** 2)} MB joy bo'shadi`);
      });
    };
    timers.push(setTimeout(tick, 10_000), setInterval(tick, 30 * 60 * 1000));
    // v5/F8: kunlik eslatma har daqiqada tekshiriladi, vaqti kelgan odam bo'lmasa bitta qisqa so'rov
    timers.push(setInterval(() => {
      job('kunlik eslatma', () => runReminders(telegramBotToken));
      job('xonalarni yopish', () => closeRooms(telegramBotToken));
      if (canTellAdmins()) job('haftalik hisobot', () => sendWeeklyReport());
      void flushErrors();
    }, 60_000));
    // v6/F8: hamma Telegram quizining, guruhdagilarining ham vaqti shu bitta siklda. Vaqti kelgani bo'lmasa ikkita qisqa so'rov
    wakeLive();
    timers.push(setInterval(() => {
      const bot = getBot();
      if (!bot) return;
      const host = { api: bot.api, token: telegramBotToken, appUrl: APP_URL, username: bot.isInited() ? bot.botInfo.username : undefined };
      job('Telegram quizi', () => runQuizTimers(host));
      job('Guruh quizi', () => runLiveTimers(host));
    }, 1000));
    resumeRooms(telegramBotToken);
    // v6/F4: yangilanishdan oldingi urinishlar daftarga bo'laklab yoziladi, tugagach o'zi to'xtaydi
    stopCatchUp = startCatchUp();
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Muhit: ${isDev ? 'development' : 'production'}`);
  });

  // F0.8 — Graceful shutdown: bot polling → HTTP (jarayondagi so'rovlar tugaydi) → worker'lar → DB
  const shutdown = createShutdown({
    server,
    timeoutMs: 10_000,
    before: [
      { name: 'cron', run: () => { timers.forEach((t) => clearTimeout(t)); stopCatchUp(); stopRooms(); } },
      { name: 'broadcast', run: () => stopBroadcast() },
      { name: 'bot', run: () => stopBot() },
    ],
    after: [
      { name: 'parse-pool', run: () => closeParsePool() },
      { name: 'db', run: () => closeDatabase() },
    ],
  });
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

// v6/F7.2 — kutilmagan xatolar adminga boradi. Oldingi ishga tushishda server yiqilgan bo'lsa, o'sha xabar shu yerda ketadi
if (canTellAdmins()) {
  startErrorReports({ file: path.join(DATA_DIR, 'xatolar.json'), send: tellAdmins });
  void flushErrors();
}
// Xatodan keyin server yiqiladi va systemd uni qayta yoqadi: bu yerda faqat yozib qo'yiladi
process.on('uncaughtExceptionMonitor', (e) => reportError('Server yiqildi va qayta yoqildi', e));

// F0.9 — tutilmagan promise rad etilishi jarayonni yiqitmaydi, faqat yoziladi
process.on('unhandledRejection', (reason) => reportError('Kutilmagan joyda chiqqan xato', reason));

// Ishga tushishdagi xato (masalan, baza ochilmadi — F0.5) — darhol, nol bo'lmagan kod bilan chiqish
startServer().catch(async (e) => {
  reportError('Server ishga tushmadi', e);
  await Promise.race([flushErrors(), new Promise((r) => setTimeout(r, 5000))]);
  process.exit(1);
});

