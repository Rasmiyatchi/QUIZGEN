/**
 * M11 — v5 F1: bot navbati, ommaviy xabar, tugmalar, xato matnlari, noaniq javoblar, mehmon rejimi, test ko'rinishi, SEO, va'dalar.
 * Raqamlar TZ_V5 F1 bandlariga mos. Bot Telegram tarmog'iga chiqmaydi: fetch va API chaqiruvlari tutib olinadi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, demoLogin, api, type TestServer } from './helpers/server.ts';
import { initDatabase, getDatabase, upsertUser, createQuiz, getQuiz, getBroadcastRecipients, PRICING_PLANS } from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { UpdateQueue } from '../src/bot/update-queue.ts';
import { miniAppButton, miniAppLink } from '../src/bot/buttons.ts';
import { startBroadcast, BROADCAST_PER_SECOND } from '../src/services/broadcast.ts';
import { handleBotMessage, handleCallbackQuery, handleInlineQuery } from '../src/services/telegram-bot.ts';
import { PLAN_ENTITLEMENTS } from '../src/lib/plan-defaults.ts';
import { getSession, setSession } from '../src/lib/bot-state.ts';
import { env } from '../src/lib/env.ts';
import { parseHemisQuizWithReport as parseHemisText } from '../shared/parser/hemis-parser.ts';
import { mergeDraft } from '../shared/draft.ts';
import { startParamToPath, pathToStartParam } from '../shared/start-param.ts';
import { safeNext, loginPath, resolveNext } from '../src/lib/return-to.ts';
import { injectMeta, pageMeta, robotsTxt, sitemapXml } from '../src/lib/seo.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const botInfo: any = {
  id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false,
  supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: false,
};
const realFetch = globalThis.fetch;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 4000) => { for (const t = Date.now(); !ok() && Date.now() - t < ms; ) await sleep(10); return ok(); };
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

type Call = { method: string; body: any; at: number };
let calls: Call[] = [];
let seq = 0;
let USER = 820000;
/** Fayl yuklash qanday tugashini test belgilaydi */
let download: () => Promise<Response> = async () => new Response('');
/** Telegram javobini almashtirish (429, 403) */
let reply: (method: string, body: any) => any = () => null;

function mockFetch() {
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return realFetch(url, init);
    if (u.includes('/file/bot')) return download();
    const method = u.split('/').pop()!;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ method, body, at: Date.now() });
    return new Response(JSON.stringify(reply(method, body) ?? { ok: true, result: {} }), { headers: { 'Content-Type': 'application/json' } });
  }) as any;
}

function makeBot(queue?: UpdateQueue) {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo, queue });
  bot.api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, body: payload, at: Date.now() });
    if (method === 'getFile') return { ok: true, result: { file_id: 'f1', file_path: 'docs/test.txt' } } as any;
    if (method === 'sendMessage') return { ok: true, result: { message_id: ++seq, date: 0, chat: { id: payload.chat_id, type: 'private' }, text: payload.text } } as any;
    return { ok: true, result: true } as any;
  });
  return bot;
}
const person = (id: number) => ({ id, is_bot: false, first_name: 'Talaba' });
const chatOf = (id: number, type = 'private') => ({ id, type });
const textUpd = (id: number, text: string, chat: any = chatOf(id)): any => ({
  update_id: ++seq, message: { message_id: ++seq, date: 0, chat, from: person(id), text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) },
});
const docUpd = (id: number): any => ({
  update_id: ++seq, message: { message_id: ++seq, date: 0, chat: chatOf(id), from: person(id), document: { file_id: 'f1', file_unique_id: 'u1', file_name: 'fizika.txt', file_size: 100, mime_type: 'text/plain' } },
});
const cbUpd = (id: number, data: string, chat: any = chatOf(id)): any => ({
  update_id: ++seq, callback_query: { id: `cb${++seq}`, from: person(id), chat_instance: 'x', data, message: { message_id: ++seq, date: 0, chat, text: 'x' } },
});
const textsTo = (chatId: number) => calls.filter((c) => c.method === 'sendMessage' && String(c.body.chat_id) === String(chatId)).map((c) => c.body.text as string);
const lastKeyboard = () => [...calls].reverse().find((c) => c.body?.reply_markup?.inline_keyboard)?.body.reply_markup.inline_keyboard as any[][];

const q = (n: number) => ({ question: `Savol ${n}?`, options: ['bir', 'ikki', 'uch'], correctAnswer: n % 3 });
const unsure = (n: number, reviewReason: 'none' | 'multiple' = 'none') => ({ question: `Noaniq ${n}?`, options: ['bir', 'ikki', 'uch'], correctAnswer: -1, needsReview: true, reviewReason, sourceText: `Noaniq ${n}?\nA) bir\nB) ikki\nC) uch` });
const HEMIS_CLEAR = '1. Birinchi savol?\nA) bir\nB) ikki\nJavob: A\n\n2. Ikkinchi savol?\nA) bir\nB) ikki\nJavob: B\n';
const HEMIS_MIXED = `${HEMIS_CLEAR}\n3. Belgisiz savol?\nA) bir\nB) ikki\nC) uch\n\n4. Ikki belgili savol?\n#A) bir\n#B) ikki\nC) uch\n`;

