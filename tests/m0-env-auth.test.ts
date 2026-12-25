import './helpers/private-db.ts';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parseEnv } from '../src/lib/env.ts';
import { verifyTelegramWebAppData, verifyTelegramWidgetAuth } from '../src/lib/telegram-auth.ts';
import { canViewQuiz, canEditQuiz, canSeeAnswers, sanitizeQuizForClient } from '../src/lib/access.ts';
import { initDatabase, createAuthToken, authorizeAuthToken, rejectAuthToken, pollAuthToken, getDatabase } from '../src/lib/db.ts';

const GOOD_SECRET = 'a'.repeat(16) + 'B'.repeat(16) + '9'.repeat(16);
const GOOD_REFRESH = 'z'.repeat(16) + 'Q'.repeat(16) + '7'.repeat(16);
const BOT = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';

describe('M0 — .env zod tekshiruvi', () => {
  test("production: sirlar yo'q yoki zaif bo'lsa server ishga tushmaydi", () => {
    assert.throws(() => parseEnv({ NODE_ENV: 'production' }), /JWT_SECRET/);
    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'quizgen_jwt_secret_change_in_production_super_secure_32chars',
          JWT_REFRESH_SECRET: GOOD_REFRESH,
          TELEGRAM_BOT_TOKEN: BOT,
          APP_URL: 'https://x.uz',
          ADMIN_TELEGRAM_IDS: '123456',
        }),
      /JWT_SECRET/
    );
  });

  test("production: to'g'ri sozlama qabul qilinadi; admin ID lar massivga aylanadi", () => {
    const e = parseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: GOOD_SECRET,
      JWT_REFRESH_SECRET: GOOD_REFRESH,
      TELEGRAM_BOT_TOKEN: BOT,
      APP_URL: 'https://quizgen.uz',
      TELEGRAM_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(20),
      ADMIN_TELEGRAM_IDS: '111111, 222222',
    });
    assert.deepEqual(e.ADMIN_TELEGRAM_IDS, ['111111', '222222']);
    assert.equal(e.isProduction, true);
  });

  test('production webhook rejimida TELEGRAM_WEBHOOK_SECRET majburiy (polling rejimida emas)', () => {
    const base = { NODE_ENV: 'production', JWT_SECRET: GOOD_SECRET, JWT_REFRESH_SECRET: GOOD_REFRESH, TELEGRAM_BOT_TOKEN: BOT, APP_URL: 'https://quizgen.uz', ADMIN_TELEGRAM_IDS: '111111' };
    assert.throws(() => parseEnv(base), /TELEGRAM_WEBHOOK_SECRET/);
    assert.throws(() => parseEnv({ ...base, TELEGRAM_WEBHOOK_SECRET: 'qisqa' }), /TELEGRAM_WEBHOOK_SECRET/);
    assert.doesNotThrow(() => parseEnv({ ...base, TELEGRAM_MODE: 'polling' }));
  });

  test('production: demo rejim va http APP_URL rad etiladi', () => {
    const base = {
      NODE_ENV: 'production',
      JWT_SECRET: GOOD_SECRET,
      JWT_REFRESH_SECRET: GOOD_REFRESH,
      TELEGRAM_BOT_TOKEN: BOT,
      ADMIN_TELEGRAM_IDS: '111111',
    };
    assert.throws(() => parseEnv({ ...base, APP_URL: 'https://quizgen.uz', ENABLE_DEMO_AUTH: 'true' }), /ENABLE_DEMO_AUTH/);
    assert.throws(() => parseEnv({ ...base, APP_URL: 'http://quizgen.uz' }), /APP_URL/);
  });

  test("development: sir bo'lmasa tasodifiy vaqtinchalik sir yaratiladi (kodda qattiq sir yo'q)", () => {
    const a = parseEnv({});
    const b = parseEnv({});
    assert.ok(a.JWT_SECRET.length >= 64);
    assert.notEqual(a.JWT_SECRET, b.JWT_SECRET);
    assert.notEqual(a.JWT_SECRET, a.JWT_REFRESH_SECRET);
  });

  test("noto'g'ri bot token formati va admin ID rad etiladi", () => {
    assert.throws(() => parseEnv({ TELEGRAM_BOT_TOKEN: 'not-a-token' }), /TELEGRAM_BOT_TOKEN/);
    assert.throws(() => parseEnv({ ADMIN_TELEGRAM_IDS: 'abc' }), /ADMIN_TELEGRAM_IDS/);
  });
});

