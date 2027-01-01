/**
 * M32 — v6/F9.3: majburiy obuna. Telegram chaqiruvlari tutib olinadi, tarmoqqa chiqilmaydi.
 *
 * Kanaldagi holat `members` da turadi: odam "a'zo bo'ladi" degani shu yerga yozish degani.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { createPromoCode, createQuiz, getAuditLogs, getDatabase, getUserQuizzes, initDatabase, upsertUser } from '../src/lib/db.ts';
import { activateSubscription } from '../src/lib/entitlements.ts';
import { createBot, MENU } from '../src/bot/index.ts';
import { env } from '../src/lib/env.ts';
import { track, usageReport } from '../src/lib/events.ts';
import { openRoom } from '../src/lib/rooms.ts';
import { closeGateAsks, findChat, forgetGate, gateFor, gateForAdmin, heldFiles, patchChat, removeChat, saveChat, saveGate } from '../src/services/gate.ts';
import { GATE_MAX, gateTitle, type GateWhen } from '../shared/gate.ts';
import { addDays, tashkentDay } from '../shared/tashkent.ts';
import { adminLogin, api, startTestServer, type TestServer } from './helpers/server.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const BOT_ID = 123456789;
const APP = 'https://app.test';
const HOUR = 3_600_000;
const realFetch = globalThis.fetch;
// GitHub'da hamma fayl bitta bazada yuradi: raqamlar boshqa fayllarnikiga tushmasin
let USER = 840000;
const ADMIN = 849001;

const NEWS = { chatId: '-1008400001', title: 'QuizGen <yangiliklar>', url: 'https://t.me/qg_news', kind: 'channel' as const };
const CLUB = { chatId: '-1008400002', title: 'Talabalar klubi', url: 'https://t.me/+AbCdEf123456', kind: 'group' as const };

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][] }
let chat: Shown[] = [];
let calls: { method: string; body: any }[] = [];
let seq = 7000;
/** "kanal:odam" -> holati. Yozilmagan bo'lsa: odam `left`, bot `administrator` */
let members = new Map<string, any>();
let chats: Record<string, any> = {};
let refuse: (method: string, body: any) => { error_code: number; description: string } | 'uzildi' | null = () => null;
const TWO = '1. Birinchi savol?\nA) bir\nB) ikki\nJavob: A\n\n2. Ikkinchi savol?\nA) bir\nB) ikki\nJavob: B\n';
/** Bot API fayl raqami -> fayl matni */
let files: Record<string, string> = {};

function telegram(method: string, body: any): any {
  calls.push({ method, body });
  const error = refuse(method, body);
  if (error === 'uzildi') throw new TypeError('fetch failed');
  if (error) return { ok: false, ...error };
  const keyboard = body.reply_markup?.inline_keyboard || [];
  switch (method) {
    case 'getChatMember': {
      const state = members.get(`${body.chat_id}:${body.user_id}`) ?? (body.user_id === BOT_ID ? 'administrator' : 'left');
      return { ok: true, result: { user: { id: body.user_id }, ...(typeof state === 'string' ? { status: state } : state) } };
    }
    case 'getChat': return chats[body.chat_id] ? { ok: true, result: chats[body.chat_id] } : { ok: false, error_code: 400, description: 'Bad Request: chat not found' };
    case 'getFile': return { ok: true, result: { file_id: body.file_id, file_path: `docs/${body.file_id}` } };
    case 'sendMessage': {
      const m = { id: ++seq, chat: Number(body.chat_id), text: body.text || '', keyboard };
      chat.push(m);
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
    }
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
      Object.assign(m, { text: body.text, keyboard });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
    }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo: { id: BOT_ID, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: true } as any });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
type Bot = ReturnType<typeof makeBot>;
const seen = (id = USER) => chat.filter((m) => m.chat === id);
const last = (id = USER) => seen(id).at(-1)!;
const labels = (m: Shown) => m.keyboard.flat().map((b: any) => b.text);
const button = (m: Shown, label: string) => {
  const b = m.keyboard.flat().find((x: any) => x.text === label);
  assert.ok(b, `"${label}" yo'q: ${m.text} [${labels(m).join(' | ')}]`);
  return b;
};
const send = (bot: Bot, id: number, message: any) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: { id, type: 'private' }, from: { id, is_bot: false, first_name: 'Sardor' }, ...message, ...(message.text?.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: message.text.split(' ')[0].length }] } : {}) },
} as any);
const say = (bot: Bot, text: string, id = USER) => send(bot, id, { text });
const sendFile = (bot: Bot, name: string, id = USER) => {
  files[name] ??= TWO;
  return send(bot, id, { document: { file_id: name, file_unique_id: `u-${name}`, file_name: name, file_size: 100, mime_type: 'text/plain' } });
};
const pressData = (bot: Bot, data: string, message_id: number, id = USER) => bot.handleUpdate({
  update_id: ++seq, callback_query: { id: `cb${seq}`, from: { id, is_bot: false, first_name: 'Sardor' }, chat_instance: 'x', data, message: { message_id, date: 0, chat: { id, type: 'private' }, text: 'x' } },
} as any);
const press = (bot: Bot, m: Shown, label: string) => pressData(bot, button(m, label).callback_data, m.id, m.chat);

