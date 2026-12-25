/**
 * M0 — Muhit o'zgaruvchilari (.env) ni zod bilan tekshirish.
 *
 * - Productionda: JWT sirlari va https APP_URL majburiy; zaif/namuna qiymatlar rad etiladi (server ishga tushmaydi).
 *   http APP_URL faqat shu kompyuterning o'zida (localhost) sinash uchun ruxsat etiladi.
 * - Bot tokeni yoki admin ID bo'lmasa server ogohlantirish bilan ishga tushadi, tegishli funksiya o'chiq bo'ladi.
 * - Development/test: JWT sirlari bo'lmasa, jarayon uchun tasodifiy vaqtinchalik sir yaratiladi
 *   (kod ichida hech qanday qattiq yozilgan sir yo'q).
 */
import 'dotenv/config';
import crypto from 'crypto';
import { z } from 'zod';

const WEAK_MARKERS = ['change_in_production', 'changeme', 'your_', 'secret_here', 'example', 'AIzaSyYour'];

const csvIds = z
  .string()
  .optional()
  .transform((v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.string().regex(/^\d{3,20}$/, "ADMIN_TELEGRAM_IDS faqat raqamli Telegram ID lardan iborat bo'lishi kerak")));

/** `X=` (bo'sh) yozilgan bo'lsa standart qiymat olinadi: aks holda bo'sh budjet 0 bo'lib, AI jimgina o'chib qolardi. */
const blankAsUnset = (v: unknown) => (typeof v === 'string' && !v.trim() ? undefined : v);

const optionalStr = z.string().trim().optional().transform((v) => (v ? v : undefined));

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: optionalStr,

  TELEGRAM_BOT_TOKEN: optionalStr,
  TELEGRAM_BOT_USERNAME: z.string().trim().default('quizgenrobot'),
  /** BotFather → /newapp da berilgan qisqa nom: t.me/<bot>/<nom>. Bo'sh bo'lsa botning asosiy Mini App'i ochiladi */
  TELEGRAM_MINI_APP_NAME: optionalStr.pipe(z.string().regex(/^\w{3,30}$/, "TELEGRAM_MINI_APP_NAME: 3-30 ta lotin harfi, raqam yoki _").optional()),
  TELEGRAM_WEBHOOK_SECRET: optionalStr,
  /** Bot rejimi: production + https da webhook, aks holda polling */
  TELEGRAM_MODE: z.enum(['webhook', 'polling']).optional(),
  /** BotFather → Payments dan olingan provayder tokeni (Telegram invoice uchun) */
  TELEGRAM_PAYMENT_TOKEN: optionalStr,
  /** Telegram Stars bilan to'lov. Tarifga Stars narxi ham qo'yilgan bo'lishi kerak (admin panel, Tariflar) */
  STARS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  ADMIN_TELEGRAM_IDS: csvIds,

  /** Tungi zaxira yuboriladigan yopiq kanal: -100... raqami (bot u yerda admin bo'lishi kerak) */
  BACKUP_CHAT_ID: z.preprocess(blankAsUnset, z.string().trim().regex(/^-?\d{5,20}$/, "BACKUP_CHAT_ID: kanal raqami, masalan -1001234567890").optional()),

  JWT_SECRET: optionalStr,
  JWT_REFRESH_SECRET: optionalStr,

  ENABLE_DEMO_AUTH: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

  GEMINI_API_KEY: optionalStr,
  GEMINI_MODEL: z.preprocess(blankAsUnset, z.string().trim().regex(/^[\w.-]+$/, "GEMINI_MODEL: model nomi, masalan gemini-2.5-flash-lite").default('gemini-2.5-flash-lite')),
  /** AI'ga yuboriladigan matn chegarasi (belgi). Uzunrog'i kesiladi va talabaga aytiladi */
  AI_MAX_INPUT_CHARS: z.preprocess(blankAsUnset, z.coerce.number().int().min(1000).max(120_000).default(40_000)),
  /** Hamma foydalanuvchi uchun umumiy kunlik AI budjeti (USD, Toshkent kuni). 0: AI o'chiq */
  AI_DAILY_BUDGET_USD: z.preprocess(blankAsUnset, z.coerce.number().min(0).max(1000).default(3)),

  CLICK_SERVICE_ID: optionalStr,
  CLICK_MERCHANT_ID: optionalStr,
  CLICK_SECRET_KEY: optionalStr,
  PAYME_MERCHANT_ID: optionalStr,
  PAYME_KEY: optionalStr,
  PAYME_SECRET_KEY: optionalStr,

  MANUAL_PAYMENT_CARD: optionalStr,
  MANUAL_PAYMENT_CARD_NUMBER: optionalStr,
  MANUAL_PAYMENT_CARD_HOLDER: optionalStr,
  MANUAL_PAYMENT_BANK: optionalStr,

  /** Express 'trust proxy': nginx orqasida 1 (bitta proksi). Raqam, true/false yoki 'loopback' kabi qiymat. */
  TRUST_PROXY: z.string().trim().default('1'),
  /** Yuklanadigan fayl hajmi chegarasi (MB) — web va bot uchun bir xil */
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(20).default(5),
  /** Fayl parse worker'lari soni (1 vCPU uchun 1; ko'pi bilan 2) */
  PARSE_CONCURRENCY: z.coerce.number().int().min(1).max(2).default(1),
  /** Parse navbatida kutishi mumkin bo'lgan fayllar soni; to'lsa 429 */
  PARSE_QUEUE_MAX: z.coerce.number().int().min(0).max(50).default(10),
  /** Bitta faylni parse qilish uchun vaqt chegarasi (ms) */
  PARSE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(20_000),
});