describe('M0 — Telegram initData / widget (HMAC, auth_date)', () => {
  function signInitData(fields: Record<string, string>, botToken: string): string {
    const pairs = Object.entries(fields)
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const hash = crypto.createHmac('sha256', secret).update(pairs).digest('hex');
    const p = new URLSearchParams(fields);
    p.set('hash', hash);
    return p.toString();
  }
  const user = JSON.stringify({ id: 42, first_name: 'Ali' });
  const now = () => Math.floor(Date.now() / 1000);

  test('yaroqli initData qabul qilinadi', () => {
    const r = verifyTelegramWebAppData(signInitData({ user, auth_date: String(now()) }, BOT), BOT);
    assert.equal(r.valid, true);
    assert.equal((r.user as any).id, 42);
  });

  test("auth_date yo'q, 24 soatdan eski yoki kelajakdagi initData rad etiladi", () => {
    assert.equal(verifyTelegramWebAppData(signInitData({ user }, BOT), BOT).valid, false);
    assert.equal(verifyTelegramWebAppData(signInitData({ user, auth_date: String(now() - 86401) }, BOT), BOT).valid, false);
    assert.equal(verifyTelegramWebAppData(signInitData({ user, auth_date: String(now() + 3600) }, BOT), BOT).valid, false);
  });

  test("soxta imzo / boshqa bot tokeni / o'zgartirilgan ma'lumot rad etiladi", () => {
    const good = signInitData({ user, auth_date: String(now()) }, BOT);
    assert.equal(verifyTelegramWebAppData(good, '987654321:AAEhBOweik6ad5a9ToKenForTestsOnly_zzzzzz').valid, false);
    assert.equal(verifyTelegramWebAppData(good.replace('Ali', 'Eve'), BOT).valid, false);
    assert.equal(verifyTelegramWebAppData('', BOT).valid, false);
  });

  test('login widget: auth_date majburiy va imzo tekshiriladi', () => {
    const data: Record<string, any> = { id: 7, first_name: 'Vali', auth_date: now() };
    const check = Object.keys(data)
      .sort()
      .map((k) => `${k}=${data[k]}`)
      .join('\n');
    const hash = crypto.createHmac('sha256', crypto.createHash('sha256').update(BOT).digest()).update(check).digest('hex');
    assert.equal(verifyTelegramWidgetAuth({ ...data, hash }, BOT), true);
    assert.equal(verifyTelegramWidgetAuth({ ...data, hash: hash.replace(/^./, hash[0] === '0' ? '1' : '0') }, BOT), false);
    const { auth_date, ...noDate } = data;
    assert.equal(verifyTelegramWidgetAuth({ ...noDate, hash }, BOT), false);
  });
});

describe('M0 — Brauzer kirishi (bot tasdiqlashi, brauzer secret, 1 martalik, 5 daqiqa)', () => {
  initDatabase();
  const tg = { id: 5550001, first_name: 'Bek', username: 'bek' };

  test('token ommaviy, secret alohida; bazada faqat hash saqlanadi', () => {
    const rec = createAuthToken();
    assert.match(rec.token, /^[0-9a-f]{64}$/);
    assert.match(rec.secret, /^[0-9a-f]{64}$/);
    assert.notEqual(rec.token, rec.secret);
    assert.equal(rec.expires_at - rec.created_at, 5 * 60 * 1000);
    const row: any = getDatabase().prepare('SELECT * FROM auth_tokens WHERE token = ?').get(rec.token);
    assert.ok(row.secret_hash && row.secret_hash !== rec.secret);
  });

  test('tasdiqlanmaguncha sessiya berilmaydi; tokenni bilgan odam secret siz kira olmaydi', () => {
    const rec = createAuthToken();
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'pending');
    assert.ok(authorizeAuthToken(rec.token, tg));
    assert.equal(pollAuthToken(rec.token, 'f'.repeat(64)).state, 'invalid');
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'authorized');
  });

  test("1 martalik: ikkinchi so'rov sessiya olmaydi", () => {
    const rec = createAuthToken();
    authorizeAuthToken(rec.token, tg);
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'authorized');
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'invalid');
  });

  test("Rad etish: rad etilgan tokenni keyin tasdiqlab bo'lmaydi", () => {
    const rec = createAuthToken();
    assert.ok(rejectAuthToken(rec.token));
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'rejected');
    assert.equal(authorizeAuthToken(rec.token, tg), false);
  });

  test('muddati (5 daqiqa) tugagach tasdiqlab ham, kirib ham bo\'lmaydi', () => {
    const rec = createAuthToken();
    getDatabase().prepare('UPDATE auth_tokens SET expires_at = ? WHERE token = ?').run(Date.now() - 1000, rec.token);
    assert.equal(authorizeAuthToken(rec.token, tg), false);
    assert.equal(pollAuthToken(rec.token, rec.secret).state, 'expired');
  });
});

describe("M0 — Test egaligi va ko'rinish qoidalari", () => {
  const q: any = { id: 'q1', quiz_id: 'z', question: 'A?', options: ['1', '2'], correctAnswer: 1, explanation: 'x' };
  const base: any = { id: 'z', user_id: 'owner', title: 'T', source_type: 'manual', total_questions: 1, time_limit_minutes: 0, is_public: 1, questions: [q] };
  const owner = { uid: 'owner', role: 'student' };
  const other = { uid: 'other', role: 'student' };
  const admin = { uid: 'adm', role: 'admin' };

  test("yopiq test faqat egasi va adminga ko'rinadi", () => {
    const priv = { ...base, visibility: 'private', is_public: 0 };
    assert.equal(canViewQuiz(priv, owner), true);
    assert.equal(canViewQuiz(priv, admin), true);
    assert.equal(canViewQuiz(priv, other), false);
    assert.equal(canViewQuiz(priv, null), false);
  });

  test("admin yashirgan yoki qoralama test begonaga ko'rinmaydi", () => {
    assert.equal(canViewQuiz({ ...base, visibility: 'public', status: 'hidden_by_admin' }, other), false);
    assert.equal(canViewQuiz({ ...base, visibility: 'public', status: 'draft' }, other), false);
    assert.equal(canViewQuiz({ ...base, visibility: 'unlisted', status: 'published' }, other), true);
  });

  test("tahrirlash va javoblarni ko'rish faqat egasiga; admin ham tahrirlay olmaydi", () => {
    assert.equal(canEditQuiz(base, owner), true);
    assert.equal(canEditQuiz(base, other), false);
    assert.equal(canEditQuiz(base, admin), false);
    assert.equal(canSeeAnswers(base, other), false);
  });

  test("sanitizeQuizForClient to'g'ri javobni olib tashlaydi", () => {
    const s: any = sanitizeQuizForClient(base, false);
    assert.equal('correctAnswer' in s.questions[0], false);
    assert.equal('explanation' in s.questions[0], false);
    assert.equal((sanitizeQuizForClient(base, true) as any).questions[0].correctAnswer, 1);
  });
});
