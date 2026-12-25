/**
 * M11 — v5 F0: tuzatilgan xatolar uchun testlar (to'lov, kirish, urinish tartibi, kutubxona maydonlari, muhit).
 * Bot Telegram tarmog'iga chiqmaydi: fetch tutib olinadi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, demoLogin, adminLogin, api, type TestServer } from './helpers/server.ts';
import {
  initDatabase, getDatabase, upsertUser, createOrder, getOrder, createAuthToken, getAuthTokenByStartCode, pollAuthToken, createQuiz,
} from '../src/lib/db.ts';
import { handleBotMessage, handleCallbackQuery } from '../src/services/telegram-bot.ts';
import { buildOrder, resolveOrder } from '../src/lib/question-order.ts';
import { env, parseEnv, ENV_NAMES, LEGACY_ENV_NAMES } from '../src/lib/env.ts';
import { getEffectiveEntitlements } from '../src/lib/entitlements.ts';

const qs = (n: number) => Array.from({ length: n }, (_, i) => ({
  question: `Savol ${i + 1}?`, options: ['bir', 'ikki', 'uch', "to'rt"], correctAnswer: i % 4, explanation: `Izoh ${i + 1}`,
}));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('M11 — question_order (sof mantiq)', () => {
  const quiz = qs(30).map((q, i) => ({ ...q, id: `q${i}`, quiz_id: 'z', order_num: i })) as any[];

  test("aralashtirilganda savol ham, variant ham o'zgaradi; to'g'ri javob talaba ko'rgan tartibda", () => {
    const order = buildOrder(quiz, true);
    const asked = resolveOrder(quiz, order);
    assert.equal(new Set(order.map((o) => o.id)).size, 30);
    assert.notDeepEqual(order.map((o) => o.id), quiz.map((q) => q.id));
    assert.ok(order.some((o) => o.perm.join() !== '0,1,2,3'), 'variantlar ham aralashishi kerak');
    for (const a of asked) {
      assert.deepEqual([...a.options].sort(), [...a.question!.options].sort());
      assert.equal(a.options[a.correct], a.question!.options[a.question!.correctAnswer]);
    }
  });

  test("shuffle bo'lmasa asl tartib; eski raqamli format ham o'qiladi", () => {
    assert.deepEqual(resolveOrder(quiz, buildOrder(quiz)).map((a) => a.correct), quiz.map((q) => q.correctAnswer));
    const old = resolveOrder(quiz, [4, 0, 2]);
    assert.deepEqual(old.map((a) => a.question!.id), ['q4', 'q0', 'q2']);
    assert.deepEqual(old.map((a) => a.correct), [0, 0, 2]);
    assert.equal(resolveOrder(quiz, null).length, 30);
  });

  test("savol o'chirilsa yoki variantlar soni o'zgarsa yiqilmaydi", () => {
    const [gone, edited] = resolveOrder(quiz, [{ id: 'yoq', perm: [0, 1] }, { id: 'q1', perm: [1, 0] }]);
    assert.equal(gone.question, null);
    assert.equal(gone.correct, -1);
    assert.deepEqual(edited.options, quiz[1].options);
  });
});

describe('M11 — muhit sozlamalari', () => {
  const prod = { NODE_ENV: 'production', JWT_SECRET: 'a1'.repeat(24), JWT_REFRESH_SECRET: 'b2'.repeat(24), APP_URL: 'https://quiz.test' };

  test("bot tokeni va admin ID bo'lmasa server ishga tushadi, lekin ogohlantiradi", () => {
    const e = parseEnv(prod);
    assert.equal(e.warnings.length, 2);
    assert.match(e.warnings.join(), /TELEGRAM_BOT_TOKEN/);
    assert.match(e.warnings.join(), /ADMIN_TELEGRAM_IDS/);
  });

  test('http manzil faqat shu kompyuter uchun', () => {
    for (const ok of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) assert.doesNotThrow(() => parseEnv({ ...prod, APP_URL: ok }), ok);
    for (const bad of ['http://quiz.test', 'http://127.0.0.1.evil.test', 'http://localhost.evil.test', 'http://192.168.1.5', 'ftp://localhost', undefined]) {
      assert.throws(() => parseEnv({ ...prod, APP_URL: bad }), /APP_URL/, String(bad));
    }
  });

  test(".env.example dagi nomlar koddagi nomlarga mos", () => {
    const example = [...fs.readFileSync('.env.example', 'utf8').matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]);
    const known = new Set([...ENV_NAMES, 'DATA_DIR']);
    assert.deepEqual(example.filter((n) => !known.has(n)), [], "namunada bor, kod o'qimaydi");
    assert.deepEqual([...known].filter((n) => !example.includes(n) && !LEGACY_ENV_NAMES.includes(n)), [], "kod o'qiydi, namunada yo'q");
    // env.ts dan tashqarida yangi process.env nomi paydo bo'lmasin
    const files = ['server.ts', ...(fs.readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join('src', f))];
    const used = files.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]));
    assert.deepEqual([...new Set(used)].filter((n) => !known.has(n)), []);
  });
});

describe("M11 — bot: soxta tugma, kirish, yopiq test", () => {
  const BOT = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
  const realFetch = globalThis.fetch;
  let calls: { method: string; body: any }[] = [];
  let seq = 0;
  const saved = { isDev: env.isDev, demo: env.ENABLE_DEMO_AUTH };

  before(() => {
    initDatabase();
    globalThis.fetch = (async (url: any, init: any) => {
      calls.push({ method: String(url).split('/').pop()!, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body });
      return new Response(JSON.stringify({ ok: true, result: {} }), { headers: { 'Content-Type': 'application/json' } });
    }) as any;
  });
  beforeEach(() => { calls = []; });
  after(() => { globalThis.fetch = realFetch; env.isDev = saved.isDev; env.ENABLE_DEMO_AUTH = saved.demo; });

  const person = () => ({ id: 810000 + ++seq, first_name: 'Talaba' });
  const press = (from: any, data: string) => handleCallbackQuery(BOT, 'https://app.test', { id: `cb${++seq}`, from, data, message: { chat: { id: from.id }, message_id: 1 } });
  const write = (from: any, text: string) => handleBotMessage(BOT, 'https://app.test', { chat: { id: from.id }, from, text });
  const text = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.body.text).join('\n');
  const orderOf = (u: any) => { upsertUser({ id: String(u.id), first_name: u.first_name, role: 'student' }); return createOrder({ userId: String(u.id), plan: 'master', paymentMethod: 'manual' }); };

  test("qo'lda yozilgan pay_demo_ obuna ochmaydi (production va demo o'chiq rejim)", async () => {
    const u = person();
    const order = orderOf(u);
    for (const [isDev, demo] of [[false, false], [false, true], [true, false]]) {
      env.isDev = isDev; env.ENABLE_DEMO_AUTH = demo;
      await press(u, `pay_demo_${order.id}`);
      assert.equal(getOrder(order.id)!.status, 'pending', `isDev=${isDev} demo=${demo}`);
    }
    assert.equal(getEffectiveEntitlements(String(u.id)).plan, 'free');
  });

  test("dev rejimida ham birovning buyurtmasini tasdiqlab bo'lmaydi", async () => {
    env.isDev = true; env.ENABLE_DEMO_AUTH = true;
    const owner = person(), other = person();
    const order = orderOf(owner);
    await press(other, `pay_demo_${order.id}`);
    assert.equal(getOrder(order.id)!.status, 'pending');
    await press(owner, `pay_demo_${order.id}`);
    assert.equal(getOrder(order.id)!.status, 'completed');
  });

  test("kirish: qisqa start_code, tugmalar 64 baytdan oshmaydi, tasdiq bir marta sessiya beradi", async () => {
    const u = person();
    const t = createAuthToken();
    assert.ok(`login_${t.start_code}`.length <= 64);
    assert.notEqual(t.start_code, t.token);
    await write(u, `/start login_${t.start_code}`);
    const kb = calls.find((c) => c.method === 'sendMessage')!.body.reply_markup;
    const buttons = (typeof kb === 'string' ? JSON.parse(kb) : kb).inline_keyboard.flat();
    assert.deepEqual(buttons.map((b: any) => b.text), ['Ha, bu men', "Yo'q"]);
    for (const b of buttons) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
    assert.equal(getAuthTokenByStartCode(t.start_code)!.status, 'pending', "havolani ochishning o'zi tasdiq emas");
    await press(u, buttons[0].callback_data);
    assert.equal(getAuthTokenByStartCode(t.start_code)!.status, 'authorized');
    assert.equal(pollAuthToken(t.token, t.secret).state, 'authorized');
    assert.notEqual(pollAuthToken(t.token, t.secret).state, 'authorized', 'ikkinchi marta sessiya berilmaydi');
  });

  test("kirish: \"Yo'q\" bosilsa keyin tasdiqlab bo'lmaydi", async () => {
    const u = person();
    const t = createAuthToken();
    await press(u, `auth_reject_${t.start_code}`);
    await press(u, `auth_confirm_${t.start_code}`);
    assert.notEqual(getAuthTokenByStartCode(t.start_code)?.status, 'authorized');
  });

  test("/start q_<id>: yopiq test nomi begonaga ko'rinmaydi, egasiga ko'rinadi", async () => {
    const owner = person(), other = person();
    for (const u of [owner, other]) upsertUser({ id: String(u.id), first_name: u.first_name, role: 'student' });
    const quiz = createQuiz({ id: `priv_${owner.id}`, user_id: String(owner.id), title: 'Maxfiy nazorat ishi', source_type: 'manual', visibility: 'private', status: 'published', total_questions: 2 } as any, qs(2) as any);
    const id = quiz.id;
    await write(other, `/start q_${id}`);
    assert.doesNotMatch(text(), /Maxfiy nazorat/);
    calls = [];
    await write(owner, `/start q_${id}`);
    assert.match(text(), /Maxfiy nazorat/);
  });
});

describe('M11 — HTTP: chek, tasdiqlash, urinish, kutubxona', () => {
  let srv: TestServer;
  let A: ReturnType<typeof api>, B: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>;
  let aU: { uid: string; token: string }, bU: { uid: string; token: string };
  let adminToken = '';

  before(async () => {
    srv = await startTestServer({ MANUAL_PAYMENT_CARD_NUMBER: '8600 1111 2222 3333', MANUAL_PAYMENT_CARD_HOLDER: 'TEST' });
    aU = await demoLogin(srv.url);
    bU = await demoLogin(srv.url);
    adminToken = (await adminLogin(srv.url)).token;
    A = api(srv.url, aU.token); B = api(srv.url, bU.token); ADMIN = api(srv.url, adminToken);
    initDatabase();
  });
  after(async () => { await srv?.stop(); });

  const upload = (token: string, orderId: string) => {
    const form = new FormData();
    form.append('proof', new Blob([PNG], { type: 'image/png' }), 'chek.png');
    return fetch(`${srv.url}/api/orders/${orderId}/proof`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  };
  const mk = async (c: ReturnType<typeof api>, title: string, n = 4, o: any = {}) => (await c('POST', '/api/quizzes', { title, questions: qs(n), visibility: 'public', ...o })).json.quiz;
  const xpOf = (uid: string) => (getDatabase().prepare('SELECT xp FROM users WHERE id = ?').get(uid) as any).xp;

  test("chek: begona yuklay olmaydi, ikkinchi chek 409; manzil faqat egasi va adminga ochiq; admin tasdiqlasa obuna ochiladi", async () => {
    const order = (await A('POST', '/api/subscriptions/order', { plan: 'start', paymentMethod: 'manual' })).json.order;
    assert.ok([403, 404].includes((await upload(bU.token, order.id)).status));
    assert.equal((await upload(aU.token, order.id)).status, 200);
    assert.equal((await upload(aU.token, order.id)).status, 409);
    const url = getOrder(order.id)!.proof_image!;
    assert.ok(!url.includes(order.id), 'fayl nomi buyurtma raqamidan taxmin qilinmasin');
    const get = (token?: string) => fetch(srv.url + url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    assert.equal((await get()).status, 401);
    assert.equal((await get(bU.token)).status, 404);
    assert.equal((await get(adminToken)).status, 200);
    const own = await get(aU.token);
    assert.equal(own.status, 200);
    assert.match(own.headers.get('cache-control') || '', /no-store/);

    assert.equal((await B('POST', `/api/admin/orders/${order.id}/approve`, {})).status, 403);
    assert.equal((await ADMIN('POST', `/api/admin/orders/${order.id}/approve`, {})).status, 200);
    assert.equal(getOrder(order.id)!.status, 'completed');
    assert.equal(getEffectiveEntitlements(aU.uid).plan, 'start');
  });

  test("GET check-login-code faqat holatni aytadi, tasdiqdan keyin ham sessiya bermaydi", async () => {
    const { authorizeAuthToken } = await import('../src/lib/db.ts');
    const start = await (await fetch(`${srv.url}/api/auth/telegram-code`, { method: 'POST' })).json() as any;
    const u = `${srv.url}/api/auth/check-login-code?token=${start.token}`;
    assert.deepEqual(Object.keys(await (await fetch(u)).json() as any).filter((k) => k !== 'success'), ['status']);
    authorizeAuthToken(start.token, { id: 555001, first_name: 'Kiruvchi' } as any);
    const r = await fetch(u);
    const body = await r.text();
    assert.match(body, /authorized/);
    assert.doesNotMatch(body, /accessToken|refresh|secret|user/i);
    assert.equal(r.headers.get('set-cookie'), null);
  });

  test("answersGiven bilan POST /api/attempts XP bermaydi; javobda question_order yo'q", async () => {
    const quiz = await mk(A, 'XP');
    const before = xpOf(bU.uid);
    for (let i = 0; i < 3; i++) {
      const r = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam', answersGiven: [0, 1, 2, 3], score: 4, total: 4 });
      assert.ok(!('question_order' in (r.json.attempt || {})));
      assert.notEqual(r.json.attempt?.status, 'completed');
    }
    assert.equal(xpOf(bU.uid), before);
  });

  test("aralashtirilgan urinish davom ettirilganda va natijada tartib o'zgarmaydi", async () => {
    const quiz = await mk(A, 'Tartib', 10);
    const run = (await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam', shuffle: true })).json;
    const shape = (list: any[]) => list.map((q) => [q.question, q.options]);
    const active = (await B('GET', `/api/attempts/active/${quiz.id}`)).json;
    assert.deepEqual(shape(active.questions), shape(run.questions));
    assert.ok(!JSON.stringify(active).includes('question_order'));
    const truth = new Map(qs(10).map((q) => [q.question, q.options[q.correctAnswer]]));
    const good = run.questions.map((q: any) => q.options.indexOf(truth.get(q.question)));
    good[0] = (good[0] + 1) % 4;
    const fin = (await B('POST', `/api/attempts/${run.attempt.id}/finish`, { answersGiven: good })).json;
    assert.equal(fin.attempt.score, 9);
    const res = (await B('GET', `/api/attempts/${run.attempt.id}`)).json;
    assert.deepEqual(shape(res.quiz.questions), shape(run.questions));
    for (const q of res.quiz.questions) assert.equal(q.options[q.correctAnswer], truth.get(q.question));
  });

  test("O'rganish rejimi: davom ettirilganda ham study bo'lib qoladi", async () => {
    const quiz = await mk(A, "O'rganish");
    const run = (await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'study' })).json;
    assert.equal(run.attempt.mode, 'study');
    await B('POST', `/api/attempts/${run.attempt.id}/answer`, { questionIndex: 0, chosenOption: 0 });
    const active = (await B('GET', `/api/attempts/active/${quiz.id}`)).json;
    assert.equal(active.attempt.mode, 'study');
    assert.equal(active.attempt.answers_given[0], 0);
  });

  test("kutubxona bo'limlari klient kutgan maydonlarni qaytaradi; papka filtri va rangi ishlaydi", async () => {
    const quiz = await mk(A, 'Kutubxona', 5);
    await ADMIN('POST', `/api/admin/quizzes/${quiz.id}/feature`, { isFeatured: true });
    const folder = (await B('POST', '/api/library/folders', { name: 'Fizika', color: '#10b981' })).json.folder;
    assert.equal(folder.color, '#10b981');
    const plain = (await B('POST', '/api/library/folders', { name: 'Boshqa', color: 'red;background:url(x)' })).json.folder;
    assert.match(plain.color || '#3b82f6', /^#[0-9a-f]{6}$/i);
    await B('POST', `/api/library/saved/${quiz.id}`, { folderId: folder.id });
    const all = (await B('GET', '/api/library/saved')).json.saved;
    assert.equal(all[0].total_questions, 5);
    assert.equal(all[0].user_id, aU.uid);
    assert.equal((await B('GET', `/api/library/saved?folder_id=${folder.id}`)).json.saved.length, 1);
    assert.equal((await B('GET', `/api/library/saved?folder_id=${plain.id}`)).json.saved.length, 0);

    const run = (await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' })).json;
    let recent = (await B('GET', '/api/library/recent')).json;
    const mine = recent.inProgress.find((a: any) => a.quiz_id === quiz.id);
    assert.equal(mine.quiz_title, 'Kutubxona');
    assert.ok(!('question_order' in mine));
    await B('POST', `/api/attempts/${run.attempt.id}/finish`, { answersGiven: [0, 1, 2, 3, 0] });
    recent = (await B('GET', '/api/library/recent')).json;
    assert.equal(recent.recentCompleted.find((a: any) => a.quiz_id === quiz.id).percentage, 100);
    const pub = (await B('GET', '/api/library/public?q=Kutubxona')).json.quizzes[0];
    assert.equal(pub.total_questions, 5);
    assert.ok(pub.author_name);
  });

  test("/api/config yuklash chegarasini serverdan beradi", async () => {
    assert.equal((await A('GET', '/api/config')).json.maxUploadMb, env.MAX_UPLOAD_MB);
  });
});

describe('M11 — sahifalar (statik)', () => {
  const page = (n: string) => fs.readFileSync(`src/pages/${n}.tsx`, 'utf8');

  test("sahifalarda test/urinish uchun localStorage zaxirasi va eski maydon nomlari yo'q", () => {
    for (const n of ['Home', 'Quiz', 'Result', 'Library', 'PublicQuiz', 'Editor']) {
      assert.doesNotMatch(page(n), /localStorage/, n);
      assert.doesNotMatch(page(n), /questions_count|creator_name|answersGiven\?\.|\bdata\.message\b/, n);
    }
  });

  test('fayl hajmi chegarasi matnda qattiq yozilmagan', () => {
    for (const n of ['Home', 'CreateQuiz']) assert.doesNotMatch(page(n), /\b\d+\s?MB\b/, n);
  });
});