/** Kod o'qiydigan barcha nomlar: .env.example bilan mosligi testda tekshiriladi. */
export const ENV_NAMES = Object.keys(baseSchema.shape);
/** Avvalgi nomlar: eski .env fayllar uchun o'qiladi, yangi o'rnatishda yozilmaydi. */
export const LEGACY_ENV_NAMES = ['PAYME_KEY', 'MANUAL_PAYMENT_CARD'];

/** TRUST_PROXY qiymatini Express 'trust proxy' sozlamasiga aylantiradi. */
export function parseTrustProxy(v: string): boolean | number | string {
  if (/^\d+$/.test(v)) return Number(v);
  if (v === 'true') return true;
  if (v === 'false' || v === '') return false;
  return v; // 'loopback', '10.0.0.1' va h.k.
}

export type AppEnv = Omit<z.infer<typeof baseSchema>, 'JWT_SECRET' | 'JWT_REFRESH_SECRET' | 'PAYME_KEY' | 'PAYME_SECRET_KEY'> & {
  JWT_SECRET: string;
  JWT_REFRESH_SECRET: string;
  /** Payme Merchant API kaliti (PAYME_KEY yoki PAYME_SECRET_KEY) */
  PAYME_KEY?: string;
  isProduction: boolean;
  isDev: boolean;
  APP_URL: string;
  /** Ishga tushishga to'sqinlik qilmaydigan, lekin egasi bilishi kerak bo'lgan kamchiliklar */
  warnings: string[];
};

/** http://localhost, 127.0.0.0/8 va [::1] — tashqaridan ochilmaydigan manzil */
function isLoopbackHttp(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(u.hostname));
  } catch {
    return false;
  }
}

function isWeak(value: string): boolean {
  const lower = value.toLowerCase();
  return value.length < 32 || WEAK_MARKERS.some((m) => lower.includes(m.toLowerCase()));
}

export function parseEnv(source: Record<string, string | undefined>): AppEnv {
  const parsed = baseSchema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`.env noto'g'ri sozlangan:\n${msg}`);
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';
  const problems: string[] = [];
  const warnings: string[] = [];

  let jwtSecret = e.JWT_SECRET;
  let jwtRefresh = e.JWT_REFRESH_SECRET;

  if (isProduction) {
    if (!jwtSecret || isWeak(jwtSecret)) problems.push("JWT_SECRET: kamida 32 belgili tasodifiy sir kerak (namuna qiymat ruxsat etilmaydi)");
    if (!jwtRefresh || isWeak(jwtRefresh)) problems.push("JWT_REFRESH_SECRET: kamida 32 belgili tasodifiy sir kerak (namuna qiymat ruxsat etilmaydi)");
    if (jwtSecret && jwtSecret === jwtRefresh) problems.push("JWT_SECRET va JWT_REFRESH_SECRET bir xil bo'lmasligi kerak");
    if (!e.TELEGRAM_BOT_TOKEN) warnings.push("TELEGRAM_BOT_TOKEN yo'q: bot va Telegram orqali kirish o'chiq");
    if (!e.APP_URL || !(/^https:\/\//.test(e.APP_URL) || isLoopbackHttp(e.APP_URL))) problems.push("APP_URL: productionda https:// bilan boshlanishi shart (http faqat localhost uchun)");
    if (e.ENABLE_DEMO_AUTH) problems.push("ENABLE_DEMO_AUTH productionda 'false' bo'lishi shart");
    const webhook = e.TELEGRAM_MODE ? e.TELEGRAM_MODE === 'webhook' : Boolean(e.APP_URL && /^https:\/\//.test(e.APP_URL));
    if (e.TELEGRAM_BOT_TOKEN && webhook && !(e.TELEGRAM_WEBHOOK_SECRET && /^[A-Za-z0-9_-]{16,256}$/.test(e.TELEGRAM_WEBHOOK_SECRET))) {
      problems.push("TELEGRAM_WEBHOOK_SECRET: webhook rejimida 16+ belgili [A-Za-z0-9_-] sir majburiy");
    }
    if (e.ADMIN_TELEGRAM_IDS.length === 0) warnings.push("ADMIN_TELEGRAM_IDS bo'sh: chek xabarlari hech kimga bormaydi, bot admin buyruqlari o'chiq");
  }
  if (e.TELEGRAM_BOT_TOKEN && !/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(e.TELEGRAM_BOT_TOKEN)) {
    problems.push("TELEGRAM_BOT_TOKEN formati noto'g'ri (<raqam>:<kalit>)");
  }
  if (problems.length) {
    throw new Error(`.env tekshiruvidan o'tmadi:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  // Dev/test: tasodifiy vaqtinchalik sirlar (har ishga tushirishda yangi)
  if (!jwtSecret) jwtSecret = crypto.randomBytes(48).toString('hex');
  if (!jwtRefresh) jwtRefresh = crypto.randomBytes(48).toString('hex');

  return {
    ...e,
    JWT_SECRET: jwtSecret,
    JWT_REFRESH_SECRET: jwtRefresh,
    PAYME_KEY: e.PAYME_KEY || e.PAYME_SECRET_KEY,
    isProduction,
    isDev: !isProduction,
    APP_URL: e.APP_URL || `http://localhost:${e.PORT}`,
    warnings,
  };
}

export const env: AppEnv = parseEnv(process.env as Record<string, string | undefined>);