before(() => { initDatabase(); mockFetch(); });
beforeEach(() => { calls = []; USER++; reply = () => null; download = async () => new Response(HEMIS_CLEAR); });
after(() => { globalThis.fetch = realFetch; });

describe('F1.1 — navbat va ommaviy xabar', () => {
  test("chatlar parallel, bitta chat ichida tartib saqlanadi, bir vaqtda 8 tadan oshmaydi", async () => {
    const queue = new UpdateQueue();
    let now = 0, peak = 0;
    const log: string[] = [];
    for (let i = 0; i < 3; i++) for (let c = 0; c < 20; c++) {
      await queue.push(`c${c}`, async () => { peak = Math.max(peak, ++now); await sleep(i === 0 ? 15 : 2); log.push(`c${c}:${i}`); now--; });
    }
    assert.ok(await queue.close(4000));
    assert.equal(peak, 8);
    assert.equal(log.length, 60);
    for (let c = 0; c < 20; c++) assert.deepEqual(log.filter((l) => l.startsWith(`c${c}:`)), [0, 1, 2].map((i) => `c${c}:${i}`));
  });

  test("ishdagi xato navbatni to'xtatmaydi; yopilgan navbat yangi ish olmaydi", async () => {
    const errors: unknown[] = [];
    const queue = new UpdateQueue({ onError: (e) => errors.push(e) });
    let ok = false;
    await queue.push('a', async () => { throw new Error('x'); });
    await queue.push('a', async () => { ok = true; });
    assert.ok(await queue.close(1000));
    assert.equal(errors.length, 1);
    assert.ok(ok);
    await assert.rejects(queue.push('a', async () => {}));
  });

  test("bir odamning fayli yuklanayotganda boshqa chat va to'lov tasdig'i kutmaydi", async () => {
    const queue = new UpdateQueue();
    const bot = makeBot(queue);
    const slow = USER, fast = ++USER;
    let release!: () => void;
    download = () => new Promise((r) => { release = () => r(new Response(HEMIS_CLEAR)); });

    await bot.handleUpdate(docUpd(slow));
    await bot.handleUpdate(textUpd(slow, '/cancel'));
    await bot.handleUpdate(textUpd(fast, '/start'));
    assert.ok(await until(() => textsTo(fast).length > 0), "ikkinchi odam javob olishi kerak");
    assert.ok(await until(() => !!release));
    await bot.handleUpdate({ update_id: ++seq, pre_checkout_query: { id: 'pc1', from: person(slow), currency: 'UZS', total_amount: 1, invoice_payload: 'yoq' } } as any);
    assert.ok(calls.some((c) => c.method === 'answerPreCheckoutQuery'), "to'lov tasdig'i shu chatdagi faylni kutmaydi");
    assert.ok(!textsTo(slow).some((t) => /bekor/i.test(t)), "o'sha chatdagi keyingi xabar o'z navbatini kutadi");

    release();
    assert.ok(await queue.close(5000));
    const own = textsTo(slow);
    const fileAt = own.findIndex((t) => /2 ta savol/.test(t));
    assert.ok(fileAt >= 0 && own.findIndex((t) => /bekor/i.test(t)) > fileAt, own.join('\n---\n'));
  });

  test(`sekundiga ${BROADCAST_PER_SECOND} tadan oshmaydi; 429 da retry_after kutiladi; bloklaganlar belgilanadi va keyin chiqarib tashlanadi`, async () => {
    const db = getDatabase();
    const ids = Array.from({ length: 30 }, (_, i) => String(830000 + i));
    for (const id of ids) upsertUser({ id, first_name: 'Oluvchi', role: 'student' });
    db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(ids[0]);
    const expected = getBroadcastRecipients('all');
    assert.ok(!expected.includes(ids[0]), 'bloklangan hisobga xabar bormaydi');

    let limitedAt = 0;
    reply = (_m, body) => {
      if (String(body.chat_id) === ids[1]) return { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' };
      if (String(body.chat_id) === ids[5] && !limitedAt) { limitedAt = Date.now(); return { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } }; }
      return null;
    };
    const started = Date.now();
    const b = startBroadcast({ adminId: '1', message: 'Salom <b>hammaga</b>', botToken: TOKEN });
    assert.ok(b.ok);
    assert.ok(Date.now() - started < 500, 'fonda ishlaydi, chaqiruvchi kutmaydi');
    const second = startBroadcast({ adminId: '1', message: 'ikkinchi', botToken: TOKEN });
    assert.ok(second.ok === false && second.code === 'BUSY');
    const r = await b.done;

    assert.deepEqual({ total: r.total, sent: r.sent, blocked: r.blocked, failed: r.failed, status: r.status }, { total: expected.length, sent: expected.length - 1, blocked: 1, failed: 0, status: 'completed' });
    const sent = calls.filter((c) => c.method === 'sendMessage');
    assert.equal(sent.filter((c) => String(c.body.chat_id) === ids[5]).length, 2, '429 dan keyin qayta yuboriladi');
    assert.equal(sent[0].body.text, 'Salom &lt;b&gt;hammaga&lt;/b&gt;');
    // Bir sekundlik har qanday oyna
    for (const c of sent) assert.ok(sent.filter((x) => x.at >= c.at && x.at < c.at + 1000).length <= BROADCAST_PER_SECOND + 1);
    // 429 paytida yo'lda bo'lganlaridan boshqa hech narsa ketmaydi
    const during = sent.filter((c) => c.at > limitedAt + 100 && c.at < limitedAt + 950);
    assert.equal(during.length, 0, `kutish paytida ${during.length} ta xabar ketdi`);

    assert.ok(!getBroadcastRecipients('all').includes(ids[1]));
    const row: any = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(b.broadcast.id);
    assert.deepEqual([row.status, row.sent_count, row.failed_count], ['completed', expected.length - 1, 1]);
    // Botga qaytib yozdi: belgi olinadi
    await makeBot().handleUpdate(textUpd(Number(ids[1]), '/start'));
    assert.ok(getBroadcastRecipients('all').includes(ids[1]));
  });

  test('/broadcast: admin darhol javob oladi, oddiy foydalanuvchi yubora olmaydi', async () => {
    const savedAdmins = env.ADMIN_TELEGRAM_IDS;
    env.ADMIN_TELEGRAM_IDS = [String(USER)];
    upsertUser({ id: String(USER), first_name: 'Admin', role: 'admin' });
    let hold!: () => void;
    const gate = new Promise<void>((r) => { hold = r; });
    const inner = globalThis.fetch;
    globalThis.fetch = (async (u: any, i: any) => { if (String(i?.body).includes('Yangilik')) await gate; return inner(u, i); }) as any;
    try {
      const msg = (id: number, text: string) => handleBotMessage(TOKEN, APP, { chat: chatOf(id), from: person(id), text });
      await msg(USER, '/broadcast Yangilik');
      assert.match(textsTo(USER).join(), /Yuborish boshlandi/);
      hold();
      assert.ok(await until(() => textsTo(USER).some((t) => /Xabarnoma yuborildi/.test(t)), 8000));
      calls = [];
      const stranger = ++USER;
      await msg(stranger, '/broadcast Spam');
      assert.ok(!calls.some((c) => c.body?.text === 'Spam'));
      assert.ok(!textsTo(stranger).some((t) => /Yuborish boshlandi/.test(t)));
    } finally {
      globalThis.fetch = inner;
      env.ADMIN_TELEGRAM_IDS = savedAdmins;
    }
  });
});