const JOINED = "A'zo bo'ldim";
const isGate = (m?: Shown) => Boolean(m && labels(m).includes(JOINED));
const join = (c: { chatId: string }, id = USER, state: any = 'member') => members.set(`${c.chatId}:${id}`, state);
/** Telegram'dan shu odam haqida necha marta so'ralgani */
const asks = (id = USER) => calls.filter((c) => c.method === 'getChatMember' && c.body.user_id === id).length;
const allAsks = () => calls.filter((c) => c.method === 'getChatMember').length;
const toasts = () => calls.filter((c) => c.method === 'answerCallbackQuery' && c.body.text).map((c) => c.body.text);
const named = (name: string, id = USER) => (getDatabase().prepare('SELECT COUNT(*) AS n FROM events WHERE name = ? AND user_id = ?').get(name, String(id)) as any).n;
const titles = (id = USER) => getUserQuizzes(String(id)).map((q) => q.title).sort();
const student = (id = USER) => { upsertUser({ id: String(id), first_name: 'Sardor', role: 'student' }); return String(id); };
/** Oldin bitta fayl yuklagan odam */
const hadFile = (id = USER) => { student(id); track('file_upload', String(id), { from: 'bot' }); };
const turnOn = (when: GateWhen = 'second', ...list: (typeof NEWS | typeof CLUB)[]) => { for (const c of list.length ? list : [NEWS]) saveChat(c, null); saveGate({ enabled: true, when }, 'test'); calls = []; };
/** Vaqt o'tdi deb hisoblanadi */
async function at<T>(ms: number, fn: () => Promise<T> | T): Promise<T> {
  const real = Date.now;
  const now = real() + ms;
  Date.now = () => now;
  try { return await fn(); } finally { Date.now = real; }
}
let quizSeq = 0;
function makeQuiz(owner: number | string, visibility = 'unlisted', title = `Obuna testi ${quizSeq}`) {
  const id = `m32-${++quizSeq}`;
  student(Number(owner));
  return createQuiz(
    { id, slug: `${id}-slug`, user_id: String(owner), title, source_type: 'manual', visibility, is_public: visibility === 'public' ? 1 : 0, status: 'published', total_questions: 12, time_limit_minutes: 20 } as any,
    Array.from({ length: 12 }, (_, i) => ({ id: `${id}-${i}`, question: `Savol ${i + 1}?`, options: ['bir', 'ikki', 'uch'], correctAnswer: 0 })) as any,
  );
}
function clean() {
  const db = getDatabase();
  db.prepare("DELETE FROM app_settings WHERE key IN ('gate_enabled', 'gate_when')").run();
  db.prepare('DELETE FROM gate_channels').run();
  db.prepare('DELETE FROM gate_asks').run();
  db.prepare('DELETE FROM gate_waits').run();
  forgetGate();
}

const saved = { token: env.TELEGRAM_BOT_TOKEN, admins: env.ADMIN_TELEGRAM_IDS, prod: env.isProduction };
before(() => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_TOKEN: TOKEN });
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return realFetch(url, init);
    if (u.includes('/file/bot')) return new Response(files[u.split('/docs/')[1]]);
    return new Response(JSON.stringify(telegram(u.split('/').pop()!, JSON.parse(init.body))));
  }) as any;
});
beforeEach(() => {
  chat = []; calls = []; files = {}; members = new Map(); chats = {}; refuse = () => null; USER++;
  (env as any).ADMIN_TELEGRAM_IDS = [String(ADMIN)];
  clean();
});
after(() => {
  clean();
  Object.assign(env, { TELEGRAM_BOT_TOKEN: saved.token, ADMIN_TELEGRAM_IDS: saved.admins, isProduction: saved.prod });
  globalThis.fetch = realFetch;
});