describe("F1.2 — 8 belgili so'z", () => {
  test("8 harfli so'z kirish kodi deb olinmaydi: boshqa so'zlar bilan bir xil javob", async () => {
    const bot = makeBot();
    const answer = async (word: string) => { calls = []; await bot.handleUpdate(textUpd(++USER, word)); return textsTo(USER).join('\n').split(word).join('*'); };
    const usual = await answer('Samarqand');
    assert.ok(usual.length > 0);
    for (const word of ['Toshkent', 'ASSALOMU', 'TEST2024']) {
      const a = await answer(word);
      assert.equal(a, usual, word);
      assert.doesNotMatch(a, /kirish kodi|kod topilmadi/i);
    }
    assert.doesNotMatch(read('src/services/telegram-bot.ts'), /\[A-Z0-9\]\{8\}/);
  });
});

describe('F1.3 — Mini App tugmasi', () => {
  test("shaxsiy chatda web_app, guruh va inline'da t.me havolasi, HTTPS bo'lmasa oddiy url, localhost'da tugma yo'q", () => {
    const b = (p: string, type: any, appUrl = APP) => miniAppButton(p, type, { text: 'T', appUrl, botUsername: 'qbot' }) as any;
    assert.deepEqual(b('/quiz/abc123', 'private'), { text: 'T', web_app: { url: `${APP}/quiz/abc123` } });
    for (const type of ['group', 'supergroup', 'channel', 'inline', undefined]) {
      assert.deepEqual(b('/quiz/abc123', type), { text: 'T', url: 'https://t.me/qbot?startapp=quiz_abc123' }, String(type));
    }
    assert.deepEqual(b('/pricing', 'group'), { text: 'T', url: `${APP}/pricing` }, 'startapp bilan ochilmaydigan sahifa');
    assert.deepEqual(b('/quiz/abc123', 'private', 'http://quiz.test'), { text: 'T', url: 'http://quiz.test/quiz/abc123' });
    assert.equal(b('/quiz/abc123', 'private', 'http://localhost:3000'), null);

    const saved = env.TELEGRAM_MINI_APP_NAME;
    env.TELEGRAM_MINI_APP_NAME = 'app';
    try { assert.equal(miniAppLink('/q/fizika-1', 'qbot'), 'https://t.me/qbot/app?startapp=fizika-1'); } finally { env.TELEGRAM_MINI_APP_NAME = saved; }
  });

  test("startapp qiymati o'sha sahifani ochadi, noto'g'risi hech qayerga olib bormaydi", () => {
    for (const p of ['/q/fizika-1', '/q/quiz_abc', '/quiz/abc-123', '/create?review=abc-123']) assert.equal(startParamToPath(pathToStartParam(p)), p);
    assert.equal(startParamToPath('q_fizika-1'), '/q/fizika-1');
    for (const bad of ['', null, undefined, '//evil.test', 'a b', 'x'.repeat(200)]) assert.equal(startParamToPath(bad), null, String(bad));
  });

  test("test kartasi guruhda va inline natijada web_app ishlatmaydi", async () => {
    upsertUser({ id: String(USER), first_name: 'Talaba', role: 'student' });
    const quiz = createQuiz({ title: 'Guruh testi', user_id: String(USER), visibility: 'public' } as any, [q(1)] as any);
    const bot = makeBot();
    await bot.handleUpdate(cbUpd(USER, `q:hide:${quiz.id}`));
    assert.match(JSON.stringify(lastKeyboard()), /web_app/);
    calls = [];
    await bot.handleUpdate(cbUpd(USER, `q:pub:${quiz.id}`, { id: -100500, type: 'supergroup', title: 'Guruh' }));
    const group = JSON.stringify(lastKeyboard());
    assert.doesNotMatch(group, /web_app/);
    assert.ok(group.includes(`startapp=quiz_${quiz.id}`), group);

    await handleInlineQuery(TOKEN, APP, { id: 'i1', query: 'Guruh testi' });
    const inline = JSON.stringify(calls.find((c) => c.method === 'answerInlineQuery')!.body.results);
    assert.ok(inline.includes(`startapp=quiz_${quiz.id}`), inline);
    assert.doesNotMatch(inline, /web_app/);
  });
});

describe("F1.4 — to'lov tugmalari", () => {
  const press = (data: string) => handleCallbackQuery(TOKEN, APP, { id: `cb${++seq}`, from: person(USER), data, message: { chat: chatOf(USER), message_id: 1 } });
  const orders = () => (getDatabase().prepare('SELECT COUNT(*) n FROM orders WHERE user_id = ?').get(String(USER)) as any).n;
  const KEYS = ['CLICK_SERVICE_ID', 'CLICK_MERCHANT_ID', 'CLICK_SECRET_KEY', 'PAYME_MERCHANT_ID', 'PAYME_KEY', 'TELEGRAM_PAYMENT_TOKEN', 'MANUAL_PAYMENT_CARD', 'MANUAL_PAYMENT_CARD_NUMBER', 'isDev', 'ENABLE_DEMO_AUTH'];
  const saved: any = {};
  const e = env as any;
  before(() => { for (const k of KEYS) { saved[k] = e[k]; e[k] = typeof e[k] === 'boolean' ? false : ''; } });
  after(() => { for (const k of KEYS) e[k] = saved[k]; });
  beforeEach(() => { upsertUser({ id: String(USER), first_name: 'Talaba', role: 'student' }); });

  test("hech bir usul sozlanmagan: buyurtma ochilmaydi, sabab aytiladi", async () => {
    await press('buy_plan_pro');
    assert.equal(orders(), 0);
    assert.match(calls.find((c) => c.method === 'answerCallbackQuery')!.body.text, /to'lov usuli/);
    assert.equal(calls.filter((c) => c.method === 'sendMessage').length, 0);
  });

  test("faqat sozlangan usul ko'rinadi, havolada haqiqiy raqamlar", async () => {
    Object.assign(e, { CLICK_SERVICE_ID: '771', CLICK_MERCHANT_ID: '882', CLICK_SECRET_KEY: 's' });
    try {
      await press('buy_plan_pro');
      assert.equal(orders(), 1);
      const kb = JSON.stringify(lastKeyboard());
      assert.match(kb, /service_id=771/);
      assert.match(kb, /merchant_id=882/);
      assert.doesNotMatch(kb, /payme|manual_pay_|pay_tg_|pay_demo_/i);
    } finally { Object.assign(e, { CLICK_SERVICE_ID: '', CLICK_MERCHANT_ID: '', CLICK_SECRET_KEY: '' }); }
    for (const f of ['src/services/telegram-bot.ts', 'src/services/payments/click.ts', 'src/services/payments/payme.ts', 'src/lib/env.ts', 'server.ts']) {
      assert.doesNotMatch(read(f), /['"](?:12345|67890|payme_merchant)['"]/, f);
    }
  });
});

describe('F1.5 — xato matni', () => {
  test("fayl yuklanmasa xom xato (manzil, token) odamga chiqmaydi", async () => {
    download = async () => { throw new Error(`request to https://api.telegram.org/file/bot${TOKEN}/docs failed, reason: ECONNRESET`); };
    await makeBot().handleUpdate(docUpd(USER));
    const t = textsTo(USER).join('\n');
    assert.match(t, /Faylni o'qib bo'lmadi/);
    assert.doesNotMatch(t, /ECONNRESET|api\.telegram|AAEh|Error/);
  });

  test("kutilmagan xatoda ham sodda gap keladi", async () => {
    // Buzilgan holat: poll yig'ish bosqichida ro'yxat yo'q, kod TypeError beradi
    setSession(USER, 'poll_collect', {});
    await makeBot().handleUpdate(cbUpd(USER, 'w:poll:done'));
    const t = textsTo(USER).join('\n');
    assert.match(t, /Nimadir xato ketdi/);
    assert.doesNotMatch(t, /undefined|TypeError|Cannot|reading/);
  });
});

describe('F1.6 — javobi noaniq savollar', () => {
  test("parser taxmin qilmaydi: belgisiz savol, ikki belgi, ikki xil Javob qatori", () => {
    const r = (t: string) => parseHemisText(t).questions.map((x: any) => [x.correctAnswer, x.needsReview ? x.reviewReason : null]);
    assert.deepEqual(r(HEMIS_MIXED), [[0, null], [1, null], [-1, 'none'], [-1, 'multiple']]);
    assert.deepEqual(r('++++\nBelgisiz?\n====\nbir\n====\nikki\n++++\nIkki belgi?\n====\n#bir\n====\n#ikki\n++++\nAniq?\n====\nbir\n====\n#ikki'), [[-1, 'none'], [-1, 'multiple'], [1, null]]);
    assert.deepEqual(r('1. Ikki javob?\nA) bir\nB) ikki\nC) uch\nJavob: A, C'), [[-1, 'multiple']]);
    const [, , third] = parseHemisText(HEMIS_MIXED).questions as any[];
    assert.match(third.sourceText, /Belgisiz savol/);
  });

  test("bot: noaniq savol saqlanadi, chatda yechishga kirmaydi, egasiga belgilash tugmasi chiqadi", async () => {
    download = async () => new Response(HEMIS_MIXED);
    const bot = makeBot();
    await bot.handleUpdate(docUpd(USER));
    assert.match(textsTo(USER).at(-1)!, /2 ta savol[\s\S]*2 ta savolda to'g'ri javob aniqlanmadi/);
    assert.equal(getSession(USER).data.questions.length, 4);
    await bot.handleUpdate(cbUpd(USER, 'w:name:auto'));
    await bot.handleUpdate(cbUpd(USER, 'w:cat:0'));
    await bot.handleUpdate(cbUpd(USER, 'w:time:0'));
    await bot.handleUpdate(cbUpd(USER, 'w:vis:unlisted'));
    await bot.handleUpdate(cbUpd(USER, 'w:pub'));
    const row: any = getDatabase().prepare('SELECT id FROM quizzes WHERE user_id = ?').get(String(USER));
    const quiz = getQuiz(row.id)!;
    assert.equal(quiz.total_questions, 2);
    assert.equal(quiz.review_count, 2);
    assert.equal(quiz.questions!.length, 2);
    assert.ok(JSON.stringify(lastKeyboard()).includes(`/create?review=${quiz.id}`));
  });

  test("mergeDraft savollarni fayldagi o'rniga qaytaradi", () => {
    const merged = mergeDraft([q(1), q(3)], [{ ...unsure(9), position: 3 }, { ...unsure(2), position: 1 }]);
    assert.deepEqual(merged.map((x) => x.question), ['Savol 1?', 'Noaniq 2?', 'Savol 3?', 'Noaniq 9?']);
  });
});

describe("F1.6–F1.9 — HTTP: noaniq javob, mehmon, ko'rinish, SEO", () => {
  let srv: TestServer;
  let OWNER: ReturnType<typeof api>, OTHER: ReturnType<typeof api>, GUEST: ReturnType<typeof api>;
  before(async () => {
    srv = await startTestServer();
    OWNER = api(srv.url, (await demoLogin(srv.url)).token);
    OTHER = api(srv.url, (await demoLogin(srv.url)).token);
    GUEST = api(srv.url);
  });
  after(async () => { await srv?.stop(); });

  test("noaniq savol egasi belgilamaguncha urinishga kirmaydi; bepul tarifda ham belgilanadi; faqat egasi", async () => {
    const made = await OWNER('POST', '/api/quizzes', { title: 'Noaniq test', questions: [q(1), unsure(1), unsure(2, 'multiple')] });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    const quiz = made.json.quiz;
    assert.equal(quiz.total_questions, 1);
    assert.equal(quiz.review_count, 2);

    const asked = async () => {
      const r = await OWNER('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
      assert.ok(r.status < 300, JSON.stringify(r.json));
      return JSON.stringify(r.json);
    };
    assert.doesNotMatch(await asked(), /Noaniq \d/);

    assert.equal((await GUEST('GET', `/api/quizzes/${quiz.id}/review`)).status, 401);
    assert.equal((await OTHER('GET', `/api/quizzes/${quiz.id}/review`)).status, 403);
    const list = await OWNER('GET', `/api/quizzes/${quiz.id}/review`);
    assert.deepEqual(list.json.questions.map((x: any) => [x.question, x.reviewReason]), [['Noaniq 1?', 'none'], ['Noaniq 2?', 'multiple']]);
    assert.match(list.json.questions[0].sourceText, /B\) ikki/);

    const url = `/api/quizzes/${quiz.id}/questions/${list.json.questions[0].id}/answer`;
    assert.equal((await GUEST('PATCH', url, { correctAnswer: 1 })).status, 401);
    assert.equal((await OTHER('PATCH', url, { correctAnswer: 1 })).status, 403);
    for (const bad of [{ correctAnswer: 5 }, { correctAnswer: -1 }, { correctAnswer: 'A' }, {}]) assert.equal((await OWNER('PATCH', url, bad)).status, 400, JSON.stringify(bad));
    const ok = await OWNER('PATCH', url, { correctAnswer: 1 });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.json.remaining, ok.json.total_questions], [1, 2]);

    // Aniq savolni bu yo'l bilan o'zgartirib bo'lmaydi: bu pullik muharrirning ishi
    const clearId = (getDatabase().prepare('SELECT id FROM questions WHERE quiz_id = ? AND review_reason IS NULL').get(quiz.id) as any)?.id;
    if (process.env.DATA_DIR) assert.ok(clearId);
    if (clearId) assert.equal((await OWNER('PATCH', `/api/quizzes/${quiz.id}/questions/${clearId}/answer`, { correctAnswer: 0 })).status, 404);

    // Noaniq savollar soni begonaga ko'rinmaydi
    const seen = await OTHER('GET', `/api/quizzes/${quiz.id}`);
    assert.equal(seen.status, 200);
    assert.doesNotMatch(JSON.stringify(seen.json), /review_count|Noaniq 2/);
  });

  test("belgilangan savol urinishda chiqadi va ball to'g'ri hisoblanadi", async () => {
    const { json } = await OWNER('POST', '/api/quizzes', { title: 'Hammasi noaniq', questions: [unsure(1)] });
    assert.equal(json.quiz.total_questions, 0);
    assert.ok((await OWNER('POST', '/api/attempts', { quizId: json.quiz.id, mode: 'exam' })).status >= 400, "savolsiz test boshlanmaydi");
    const id = (await OWNER('GET', `/api/quizzes/${json.quiz.id}/review`)).json.questions[0].id;
    await OWNER('PATCH', `/api/quizzes/${json.quiz.id}/questions/${id}/answer`, { correctAnswer: 2 });
    const started = await OWNER('POST', '/api/attempts', { quizId: json.quiz.id, mode: 'exam' });
    assert.ok(started.status < 300);
    assert.match(JSON.stringify(started.json), /Noaniq 1\?/);
    assert.doesNotMatch(JSON.stringify(started.json), /correctAnswer/);
    const right = started.json.questions[0].options.indexOf('uch');
    const fin = await OWNER('POST', `/api/attempts/${started.json.attempt.id}/finish`, { answersGiven: [right] });
    assert.deepEqual([fin.json.attempt.score, fin.json.attempt.total], [1, 1]);
  });

  test("/api/drafts/text noaniq savollarni alohida beradi", async () => {
    const r = await OWNER('POST', '/api/drafts/text', { text: HEMIS_MIXED });
    assert.equal(r.status, 200);
    assert.equal(r.json.questions.length, 2);
    assert.deepEqual(r.json.review.map((x: any) => [x.position, x.correctAnswer, x.reviewReason]), [[2, -1, 'none'], [3, -1, 'multiple']]);
  });

  test("mehmon: kutubxona, tariflar va kategoriyalar ochiq; yechish, saqlash va to'lash kirishni so'raydi", async () => {
    for (const p of ['/api/library/public', '/api/pricing/plans', '/api/categories']) assert.equal((await GUEST('GET', p)).status, 200, p);
    const quiz = (await OWNER('POST', '/api/quizzes', { title: 'Mehmonga', questions: [q(1)], visibility: 'public' })).json.quiz;
    assert.equal((await GUEST('GET', `/api/quizzes/${quiz.id}`)).status, 200);
    assert.equal((await GUEST('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' })).status, 401);
    assert.equal((await GUEST('POST', `/api/library/saved/${quiz.id}`, {})).status, 401);
    assert.equal((await GUEST('POST', '/api/subscriptions/order', { plan: 'pro' })).status, 401);
  });

  test("yangi test har uch yo'lda havola orqali; kutubxonaga faqat egasi qo'shganda chiqadi", async () => {
    const title = `Ko'rinish ${Date.now()}`;
    const inLibrary = async () => JSON.stringify((await GUEST('GET', `/api/library/public?q=${encodeURIComponent(title)}`)).json).includes(title);
    const a = (await OWNER('POST', '/api/quizzes', { title, questions: [q(1)] })).json.quiz;
    const b = (await OWNER('POST', '/api/quizzes/from-text', { title, text: HEMIS_CLEAR })).json.quiz;
    const fd = new FormData();
    fd.append('file', new Blob([HEMIS_CLEAR], { type: 'text/plain' }), 'fizika.txt');
    fd.append('title', title);
    const token = (await demoLogin(srv.url)).token;
    const up: any = await (await realFetch(`${srv.url}/api/quizzes/from-file`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd })).json();
    for (const quiz of [a, b, up.quiz]) {
      assert.equal(quiz.visibility, 'unlisted', JSON.stringify(quiz));
      assert.equal((await GUEST('GET', `/api/quizzes/${quiz.id}`)).status, 200, 'havola bilan ochiladi');
    }
    assert.equal(await inLibrary(), false);
    assert.equal((await OTHER('PATCH', `/api/quizzes/${a.id}/settings`, { visibility: 'public' })).status, 403);
    assert.equal((await OWNER('PATCH', `/api/quizzes/${a.id}/settings`, { visibility: 'public' })).status, 200);
    assert.equal(await inLibrary(), true);
  });

  test('robots.txt va sitemap.xml: kutubxonadagi test bor, havola orqali ochiladigani yo\'q', async () => {
    const pub = (await OWNER('POST', '/api/quizzes', { title: 'Sitemap ochiq', questions: [q(1)], visibility: 'public' })).json.quiz;
    const link = (await OWNER('POST', '/api/quizzes', { title: 'Sitemap havola', questions: [q(1)] })).json.quiz;
    const robots = await realFetch(`${srv.url}/robots.txt`);
    assert.match(robots.headers.get('content-type')!, /text\/plain/);
    assert.match(await robots.text(), /Disallow: \/api\/[\s\S]*Sitemap: http.*\/sitemap\.xml/);
    const map = await realFetch(`${srv.url}/sitemap.xml`);
    assert.match(map.headers.get('content-type')!, /xml/);
    const xml = await map.text();
    assert.ok(xml.includes(`/q/${pub.slug || pub.id}<`));
    assert.ok(xml.includes('/library<'));
    assert.ok(!xml.includes(link.slug || link.id));
  });
});