describe("O'chirgich va vaqti", () => {
  test("standart o'chiq: Telegram'dan so'ralmaydi, hech kim to'silmaydi", async () => {
    assert.deepEqual([gateForAdmin().enabled, gateForAdmin().when], [false, 'second']);
    saveChat(NEWS, null);
    hadFile();
    const bot = makeBot();
    await sendFile(bot, 'kimyo.txt');
    await say(bot, '/start');
    await say(bot, '/create');
    assert.deepEqual(titles(), ['kimyo']);
    assert.equal(allAsks(), 0);
    assert.ok(!seen().some(isGate));
  });

  test("yoqilgan, lekin kanal yo'q, o'chiq yoki muddati tugagan: so'ralmaydi", async () => {
    saveGate({ enabled: true, when: 'first' }, 'test');
    assert.equal(await gateFor(student(), 'file'), null);
    saveChat(NEWS, null);
    patchChat(NEWS.chatId, { enabled: false });
    assert.equal(await gateFor(String(USER), 'file'), null);
    patchChat(NEWS.chatId, { enabled: true, endsOn: addDays(tashkentDay(), -1) });
    assert.equal(await gateFor(String(USER), 'file'), null);
    assert.equal(allAsks(), 0);
    patchChat(NEWS.chatId, { endsOn: tashkentDay() });
    assert.equal((await gateFor(String(USER), 'file'))?.length, 1, 'oxirgi kuni hali amalda');
  });

  test("Ikkinchi fayldan: birinchi fayl erkin, ikkinchisi so'raladi", async () => {
    turnOn('second');
    const bot = makeBot();
    await say(bot, '/start');
    await say(bot, '/create');
    await sendFile(bot, 'birinchi.txt');
    assert.deepEqual(titles(), ['birinchi']);
    assert.equal(allAsks(), 0);
    await sendFile(bot, 'ikkinchi.txt');
    assert.deepEqual(titles(), ['birinchi']);
    assert.ok(isGate(last()));
  });

  test("Birinchi fayldan: fayl yuborilishi bilan, /start va /create erkin", async () => {
    turnOn('first');
    const bot = makeBot();
    await say(bot, '/start');
    await say(bot, '/create');
    assert.ok(!seen().some(isGate));
    await sendFile(bot, 'birinchi.txt');
    assert.ok(isGate(last()));
    assert.deepEqual(titles(), []);
  });

  test("Boshidan: /start, /create va fayl; a'zo bo'lgach o'sha ekran ochiladi", async () => {
    turnOn('start');
    const bot = makeBot();
    await say(bot, '/start');
    assert.ok(isGate(last()));
    const count = seen().length;
    join(NEWS);
    await at(5000, () => press(bot, last(), JOINED));
    assert.match(last().text, /^<b>Salom, Sardor!/);
    assert.equal(seen().length, count, "yangi xabar yuborilmaydi");

    USER++;
    await say(bot, '/start ref_abc');
    assert.ok(isGate(last()), "taklif havolasi bilan kelgan ham so'raladi");
    for (const text of ['/create', MENU.create]) { await say(bot, text); assert.ok(isGate(last()), text); }
    join(NEWS);
    await at(5000, () => press(bot, last(), JOINED));
    assert.match(last().text, /Test yaratish/);
  });
});