describe('F1.7 — mehmon: sahifalar va qaytish manzili', () => {
  test("/library va /pricing ProtectedRoute ichida emas, qolganlari himoyada", () => {
    const app = read('src/App.tsx');
    const route = (p: string) => app.split('\n').find((l) => l.includes(`path="${p}"`)) || '';
    for (const p of ['/library', '/pricing']) { assert.ok(route(p)); assert.doesNotMatch(route(p), /ProtectedRoute/, p); }
    for (const p of ['/create', '/profile', '/history']) assert.match(route(p), /ProtectedRoute/, p);
  });

  test("kirgandan keyin o'sha joyga qaytadi; boshqa saytga olib chiqmaydi", () => {
    assert.equal(loginPath('/pricing?plan=pro'), '/login?next=%2Fpricing%3Fplan%3Dpro');
    assert.equal(resolveNext('?next=%2Fpricing%3Fplan%3Dpro', ''), '/pricing?plan=pro');
    assert.equal(resolveNext('', '#tg?id=1'), '/pricing?plan=pro', 'Telegram vidjetidan qaytganda manzil saqlanadi');
    assert.equal(resolveNext('', ''), '/');
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', 'javascript:alert(1)', '/login', '/login?next=/x', '/a\nb', '']) assert.equal(safeNext(bad), null, bad);
  });
});

describe('F1.9 — havola ko\'rinishi', () => {
  const html = () => read('index.html');
  const make = (title: string, visibility: string) => {
    upsertUser({ id: String(USER), first_name: 'Muallif', role: 'student' });
    return createQuiz({ title, user_id: String(USER), visibility } as any, [q(1), q(2)] as any);
  };

  test("test nomi escape qilinadi, sarlavha va OG teglari joylanadi", () => {
    const quiz = make('</title><script>alert("x")</script> $& & fizika', 'public');
    const out = injectMeta(html(), `/q/${quiz.slug || quiz.id}`);
    assert.doesNotMatch(out, /<script>alert/);
    assert.match(out, /<title>&lt;\/title&gt;&lt;script&gt;/);
    assert.ok(out.includes('$&amp; &amp; fizika'));
    for (const tag of ['"og:title"', '"og:description"', '"og:image"', '"og:url"', 'name="description"', 'rel="canonical"']) assert.equal(out.split(tag).length - 1, 1, tag);
    assert.equal(out.match(/<title>/g)!.length, 1);
    assert.match(out, /<div id="root">/);
  });

  test("havola orqali test qidiruvga chiqmaydi, yopiq testning nomi ko'rinmaydi, kutubxona sarlavhasi o'ziniki", () => {
    const link = make('Havolali test', 'unlisted');
    const hidden = make('Maxfiy test', 'private');
    const linkHtml = injectMeta(html(), `/q/${link.slug || link.id}`);
    assert.match(linkHtml, /Havolali test/);
    assert.match(linkHtml, /noindex/);
    assert.doesNotMatch(injectMeta(html(), `/q/${hidden.slug || hidden.id}`), /Maxfiy test/);
    assert.match(pageMeta('/library').title, /kutubxona/i);
    assert.equal(pageMeta('/library/').canonical, '/library');
  });

  test("manzil faqat sozlamadan; OG rasm 1200×630", () => {
    assert.match(robotsTxt('https://quiz.test/'), /Sitemap: https:\/\/quiz\.test\/sitemap\.xml/);
    assert.match(sitemapXml('https://quiz.test'), /<loc>https:\/\/quiz\.test\/library<\/loc>/);
    const png = fs.readFileSync(path.join(process.cwd(), 'public/og.png'));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  });
});