describe("So'rov ekrani va davom etish", () => {
  test("a'zo bo'lsa, yuborgan fayli o'sha xabarning o'rnida testga aylanadi", async () => {
    turnOn('second');
    hadFile();
    const bot = makeBot();
    await sendFile(bot, 'anatomiya.txt');
    const ask = last();
    assert.match(ask.text, /^<b>Davom etish uchun kanalimizga a'zo bo'ling<\/b>/);
    assert.match(ask.text, /Faylingiz saqlanib turibdi/);
    assert.equal(ask.keyboard[0][0].url, NEWS.url);
    assert.deepEqual(labels(ask), [NEWS.title, JOINED]);

    // Hali a'zo emas: o'sha xabar o'zgaradi
    await at(5000, () => press(bot, last(), JOINED));
    assert.equal(seen().length, 1);
    assert.equal(last().id, ask.id);
    assert.match(last().text, /Hali a'zo emassiz: QuizGen &lt;yangiliklar&gt;/);
    assert.match(toasts().at(-1)!, /Hali a'zo emassiz: QuizGen <yangiliklar>/);

    join(NEWS);
    await at(10_000, () => press(bot, last(), JOINED));
    assert.deepEqual(titles(), ['anatomiya']);
    assert.equal(seen().length, 1, 'bitta ish, bitta xabar');
    assert.equal(last().id, ask.id);
    assert.match(last().text, /anatomiya/);
    assert.deepEqual(heldFiles(String(USER)).files, []);
    assert.deepEqual([named('gate_view'), named('gate_pass'), named('gate_leave')], [1, 1, 0]);
  });

  test("bir nechta fayl: so'rov bitta xabar, a'zo bo'lgach hammasi testga aylanadi", async () => {
    turnOn('second');
    hadFile();
    const bot = makeBot();
    for (const n of ['a.txt', 'b.txt', 'b.txt', 'c.txt']) await sendFile(bot, n);
    assert.equal(seen().length, 1);
    assert.match(last().text, /3 ta faylingiz saqlanib turibdi/);
    join(NEWS);
    await at(5000, () => press(bot, last(), JOINED));
    assert.deepEqual(titles(), ['a', 'b', 'c']);
  });

  test("obunadan keyin yuborilgan fayl ham, kutib turgani ham testga aylanadi, so'rov xabari qolmaydi", async () => {
    turnOn('second');
    hadFile();
    const bot = makeBot();
    await sendFile(bot, 'eski.txt');
    join(NEWS);
    await at(31_000, () => sendFile(bot, 'yangi.txt'));
    assert.deepEqual(titles(), ['eski', 'yangi']);
    assert.ok(!seen().some(isGate));
  });

  test('ikki kanal: faqat qolgani aytiladi', async () => {
    turnOn('first', NEWS, CLUB);
    const bot = makeBot();
    await sendFile(bot, 'x.txt');
    assert.match(last().text, /kanal va guruhlarimizga a'zo bo'ling/);
    join(CLUB);
    await at(5000, () => press(bot, last(), JOINED));
    assert.deepEqual(labels(last()), [NEWS.title, JOINED]);
    assert.ok(!last().text.includes(CLUB.title));
    join(NEWS);
    await at(10_000, () => press(bot, last(), JOINED));
    assert.deepEqual(titles(), ['x']);
    const { channels, report } = gateForAdmin();
    assert.deepEqual(channels.map((c) => c.joined), [1, 1]);
    assert.ok(report.viewed >= 1 && report.passed >= 1);
  });

  test("server qayta yonsa ham fayl yo'qolmaydi, kutish tugagan tugma xato bermaydi", async () => {
    turnOn('first');
    await sendFile(makeBot(), 'uzoq.txt');
    forgetGate();
    join(NEWS);
    const bot = makeBot();
    await press(bot, last(), JOINED);
    assert.deepEqual(titles(), ['uzoq']);
    await pressData(bot, 'g:file', last().id);
    assert.equal(last().text, 'Test faylini shu yerga yuboring.');
  });

  test("yaroqsiz fayl uchun obuna so'ralmaydi", async () => {
    turnOn('first');
    const bot = makeBot();
    await sendFile(bot, 'slayd.pptx');
    await sendFile(bot, 'eski.doc');
    assert.ok(!seen().some(isGate));
    assert.equal(allAsks(), 0);
  });

  test('matnlar: kanal, guruh va aralash', () => {
    const c = { title: 'a', url: 'x', kind: 'channel' as const }, g = { ...c, kind: 'group' as const };
    assert.equal(gateTitle([c]), "Davom etish uchun kanalimizga a'zo bo'ling");
    assert.equal(gateTitle([g]), "Davom etish uchun guruhimizga a'zo bo'ling");
    assert.match(gateTitle([c, c]), /kanallarimizga/);
    assert.match(gateTitle([c, g]), /kanal va guruhlarimizga/);
  });
});

describe('Tekshiruv', () => {
  const check = (pressed = false) => gateFor(String(USER), 'file', { pressed });
  test("a'zo holatlari", async () => {
    turnOn('first');
    for (const [state, ok] of [['creator', true], ['administrator', true], ['member', true], [{ status: 'restricted', is_member: true }, true], [{ status: 'restricted', is_member: false }, false], ['left', false], ['kicked', false]] as const) {
      USER++;
      student();
      join(NEWS, USER, state);
      assert.equal((await check()) === null, ok, JSON.stringify(state));
    }
  });

  test("a'zo 6 soat, a'zo emas 30 soniya eslab qolinadi; tugma yangidan so'raydi", async () => {
    turnOn('first');
    student();
    assert.ok(await check());
    await at(29_000, check);
    assert.equal(asks(), 1);
    await at(1000, () => check(true));
    assert.equal(asks(), 1, 'ketma-ket bosish Telegram ga bormaydi');
    join(NEWS);
    assert.equal(await at(4000, () => check(true)), null, "hozir a'zo bo'lgan odam kutib qolmaydi");
    assert.equal(asks(), 2);
    await at(5 * HOUR, check);
    assert.equal(asks(), 2);
    members.clear();
    assert.ok(await at(6 * HOUR + 10_000, check));
    assert.equal(asks(), 3);
  });

  for (const [name, error, text] of [
    ["Telegram javob bermasa", 'uzildi', /Telegram javob bermadi/],
    ['Telegram 502', { error_code: 502, description: 'Bad Gateway' }, /Telegram javob bermadi/],
    ['bot kanaldan chiqarilgan', { error_code: 403, description: 'Forbidden: bot was kicked from the channel chat' }, /Botni admin qilib/],
    ['bot adminlikdan olingan', { error_code: 400, description: 'Bad Request: member list is inaccessible' }, /Botni admin qilib/],
  ] as const) {
    test(`${name}: odam o'tadi, adminga bitta xabar boradi`, async () => {
      turnOn('second');
      hadFile();
      Object.assign(env, { isProduction: true });
      try {
        refuse = (method) => (method === 'getChatMember' ? (error as any) : null);
        const bot = makeBot();
        await sendFile(bot, 'kerak.txt');
        await sendFile(bot, 'yana.txt');
        await at(2 * 60_000, () => sendFile(bot, 'keyin.txt'));
        assert.deepEqual(titles(), ['kerak', 'keyin', 'yana']);
        assert.equal(seen(ADMIN).length, 1);
        assert.match(last(ADMIN).text, text);
        assert.match(last(ADMIN).text, /QuizGen &lt;yangiliklar&gt;/);
        assert.ok(!JSON.stringify(chat).includes(TOKEN.split(':')[1]));
        assert.equal(asks(), 2, "nosoz kanaldan har safar so'ralmaydi");
        assert.ok(gateForAdmin().channels[0].problem);
        assert.equal(named('gate_view'), 0);
      } finally { Object.assign(env, { isProduction: false }); }
    });
  }

  test("bot admin bo'lmasa, \"a'zo emas\" degan javobga ishonilmaydi; tuzalgach yana so'raladi", async () => {
    turnOn('first');
    student();
    members.set(`${NEWS.chatId}:${BOT_ID}`, 'member');
    assert.equal(await at(61_000, check), null);
    assert.equal(gateForAdmin().channels[0].problem, 'admin');
    members.delete(`${NEWS.chatId}:${BOT_ID}`);
    assert.ok(await at(123_000, check));
    assert.equal(gateForAdmin().channels[0].problem, null);
  });

  test("Telegram shu odamni tanimasa, u o'tadi, kanal nosoz deb belgilanmaydi", async () => {
    turnOn('first');
    student();
    refuse = (method) => (method === 'getChatMember' ? { error_code: 400, description: 'Bad Request: user not found' } : null);
    assert.equal(await check(), null);
    assert.equal(gateForAdmin().channels[0].problem, null);
  });
});

describe("Hech qachon to'silmaydi (eng qattiq sozlama: Boshidan)", () => {
  /** Shu ish davomida obuna so'ralmaydi va Telegram'dan a'zolik tekshirilmaydi */
  async function free(run: (bot: Bot) => Promise<void>) {
    turnOn('start');
    student();
    await run(makeBot());
    assert.equal(allAsks(), 0);
    assert.ok(!seen().some(isGate));
  }
  test('guruh xonasiga kirish', () => free(async (bot) => {
    const room = openRoom(makeQuiz(840999).id, -100840, null);
    await say(bot, `/start room_${room.id}`);
    assert.match(last().text, /Obuna testi/);
  }));
  test('birovning havolasidagi test, botda yechish va boshlangan quiz', () => free(async (bot) => {
    const quiz = makeQuiz(840999);
    await say(bot, `/start q_${quiz.slug}`);
    assert.match(last().text, /Obuna testi/);
    await pressData(bot, `t:go:${quiz.id}`, last().id);
    assert.ok(calls.some((c) => c.method === 'sendPoll'), 'savol keldi');
    await say(bot, '/stop');
  }));
  test("o'z testlari va hisobi", () => free(async (bot) => {
    const quiz = makeQuiz(USER, 'private', 'Mening faylim');
    await say(bot, '/testlarim');
    assert.match(JSON.stringify(last()), /Mening faylim/);
    await pressData(bot, `b:q:${quiz.id}`, last().id);
    assert.match(last().text, /Mening faylim/);
    await say(bot, '/hisobim');
    assert.match(last().text, /tarif/i);
  }));
  test("to'lov: tariflar, buyurtma va chek", () => free(async (bot) => {
    await say(bot, '/tariflar');
    await pressData(bot, 'buy_plan_pro', last().id);
    assert.ok(!isGate(last()));
    await send(bot, USER, { photo: [{ file_id: 'chek.jpg', file_unique_id: 'c', width: 1, height: 1, file_size: 10 }] });
    assert.ok(!isGate(last()));
    await send(bot, USER, { document: { file_id: 'chek', file_unique_id: 'c2', file_name: 'chek.png', file_size: 10 } });
    assert.ok(!isGate(last()));
  }));
  test('/paysupport', () => free(async (bot) => { await say(bot, "/paysupport pul o'tmadi"); assert.equal(seen(ADMIN).length, 1); }));
  test('/muallif va yordam', () => free(async (bot) => { await say(bot, '/muallif'); await say(bot, '/yordam'); assert.match(last().text, /Yordam/); }));
  test('promokod, havolasi bilan ham', () => free(async (bot) => {
    const code = `M32${USER}`;
    createPromoCode(code, 'percent', 10);
    await say(bot, `/start promo_${code}`);
    assert.match(last().text, new RegExp(code));
    await say(bot, `/promokod ${code}`);
    assert.match(last().text, new RegExp(code));
  }));
  test('saytga kirish havolasi', () => free(async (bot) => { await say(bot, `/start login_${'a'.repeat(24)}`); assert.match(last().text, /Kirish so'rovining muddati/); }));

  test('adminlar', async () => {
    turnOn('start');
    const bot = makeBot();
    await say(bot, '/start', ADMIN);
    await sendFile(bot, 'admin.txt', ADMIN);
    assert.ok(titles(ADMIN).includes('admin'));
    student();
    getDatabase().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(String(USER));
    assert.equal(await gateFor(String(USER), 'file'), null);
    assert.equal(allAsks(), 0);
  });
  test('pullik tarifdagi odam', async () => {
    turnOn('start');
    activateSubscription(student(), 'start', { source: 'admin_grant', grantedBy: 'test', customDays: 3 });
    const bot = makeBot();
    await say(bot, '/start');
    await sendFile(bot, 'pullik.txt');
    assert.deepEqual(titles(), ['pullik']);
    assert.equal(allAsks(), 0);
  });
  test('mehmon va sinov hisobi', async () => {
    turnOn('start');
    for (const uid of [undefined, '', 'demo_123']) assert.equal(await gateFor(uid, 'file'), null);
    assert.equal(allAsks(), 0);
  });
});

describe('Hisob', () => {
  test("bir kunda a'zo bo'lmagan odam ketgan, qaytib a'zo bo'lsa o'tgan; qaytish hisobi buzilmaydi", async () => {
    turnOn('first');
    student();
    const before = gateForAdmin().report;
    const day1 = usageReport(30).day1;
    await gateFor(String(USER), 'file');
    assert.equal(closeGateAsks(Date.now() + 23 * HOUR), 0);
    assert.equal(closeGateAsks(Date.now() + 25 * HOUR), 1);
    assert.equal(closeGateAsks(Date.now() + 26 * HOUR), 0, 'ikki marta sanalmaydi');
    assert.equal(named('gate_leave'), 1);
    assert.deepEqual(gateForAdmin().report, { ...before, viewed: before.viewed + 1, left: before.left + 1 });
    // "Ketdi" ni server yozadi: odam o'sha kuni kelgan emas
    getDatabase().prepare("UPDATE events SET created_at = datetime('now', '-3 days') WHERE user_id = ? AND name <> 'gate_leave'").run(String(USER));
    getDatabase().prepare("UPDATE events SET created_at = datetime('now', '-2 days') WHERE user_id = ? AND name = 'gate_leave'").run(String(USER));
    assert.equal(usageReport(30).day1.back, day1.back);

    join(NEWS);
    assert.equal(await at(5000, () => gateFor(String(USER), 'file', { pressed: true })), null);
    assert.equal(named('gate_pass'), 1);
    assert.equal(gateForAdmin().report.left, before.left);
    assert.equal(gateForAdmin().channels[0].joined, 1);
  });
  test("oldindan a'zo odam qo'shilganlar hisobiga kirmaydi", async () => {
    turnOn('first');
    join(NEWS);
    assert.equal(await gateFor(student(), 'file'), null);
    assert.equal(gateForAdmin().channels[0].joined, 0);
    assert.equal(named('gate_pass'), 0);
  });
});

describe("Kanal qo'shish", () => {
  const INFO = { id: -1008400001, type: 'channel', title: 'Yangiliklar', username: 'qg_news' };
  test("nom, havola, raqam va yopiq kanal postidan topiladi", async () => {
    chats = { '@qg_news': INFO, '-1008400001': INFO };
    for (const text of ['@qg_news', 'qg_news', 't.me/qg_news', 'https://t.me/qg_news/15', '-1008400001', 'https://t.me/c/8400001/7']) {
      assert.deepEqual(await findChat(text), { ok: true, chat: { chatId: '-1008400001', title: 'Yangiliklar', url: 'https://t.me/qg_news', kind: 'channel' } }, text);
    }
  });
  test("bot admin bo'lmasa yoki kanalni ko'rmasa, qanday qo'shish yoziladi", async () => {
    chats = { '@qg_news': INFO };
    members.set(`-1008400001:${BOT_ID}`, 'member');
    for (const text of ['@qg_news', '@boshqa']) {
      const r = await findChat(text);
      assert.ok(r.ok === false && /Administratorlar/.test(r.message), text);
    }
    refuse = () => 'uzildi';
    const r = await findChat('@qg_news');
    assert.ok(r.ok === false && /javob bermadi/.test(r.message));
  });
  test("xususiy kanalga taklif havolasi kerak, odam va noto'g'ri yozuv olinmaydi", async () => {
    chats = { '-1008400002': { id: -1008400002, type: 'supergroup', title: 'Klub' }, '@odam_bu': { id: 5, type: 'private', first_name: 'Ali' } };
    const none = await findChat('-1008400002');
    assert.ok(none.ok === false && /taklif havolasini/.test(none.message));
    const r = await findChat('-1008400002', 'https://t.me/+AbCdEf123456');
    assert.ok(r.ok && r.chat.url === 'https://t.me/+AbCdEf123456' && r.chat.kind === 'group');
    chats['-1008400002'].invite_link = 'https://t.me/+OzidanKelgan1';
    const own = await findChat('-1008400002');
    assert.ok(own.ok && own.chat.url === 'https://t.me/+OzidanKelgan1');
    for (const [text, link] of [['@odam_bu', ''], ['t.me/+AbCdEf123456', ''], ['salom dunyo', ''], ['-1008400002', 'https://yomon.uz/+AbCdEf123456']]) assert.equal((await findChat(text, link)).ok, false, `${text} ${link}`);
  });
  test(`${GATE_MAX} tadan ko'p emas, borini yangilash mumkin`, () => {
    for (let i = 0; i < GATE_MAX; i++) assert.equal(saveChat({ ...NEWS, chatId: `-1${i}` }, null), true);
    assert.equal(saveChat({ ...NEWS, chatId: '-99' }, null), false);
    assert.equal(saveChat({ ...NEWS, chatId: '-10', title: 'Yangi nom' }, null), true);
    assert.equal(gateForAdmin().channels[0].title, 'Yangi nom');
    assert.equal(removeChat('-10'), true);
    assert.equal(saveChat({ ...NEWS, chatId: '-99' }, null), true);
  });
});

describe('Server', () => {
  const SECRET = 'm32-faqat-test-uchun-tasodifiy-sir-0123456789';
  let srv: TestServer, tg: http.Server;
  let admin: ReturnType<typeof api>;
  const as = (id: number) => { student(id); return { uid: String(id), token: jwt.sign({ uid: String(id), role: 'student', plan: 'free' }, SECRET, { expiresIn: '10m' }) }; };
  const upload = async (path: string, token?: string, name = 'sayt.txt') => {
    const form = new FormData();
    form.append('file', new Blob([TWO], { type: 'text/plain' }), name);
    const r = await realFetch(srv.url + path, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: r.status, json: (await r.json()) as any };
  };
  before(async () => {
    tg = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        try { res.end(JSON.stringify(telegram(req.url!.split('/').pop()!, JSON.parse(body || '{}')))); } catch { req.socket.destroy(); }
      });
    });
    await new Promise<void>((r) => tg.listen(0, '127.0.0.1', r));
    srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: TOKEN, JWT_SECRET: SECRET, SOXTA_TELEGRAM: `http://127.0.0.1:${(tg.address() as AddressInfo).port}`,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ./tests/helpers/telegram-boshqa.mjs`.trim(),
    });
    admin = api(srv.url, (await adminLogin(srv.url)).token);
  });
  after(async () => { await srv?.stop(); await new Promise((r) => tg.close(r)); });

  test("fayl o'qiladigan uch yo'l ham to'siladi, a'zo bo'lgach o'sha fayl o'tadi", async () => {
    turnOn('second');
    const { uid, token } = as(USER);
    const call = api(srv.url, token);
    assert.equal((await upload('/api/generate-quiz', token)).status, 200, 'birinchi fayl erkin');
    assert.equal(asks(), 0);
    for (const path of ['/api/generate-quiz', '/api/quizzes/from-file', '/api/drafts/file']) {
      const r = await upload(path, token);
      assert.equal(r.status, 403, path);
      assert.equal(r.json.code, 'SUBSCRIBE');
      assert.deepEqual(r.json.channels, [{ title: NEWS.title, url: NEWS.url, kind: NEWS.kind }]);
      assert.equal(r.json.questions, undefined);
    }
    const no = await call('POST', '/api/gate/check', { action: 'file' });
    assert.deepEqual([no.json.joined, no.json.channels.length], [false, 1]);
    assert.match(no.json.message, /Hali a'zo emassiz/);
    join(NEWS);
    await new Promise((r) => setTimeout(r, 3100));
    assert.deepEqual((await call('POST', '/api/gate/check', { action: 'file' })).json, { joined: true });
    const ok = await upload('/api/generate-quiz', token);
    assert.equal(ok.json.questions.length, 2);
    assert.deepEqual([named('gate_view', Number(uid)) > 0, named('gate_pass', Number(uid))], [true, 1]);
  });

  test("mehmon to'silmaydi, tekshirish yo'li kirishni talab qiladi", async () => {
    turnOn('start');
    assert.equal((await upload('/api/generate-quiz')).status, 200);
    assert.equal((await api(srv.url)('POST', '/api/gate/check', { action: 'file' })).status, 401);
    assert.equal(allAsks(), 0);
  });

  test("Boshidan: matn, AI va qo'lda tuzish ham; boshqa sozlamada ular erkin", async () => {
    const { token } = as(USER);
    const call = api(srv.url, token);
    const question = { question: 'Savol?', options: ['a', 'b'], correctAnswer: 0 };
    const ways: [string, any][] = [['/api/drafts/text', { text: TWO }], ['/api/quizzes/from-text', { text: TWO }], ['/api/quizzes', { questions: [question] }], ['/api/quizzes/manual', { questions: [question] }]];
    turnOn('first');
    for (const [path, body] of ways) assert.equal((await call('POST', path, body)).status, 200, path);
    assert.equal(asks(), 0);
    saveGate({ when: 'start' }, 'test');
    for (const [path, body] of [...ways, ['/api/ai/jobs', { prompt: 'Yurak' }], ['/api/quizzes/from-ai', { prompt: 'Yurak' }]] as typeof ways) {
      const r = await call('POST', path, body);
      assert.deepEqual([r.status, r.json.code], [403, 'SUBSCRIBE'], path);
    }
  });

  test("saytda to'silmaydigan yo'llar: birovning testi, imtihon, natija, xona, o'z testlari, to'lov va promokod", async () => {
    turnOn('start');
    const { uid, token } = as(USER);
    const call = api(srv.url, token);
    const quiz = makeQuiz(840999, 'public'), own = makeQuiz(uid, 'private');
    const room = openRoom(quiz.id, -100841, null);
    const ok = async (method: string, path: string, body?: unknown) => { const r = await call(method, path, body); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
    await ok('GET', `/api/quizzes/${quiz.id}`);
    await ok('POST', `/api/rooms/${room.id}/join`);
    const { attempt } = await ok('POST', '/api/attempts', { quizId: quiz.id });
    await ok('POST', `/api/attempts/${attempt.id}/finish`, { answersGiven: [], timeSpentSeconds: 5 });
    await ok('GET', `/api/attempts/${attempt.id}`);
    await ok('GET', '/api/attempts');
    await ok('GET', `/api/quizzes/${own.id}`);
    await ok('PATCH', `/api/quizzes/${own.id}/settings`, { title: 'Yangi nom' });
    await ok('POST', '/api/subscriptions/order', { plan: 'pro' });
    assert.equal((await call('POST', '/api/promos/validate', { code: 'YOQ32' })).json.code !== 'SUBSCRIBE', true);
    assert.equal(allAsks(), 0);
  });

  test('admin: tekshirish, saqlash, sozlama, olib tashlash va jurnal', async () => {
    chats = { '@qg_news': { id: -1008400001, type: 'channel', title: 'Yangiliklar', username: 'qg_news' }, '-1008400001': { id: -1008400001, type: 'channel', title: 'Yangi nomi', username: 'qg_news' } };
    members.set(`-1008400001:${BOT_ID}`, 'left');
    for (const path of ['/api/admin/gate/check', '/api/admin/gate/channels']) {
      const r = await admin('POST', path, { chat: '@qg_news' });
      assert.equal(r.status, 400, path);
      assert.match(r.json.error, /admin qilib qo'shing/);
    }
    assert.deepEqual((await admin('GET', '/api/admin/gate')).json.channels, [], 'saqlanmagan');
    members.clear();
    assert.equal((await admin('POST', '/api/admin/gate/check', { chat: '@qg_news' })).json.chat.title, 'Yangiliklar');
    assert.equal((await admin('POST', '/api/admin/gate/channels', { chat: '@qg_news', endsOn: '2020-01-01' })).status, 400);
    const endsOn = addDays(tashkentDay(), 10);
    const added = await admin('POST', '/api/admin/gate/channels', { chat: '@qg_news', endsOn });
    const [c] = added.json.channels;
    assert.deepEqual([c.id, c.enabled, c.endsOn, c.joined, c.problem], ['-1008400001', true, endsOn, 0, null]);
    const path = `/api/admin/gate/channels/${encodeURIComponent(c.id)}`;
    assert.equal((await admin('POST', `${path}/check`, {})).json.channels[0].title, 'Yangi nomi');
    assert.equal((await admin('PATCH', path, { enabled: false, endsOn: null })).json.channels[0].enabled, false);
    const on = await admin('PUT', '/api/admin/gate', { enabled: true, when: 'first' });
    assert.deepEqual([on.json.enabled, on.json.when], [true, 'first']);
    assert.equal((await admin('PUT', '/api/admin/gate', { when: 'hozir' })).status, 400);
    assert.deepEqual((await admin('DELETE', path)).json.channels, []);
    assert.equal((await admin('DELETE', path)).status, 404);
    const log = getAuditLogs(30, 0).map((l: any) => l.action);
    for (const a of ['gate_channel_add', 'gate_channel_update', 'gate_settings', 'gate_channel_delete']) assert.ok(log.includes(a), a);
    const { token } = as(USER);
    for (const [m, p] of [['GET', '/api/admin/gate'], ['PUT', '/api/admin/gate'], ['POST', '/api/admin/gate/channels'], ['DELETE', path]]) assert.equal((await api(srv.url, token)(m, p, {})).status, 403, `${m} ${p}`);
  });
});