describe("F1.10 — va'dalar, narx va limit bitta manbadan", () => {
  const files = (dir: string): string[] => fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : /\.(tsx?|html)$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  /** Izohlar tekshirilmaydi: ular foydalanuvchiga chiqmaydi */
  const visible = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

  test("matnlarda \"cheksiz\", \"100%\", \"mutlaqo\", \"kafolat\" yo'q", () => {
    for (const f of [...files('src'), ...files('shared'), 'index.html', 'server.ts']) {
      const bad = visible(f).match(/.{0,30}(?:cheksiz|mutlaq|kafolat|безлимит|(?<![\w\[(:.-]\s?)100%\s*(?:bepul|xavfsiz|himoya|tayyor|miqdor|kafolat)).{0,30}/i);
      assert.equal(bad, null, `${f}: ${bad?.[0]}`);
    }
  });

  test("sahifalarda narx yozilmagan: tarif jadvalidan keladi", () => {
    const prices = Object.values(PRICING_PLANS).map((p) => String(p.price)).filter((p) => p !== '0');
    assert.ok(prices.length >= 3);
    for (const f of [...files('src/pages'), ...files('src/components'), 'src/services/telegram-bot.ts', 'src/bot/index.ts']) {
      const flat = visible(f).replace(/(\d)[\s,. ](?=\d{3}\b)/g, '$1');
      for (const p of prices) assert.ok(!new RegExp(`(?<!\\d)${p}(?!\\d)`).test(flat), `${f}: ${p}`);
    }
  });

  test("tarif jadvalidagi AI limiti entitlements.ts bilan bir xil", () => {
    for (const id of ['start', 'pro', 'master'] as const) {
      const limit = PLAN_ENTITLEMENTS[id].ai_daily_limit;
      assert.ok(limit < 1000, id);
      const plan: any = PRICING_PLANS[id];
      if ('dailyAiLimit' in plan) assert.equal(plan.dailyAiLimit, limit, id);
      assert.ok(plan.features.some((x: string) => x.includes(String(limit))), `${id}: ${plan.features.join(' | ')}`);
    }
  });

  test("pul qaytarish sharti hamma joyda bir xil: texnik nosozlik, 7 kun", () => {
    for (const f of ['src/pages/legal/Refund.tsx', 'src/pages/Landing.tsx', 'src/pages/Pricing.tsx']) {
      assert.match(read(f), /texnik nosozlik/i, f);
      assert.match(read(f), /7 (?:\(yetti\) )?(?:kalendar )?kun/i, f);
    }
  });
});
