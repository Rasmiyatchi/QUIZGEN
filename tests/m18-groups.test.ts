/**
 * M18 — v5 F8: guruh xonasi, sessiya taqvimi, kunlik eslatma, Stars, shikoyat, o'lchov.
 *
 * Soxta Telegram m17 dagidek: chatdagi xabarlarni odam ko'rgandek saqlaydi, tarmoqqa chiqilmaydi.
 * Marshrutlar shu jarayonda ko'tariladi: bot xabari va HTTP javob bitta bazadan tekshiriladi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import {
  initDatabase, getDatabase, upsertUser, getUser, createQuiz, createOrder, getOrder, getDashboard, createAttempt, reportQuiz, resolveReport, getReportedQuizzes,
  searchPublicQuizzes, countPublicQuizzes, getFeaturedQuizzes, setQuizVisibility, updateQuiz, deleteQuiz, getAdminStats, currentStreak, getUserAttempts, PRICING_PLANS,
} from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { botFeatures, miniAppLink } from '../src/bot/buttons.ts';
import { plansScreen } from '../src/bot/cards.ts';
import { canViewQuiz } from '../src/lib/access.ts';
import { EVENTS, track, usageReport } from '../src/lib/events.ts';
import { env, parseEnv } from '../src/lib/env.ts';
import { getEffectiveEntitlements, activateSubscription } from '../src/lib/entitlements.ts';
import { loadPlansFromDb } from '../src/lib/plan-defaults.ts';
import { getRoom, hardestQuestion, joinRoom, openRoom, roomPlace, roomTop, setRoomMessage, staleRooms } from '../src/lib/rooms.ts';
import { addExam, getReminder, listExams, setReminder, solvedDays } from '../src/lib/planner.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { createAttemptsRouter, finalizeAttempt } from '../src/routes/attempts.ts';
import { createAdminRouter } from '../src/routes/admin.ts';
import { createPlannerRouter } from '../src/routes/planner.ts';
import { createRoomsRouter } from '../src/routes/rooms.ts';
import { ROOM_EDIT_MS, refreshRooms, resumeRooms, stopRooms } from '../src/services/room-board.ts';
import { buildReminder, runReminders } from '../src/services/reminders.ts';
import { PROVIDERS, getProvider } from '../src/services/payments/providers.ts';
import { refundStars, starsPrices } from '../src/services/payments/stars.ts';
import { handleSuccessfulPayment, validatePreCheckout } from '../src/services/payments/telegram.ts';
import { addDays, daysBetween, examDayText, isDay, monday, tashkentDay, tashkentTime } from '../shared/tashkent.ts';
import { pathToStartParam, startParamToPath } from '../shared/start-param.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const GROUP = -1001234;
const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, has_main_web_app: true };
const realFetch = globalThis.fetch;
const EMOJI = /\p{Extended_Pictographic}/u;

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][] }
let chat: Shown[] = [];
let calls: { method: string; body: any }[] = [];
const everything: string[] = [];
let seq = 1000;
let USER = 920000;
let refuse: (method: string, body: any) => { error_code: number; description: string; parameters?: any } | null = () => null;

function telegram(method: string, body: any): any {
  calls.push({ method, body });
  const error = refuse(method, body);
  if (error) return { ok: false, ...error };
  const keyboard = body?.reply_markup?.inline_keyboard || [];
  for (const t of [body?.text, ...keyboard.flat().map((b: any) => b.text)]) if (typeof t === 'string') everything.push(t);
  switch (method) {
    case 'sendMessage': {
      const m: Shown = { id: ++seq, chat: Number(body.chat_id), text: body.text, keyboard };
      chat.push(m);
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat }, text: m.text } };
    }
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
      Object.assign(m, { text: body.text, keyboard });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat }, text: m.text } };
    }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    case 'createInvoiceLink': return { ok: true, result: `https://t.me/$invoice-${body.payload}` };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
type Bot = ReturnType<typeof makeBot>;
const seen = (id: number) => chat.filter((m) => m.chat === id);
const last = (id: number) => seen(id).at(-1)!;
const buttons = (m: Shown) => m.keyboard.flat() as any[];
const labels = (m: Shown) => buttons(m).map((b) => b.text);
const times = (method: string) => calls.filter((c) => c.method === method).length;
const person = (id: number, first_name = 'Sardor', extra = {}) => ({ id, is_bot: false, first_name, ...extra });
const group = (id = GROUP) => ({ id, type: 'supergroup', title: '101-guruh' });
const say = (bot: Bot, text: string, where: any, who: any) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: where, from: who, text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) },
} as any);
const until = async (ok: () => unknown, what: string, ms = 3000) => {
  for (const end = Date.now() + ms; !ok();) { assert.ok(Date.now() < end, `kutib bo'lmadi: ${what}`); await new Promise((r) => setTimeout(r, 10)); }
};
const quiet = () => new Promise((r) => setTimeout(r, 60));

// ---------- Ma'lumot ----------
const newUser = (first_name = 'Talaba') => { const id = ++USER; upsertUser({ id: String(id), first_name, role: 'student' }); return id; };
let quizSeq = 0;
function makeQuiz(owner: number, o: { n?: number; visibility?: string; title?: string } = {}) {
  const id = `m18-${++quizSeq}`;
  const questions = Array.from({ length: o.n ?? 4 }, (_, i) => ({ question: `Savol ${i + 1}?`, options: ["to'g'ri", 'ikki', 'uch'], correctAnswer: 0 }));
  const visibility = (o.visibility || 'unlisted') as any;
  return createQuiz({ id, slug: `${id}-slug`, user_id: String(owner), title: o.title || `Test ${quizSeq}`, source_type: 'manual', visibility, is_public: visibility === 'public' ? 1 : 0, status: 'published', total_questions: questions.length, time_limit_minutes: 20 } as any, questions as any);
}
const idsOf = (quizId: string) => sql('SELECT id FROM questions WHERE quiz_id = ? ORDER BY order_num', quizId).map((q) => q.id as string);
/** right: har savolga to'g'ri (true), xato (false) yoki javobsiz (null) */
function solve(uid: number, quizId: string, right: (boolean | null)[], mode: 'exam' | 'study' | 'retry_wrong' = 'exam', scope: 'quiz' | 'bot' = 'quiz') {
  const attempt = createAttempt({ user_id: String(uid), quiz_id: quizId, mode, scope, total: right.length, question_order: idsOf(quizId).slice(0, right.length).map((id) => ({ id, perm: [0, 1, 2] })) } as any);
  return finalizeAttempt(TOKEN, attempt, right.map((r) => (r === null ? -1 : r ? 0 : 1)), 60, 'completed', false)!;
}
const sql = (q: string, ...args: any[]) => getDatabase().prepare(q).all(...args) as any[];
const run = (q: string, ...args: any[]) => getDatabase().prepare(q).run(...args);

// ---------- HTTP ----------
let http: Server;
let base = '';
const as = (uid: number, role: any = 'student') => async (method: string, path: string, body?: any) => {
  const r = await realFetch(base + path, { method, headers: { Authorization: `Bearer ${createAccessToken({ uid: String(uid), role, plan: 'free' })}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, json: await r.json() as any };
};

before(async () => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_USERNAME: 'qbot', APP_URL: APP });
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return realFetch(url, init);
    return new Response(JSON.stringify(telegram(u.split('/').pop()!, JSON.parse(init.body))), { headers: { 'Content-Type': 'application/json' } });
  }) as any;
  const app = express().use(express.json());
  app.use('/api/rooms', createRoomsRouter({ botToken: TOKEN }));
  app.use('/api/attempts', createAttemptsRouter({ botToken: '' }));
  app.use('/api/admin', createAdminRouter({ botToken: '' }));
  app.use('/api', createPlannerRouter({ botToken: TOKEN }));
  await new Promise<void>((done) => { http = app.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
beforeEach(() => { chat = []; calls = []; refuse = () => null; botFeatures.inline = true; botFeatures.mainApp = true; stopRooms(); });
after(() => { globalThis.fetch = realFetch; stopRooms(); http.close(); });

describe('F8.1 — Guruh xonasi: bot', () => {
  test("test kartasidagi tugma guruhni tanlatadi, bot o'sha guruhga xona xabarini yuboradi", async () => {
    const bot = makeBot();
    const owner = newUser('Dilnoza');
    const quiz = makeQuiz(owner, { title: 'Lotin <tili> & grammatika', n: 6 });
    await say(bot, `/start quiz_${quiz.id}`, { id: owner, type: 'private' }, person(owner));
    const open = buttons(last(owner)).find((b) => b.text === 'Guruh xonasi ochish');
    const url = new URL(open.url);
    assert.equal(url.origin + url.pathname, 'https://t.me/qbot');
    const param = url.searchParams.get('startgroup')!;
    assert.match(param, /^[A-Za-z0-9_-]{1,64}$/, 'Telegram 64 belgigacha qabul qiladi');

    // Odam guruhni tanladi: Telegram botni qo'shib, shu buyruqni yuboradi
    await say(bot, `/start@qbot ${param}`, group(), person(owner, 'Dilnoza'));
    assert.equal(seen(GROUP).length, 1);
    const m = last(GROUP);
    assert.match(m.text, /<b>Guruh xonasi<\/b>\nLotin &lt;tili&gt; &amp; grammatika\n6 savol, hali hech kim yechmadi/);
    assert.deepEqual(labels(m), ['Xonaga kirish']);
    const room = sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id)[0];
    assert.deepEqual([room.chat_id, room.message_id, room.created_by], [String(GROUP), m.id, String(owner)]);
    // Guruhda web_app tugmasi ishlamaydi: havola Mini App'da xonani ochadi
    const start = new URL(buttons(m)[0].url).searchParams.get('startapp');
    assert.equal(startParamToPath(start), `/room/${room.id}`);
  });

  test("bir guruhda bir testga bitta xona: qayta ochilsa reyting saqlanadi, chatda bitta xabar qoladi", async () => {
    const bot = makeBot();
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const chatId = GROUP - 1;
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(chatId), person(owner));
    const room = sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id)[0];
    const a = newUser('Aziza');
    joinRoom(room, String(a));
    solve(a, quiz.id, [true, true, true, false]);
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(chatId), person(a, 'Aziza'));
    await quiet();
    assert.equal(sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id).length, 1);
    assert.equal(seen(chatId).length, 1);
    assert.match(last(chatId).text, /1 kishi yechdi\n\n1\. Aziza: <b>75%<\/b>/);
    assert.equal(getRoom(room.id)!.message_id, last(chatId).id);
  });

  test("yopiq, o'chirilgan yoki savolsiz testdan xona ochilmaydi va nomi guruhga chiqmaydi", async () => {
    const bot = makeBot();
    const owner = newUser();
    const closed = makeQuiz(owner, { visibility: 'private', title: 'Maxfiy nom' });
    const gone = makeQuiz(owner, { title: 'Maxfiy nom' });
    deleteQuiz(gone.id, String(owner));
    for (const id of [closed.id, gone.id, 'yoq-bunday']) {
      await say(bot, `/start@qbot quiz_${id}`, group(GROUP - 2), person(owner));
      assert.doesNotMatch(last(GROUP - 2).text, /Maxfiy/);
      assert.match(last(GROUP - 2).text, /xona ochib bo'lmaydi/);
    }
    assert.equal(sql('SELECT 1 FROM rooms WHERE chat_id = ?', String(GROUP - 2)).length, 0);
    await say(bot, '/start quiz_' + closed.id, { id: owner, type: 'private' }, person(owner));
    assert.ok(!labels(last(owner)).includes('Guruh xonasi ochish'));
  });

  test("boshqa botga yozilgan buyruq va oddiy gapga bot aralashmaydi; yashirin admin ham xona ocha oladi", async () => {
    const bot = makeBot();
    const quiz = makeQuiz(newUser());
    const anonymous = { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' };
    await say(bot, `/start@boshqabot quiz_${quiz.id}`, group(GROUP - 3), person(newUser()));
    await say(bot, 'salom hammaga', group(GROUP - 3), person(newUser()));
    assert.equal(seen(GROUP - 3).length, 0);
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(GROUP - 3), anonymous);
    assert.equal(seen(GROUP - 3).length, 1);
    assert.equal(sql('SELECT created_by FROM rooms WHERE quiz_id = ?', quiz.id)[0].created_by, null);
  });

  test("guruhda yozish huquqi yo'q bo'lsa, sababi ochgan odamning o'ziga yoziladi", async () => {
    const bot = makeBot();
    const owner = newUser();
    const quiz = makeQuiz(owner);
    refuse = (method, body) => (method === 'sendMessage' && Number(body.chat_id) < 0 ? { error_code: 400, description: 'Bad Request: not enough rights to send text messages to the chat' } : null);
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(GROUP - 4), person(owner));
    assert.match(last(owner).text, /Guruhga yoza olmadim/);
  });

  test("BotFather'da Mini App sozlanmagan: guruh tugmasi bot chatini ochadi, u yerda ilova tugmasi chiqadi", async () => {
    botFeatures.mainApp = false;
    const bot = makeBot();
    const owner = newUser();
    const quiz = makeQuiz(owner);
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(GROUP - 5), person(owner));
    const url = new URL(buttons(last(GROUP - 5))[0].url);
    assert.equal(url.searchParams.get('startapp'), null);
    const reader = newUser('Oybek');
    await say(bot, `/start ${url.searchParams.get('start')}`, { id: reader, type: 'private' }, person(reader));
    const room = sql('SELECT id FROM rooms WHERE quiz_id = ?', quiz.id)[0].id;
    assert.equal(buttons(last(reader))[0].web_app.url, `${APP}/room/${room}`);
    // Test havolasi ham xuddi shunday ishlaydi, slug q_ bilan
    assert.equal(miniAppLink('/q/kimyo-7x', 'qbot'), 'https://t.me/qbot?start=q_kimyo-7x');
    assert.equal(miniAppLink('/', 'qbot'), 'https://t.me/qbot');
    await say(bot, '/start room_yoqxona', { id: reader, type: 'private' }, person(reader));
    assert.match(last(reader).text, /Xona topilmadi/);
  });

  test("oddiy guruh superguruhga aylansa, xona yangi raqamga ko'chadi va xabari yangidan yuboriladi", async () => {
    const bot = makeBot();
    const owner = newUser();
    const quiz = makeQuiz(owner);
    await say(bot, `/start@qbot quiz_${quiz.id}`, { id: -77, type: 'group' }, person(owner));
    await bot.handleUpdate({ update_id: ++seq, message: { message_id: ++seq, date: 0, chat: { id: -77, type: 'group' }, from: person(owner), migrate_to_chat_id: -10077 } } as any);
    await until(() => seen(-10077).length === 1, 'yangi guruhdagi xabar');
    const room = sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id)[0];
    await until(() => getRoom(room.id)!.message_id === last(-10077).id, 'xabar raqami');
    assert.equal(room.chat_id, '-10077');
  });
});

describe('F8.1 — Guruh xonasi: reyting', () => {
  test('reytingga birinchi imtihon kiradi: keyingi urinish, mashq va botdagi savollar uni o\'zgartirmaydi', () => {
    const quiz = makeQuiz(newUser());
    const room = openRoom(quiz.id, -501, null);
    const a = newUser('Aziza');
    assert.deepEqual(joinRoom(room, String(a)), { joined: true, counted: false });
    assert.equal(roomPlace(room.id, String(a)), null);
    solve(a, quiz.id, [true, true, true, true], 'study');
    solve(a, quiz.id, [true, true], 'study', 'bot');
    assert.equal(roomPlace(room.id, String(a)), null, 'mashq imtihon emas');
    const first = solve(a, quiz.id, [true, false, false, false]);
    solve(a, quiz.id, [true, true, true, true]);
    solve(a, quiz.id, [true, true, true], 'retry_wrong');
    assert.equal(roomPlace(room.id, String(a))!.percentage, 25);
    assert.equal(sql('SELECT attempt_id FROM room_results WHERE room_id = ?', room.id)[0].attempt_id, first.attempt!.id);
    assert.deepEqual(joinRoom(room, String(a)), { joined: false, counted: false }, 'qayta kirish hech narsani o\'zgartirmaydi');
  });

  test("xonaga kirishdan oldin yechgan odamning o'sha birinchi natijasi olinadi", () => {
    const quiz = makeQuiz(newUser());
    const a = newUser('Aziza');
    solve(a, quiz.id, [true, false, false, false]);
    solve(a, quiz.id, [true, true, true, true]);
    const room = openRoom(quiz.id, -502, null);
    assert.deepEqual(joinRoom(room, String(a)), { joined: true, counted: true });
    assert.equal(roomPlace(room.id, String(a))!.percentage, 25);
  });

  test("tartib: foiz, teng bo'lsa oldin yechgani; o'rin, oldidagi odam va farq", () => {
    const quiz = makeQuiz(newUser());
    const room = openRoom(quiz.id, -503, null);
    const people = ([['Aziza', [true, true, false, false]], ['Botir', [true, true, true, true]], ['Madina', [true, true, true, false]], ['Sardor', [true, true, false, false]]] as [string, boolean[]][])
      .map(([name, right]) => { const id = newUser(name); joinRoom(room, String(id)); solve(id, quiz.id, right); return id; });
    joinRoom(room, String(newUser('Kirgan, yechmagan')));
    // Xonaga kirmagan odamning ismi guruhga chiqmaydi
    solve(newUser('Begona'), quiz.id, [true, true, true, true]);
    const { top, people: total } = roomTop(room.id, 3);
    assert.equal(total, 4);
    assert.deepEqual(top.map((p) => [p.place, p.name, p.percentage]), [[1, 'Botir', 100], [2, 'Madina', 75], [3, 'Aziza', 50]]);
    assert.deepEqual(roomPlace(room.id, String(people[3])), { place: 4, people: 4, percentage: 50, ahead: { name: 'Aziza', by: 0 } });
    assert.deepEqual(roomPlace(room.id, String(people[0]))!.ahead, { name: 'Madina', by: 25 });
    assert.equal(roomPlace(room.id, String(people[1]))!.ahead, null);
  });

  test("eng ko'p xato qilingan savol: testdagi raqami, javobsizi sanalmaydi, bir kishining xatosi yetmaydi", () => {
    const quiz = makeQuiz(newUser(), { n: 5 });
    const room = openRoom(quiz.id, -504, null);
    const add = (right: (boolean | null)[]) => { const id = newUser(); joinRoom(room, String(id)); solve(id, quiz.id, right); };
    add([false, true, true, false, null]);
    assert.equal(hardestQuestion(room), null);
    add([true, true, true, false, null]);
    add([true, false, true, true, null]);
    assert.equal(hardestQuestion(room), 4);
    // Oldidagi savol o'chirilsa, raqam testdagi yangi joyga suriladi
    const ids = idsOf(quiz.id);
    run('DELETE FROM questions WHERE id = ?', ids[2]);
    assert.equal(hardestQuestion(room), 3);
    run('DELETE FROM questions WHERE id = ?', ids[3]);
    assert.equal(hardestQuestion(room), null);
  });

  test("xabar: birinchi 5 o'rin, qolganlar soni, eng qiyin savol, ism escape qilinadi, emoji yo'q", async () => {
    const quiz = makeQuiz(newUser(), { n: 10, title: 'Fiziologiya' });
    const room = openRoom(quiz.id, -505, null);
    for (let i = 0; i < 7; i++) {
      const id = newUser(i ? `Talaba ${i}` : '<b>Hiyla</b>');
      joinRoom(room, String(id));
      solve(id, quiz.id, Array.from({ length: 10 }, (_, q) => q > i));
    }
    setRoomMessage(room.id, null, 0);
    refreshRooms(TOKEN, [room.id]);
    await until(() => seen(-505).length, 'xona xabari');
    const { text } = last(-505);
    assert.match(text, /10 savol, 7 kishi yechdi\n\n1\. &lt;b&gt;Hiyla&lt;\/b&gt;: <b>90%<\/b>\n2\. Talaba 1/);
    assert.equal(text.match(/^\d\. /gm)!.length, 5);
    assert.match(text, /Yana 2 kishi\. Eng ko'p xato: 1-savol$/);
  });
});

describe('F8.1 — Guruh xonasi: xabarni yangilash', () => {
  async function liveRoom(chatId: number) {
    const bot = makeBot();
    const quiz = makeQuiz(newUser());
    await say(bot, `/start@qbot quiz_${quiz.id}`, group(chatId), person(newUser()));
    const room = sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id)[0];
    calls = [];
    return { room, quiz, member: (name: string, right: boolean[]) => { const id = newUser(name); joinRoom(room, String(id)); solve(id, quiz.id, right); } };
  }

  test("QABUL: natija kelganda xabar tahrirlanadi, 30 soniyada bir martadan ko'p emas", async (t) => {
    const { room, member } = await liveRoom(-601);
    const opened = getRoom(room.id)!.shown_at;
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: opened + 1000 });
    member('Aziza', [true, true, false, false]);
    member('Botir', [true, true, true, false]);
    member('Madina', [true, true, true, true]);
    t.mock.timers.tick(ROOM_EDIT_MS - 1001);
    assert.equal(times('editMessageText'), 0, '30 soniya hali o\'tmadi');
    t.mock.timers.tick(1);
    assert.equal(times('editMessageText'), 1);
    assert.match(last(-601).text, /3 kishi yechdi\n\n1\. Madina: <b>100%<\/b>\n2\. Botir: <b>75%<\/b>\n3\. Aziza/);
    assert.equal(times('sendMessage'), 0, 'yangi xabar yuborilmaydi');
    // Javob kelishi bilan kelgan natija ham o'z navbatini kutadi
    member('Sardor', [false, false, false, false]);
    t.mock.timers.tick(ROOM_EDIT_MS - 1);
    assert.equal(times('editMessageText'), 1);
    t.mock.timers.tick(1);
    assert.equal(times('editMessageText'), 2);
    // Natija bo'lmasa, xabarga tegilmaydi
    t.mock.timers.tick(10 * ROOM_EDIT_MS);
    assert.equal(times('editMessageText'), 2);
  });

  test("guruh uzoq jim turgan bo'lsa, natija darhol ko'rinadi", async () => {
    const { room, member } = await liveRoom(-602);
    setRoomMessage(room.id, room.message_id, Date.now() - ROOM_EDIT_MS);
    member('Aziza', [true, true, false, false]);
    await until(() => times('editMessageText') === 1, 'tahrir');
  });

  test("o'chirilgan xabar qayta yuborilmaydi, xona esa ishlayveradi", async () => {
    const { room, member } = await liveRoom(-603);
    chat = [];
    setRoomMessage(room.id, room.message_id, 0);
    member('Aziza', [true, true, false, false]);
    await until(() => getRoom(room.id)!.message_id === 0, 'xabar yo\'qligi yoziladi');
    calls = [];
    member('Botir', [true, true, true, false]);
    await quiet();
    assert.equal(calls.length, 0);
    assert.equal(roomTop(room.id, 5).people, 2);
  });

  test('Telegram "kuting" desa yoki javob bermasa, yangilanish yo\'qolmaydi', async (t) => {
    const { room, member } = await liveRoom(-604);
    setRoomMessage(room.id, room.message_id, 0);
    refuse = (method) => (method === 'editMessageText' ? { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 45 } } : null);
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const settled = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
    member('Aziza', [true, true, false, false]);
    t.mock.timers.tick(0);
    await settled();
    assert.equal(times('editMessageText'), 1);
    refuse = () => null;
    t.mock.timers.tick(44_000);
    await settled();
    assert.equal(times('editMessageText'), 1, 'Telegram aytgan vaqt o\'tmadi');
    t.mock.timers.tick(1000);
    await settled();
    assert.match(last(-604).text, /Aziza/);
  });

  test('server qayta yonsa, ko\'rsatilmay qolgan natija davom ettiriladi', async () => {
    const { room, member } = await liveRoom(-605);
    member('Aziza', [true, true, false, false]);
    stopRooms();
    run("UPDATE room_results SET completed_at = datetime('now') WHERE room_id = ?", room.id);
    setRoomMessage(room.id, room.message_id, Date.now() - 2 * ROOM_EDIT_MS);
    assert.ok(staleRooms().includes(room.id));
    resumeRooms(TOKEN);
    await until(() => /Aziza/.test(last(-605).text), 'tahrir');
    setRoomMessage(room.id, room.message_id, Date.now() + 2000);
    assert.ok(!staleRooms().includes(room.id));
  });
});

describe('F8.1 — Guruh xonasi: sayt va Mini App', () => {
  test("xona sahifasi: kirish, o'rin, reyting; guruh raqami va Telegram ID javobga chiqmaydi", async () => {
    const quiz = makeQuiz(newUser(), { title: 'Anatomiya' });
    const room = openRoom(quiz.id, -701, null);
    const a = newUser('Aziza'), b = newUser('Botir');
    const before = await as(a)('GET', `/api/rooms/${room.id}`);
    assert.equal(before.status, 200);
    assert.deepEqual([before.json.room.title, before.json.room.total, before.json.room.open, before.json.room.me, before.json.room.earlier], ['Anatomiya', 4, true, null, null]);
    assert.equal((await as(a)('POST', `/api/rooms/${room.id}/join`)).status, 200);
    solve(a, quiz.id, [true, true, true, false]);
    solve(b, quiz.id, [true, true, true, true]);
    assert.equal((await as(b)('GET', `/api/rooms/${room.id}`)).json.room.earlier, 100, 'kirmasdan oldin nima yozilishini ko\'radi');
    const joined = (await as(b)('POST', `/api/rooms/${room.id}/join`)).json.room;
    assert.deepEqual(joined.me, { place: 1, people: 2, percentage: 100, ahead: null });
    assert.deepEqual(joined.top, [{ place: 1, name: 'Botir', percentage: 100, isMe: true }, { place: 2, name: 'Aziza', percentage: 75, isMe: false }]);
    const raw = JSON.stringify(joined);
    for (const secret of ['-701', String(a), String(b)]) assert.ok(!raw.includes(secret), secret);
    assert.equal(sql("SELECT COUNT(*) AS c FROM events WHERE name = 'room_join' AND json_extract(props, '$.room') = ?", room.id)[0].c, 2);
  });

  test("ro'yxat: kirgan va ochgan xonalar, begonaniki chiqmaydi", async () => {
    const owner = newUser(), member = newUser();
    const one = openRoom(makeQuiz(owner, { title: 'Birinchi' }).id, -702, String(owner));
    const two = makeQuiz(owner, { title: 'Ikkinchi' });
    joinRoom(openRoom(two.id, -702, null), String(member));
    solve(member, two.id, [true, true, false, false]);
    assert.deepEqual((await as(owner)('GET', '/api/rooms')).json.rooms.map((r: any) => [r.title, r.people, r.place]), [['Birinchi', 0, null]]);
    assert.deepEqual((await as(member)('GET', '/api/rooms')).json.rooms.map((r: any) => [r.title, r.people, r.place, r.percentage]), [['Ikkinchi', 1, 1, 50]]);
    assert.ok(getRoom(one.id));
    deleteQuiz(two.id, String(owner));
    assert.deepEqual((await as(member)('GET', '/api/rooms')).json.rooms, []);
  });

  test("yopilgan testning xonasiga kirib bo'lmaydi; bo'lmagan xona 404; kirmagan odam 401", async () => {
    const owner = newUser(), uid = newUser();
    const quiz = makeQuiz(owner);
    const room = openRoom(quiz.id, -703, null);
    setQuizVisibility(quiz.id, 'private');
    assert.equal((await as(uid)('GET', `/api/rooms/${room.id}`)).json.room.open, false);
    assert.equal((await as(uid)('POST', `/api/rooms/${room.id}/join`)).status, 403);
    assert.equal((await as(uid)('GET', '/api/rooms/yoqbunday')).status, 404);
    assert.equal((await realFetch(`${base}/api/rooms/${room.id}`)).status, 401);
    setQuizVisibility(quiz.id, 'unlisted');
    assert.equal((await as(uid)('POST', `/api/rooms/${room.id}/join`)).status, 200);
  });

  test("natija javobida guruhdagi o'rin bor, faqat imtihonda", async () => {
    const quiz = makeQuiz(newUser());
    const room = openRoom(quiz.id, -704, null);
    const a = newUser('Madina'), b = newUser('Aziza');
    for (const id of [a, b]) joinRoom(room, String(id));
    solve(a, quiz.id, [true, true, true, true]);
    const exam = solve(b, quiz.id, [true, true, true, false]);
    const study = solve(b, quiz.id, [true, true, true, true], 'study');
    assert.deepEqual((await as(b)('GET', `/api/attempts/${exam.attempt!.id}`)).json.room, { id: room.id, place: 2, people: 2, percentage: 75, ahead: { name: 'Madina', by: 25 } });
    assert.equal((await as(b)('GET', `/api/attempts/${study.attempt!.id}`)).json.room, null);
  });

  test('startapp=room_<id> xona sahifasini ochadi', () => {
    assert.equal(startParamToPath('room_aB-9_xyz'), '/room/aB-9_xyz');
    assert.equal(pathToStartParam('/room/aB-9_xyz'), 'room_aB-9_xyz');
    for (const bad of ['room_', 'room_a/../b']) assert.equal(startParamToPath(bad), null);
  });
});

describe('F8.2 — Sessiya taqvimi', () => {
  test('kunlar Toshkent bo\'yicha: yarim tunda almashadi, hafta dushanbadan', () => {
    const at = (iso: string) => Date.parse(iso);
    assert.equal(tashkentDay(at('2026-12-24T18:59:59Z')), '2026-12-24');
    assert.equal(tashkentDay(at('2026-12-24T19:00:00Z')), '2026-12-25');
    assert.equal(tashkentTime(at('2026-12-24T04:05:00Z')), '09:05');
    assert.equal(monday('2026-12-27'), '2026-12-21');
    assert.equal(monday('2026-12-21'), '2026-12-21');
    assert.equal(daysBetween('2026-12-25', '2027-01-06'), 12);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(examDayText('2027-01-05'), '5-yanvar, seshanba');
    assert.deepEqual(['2026-02-30', '2026-2-3', 'ertaga', '2028-02-29'].map(isDay), [false, false, false, true]);
  });

  test("imtihon qo'shish, o'zgartirish, o'chirish; ro'yxat yaqinidan boshlanadi", async () => {
    const uid = newUser();
    const me = as(uid);
    const today = tashkentDay();
    const quiz = makeQuiz(uid);
    assert.equal((await me('POST', '/api/exams', { title: 'Anatomiya', date: addDays(today, 15) })).status, 200);
    const r = await me('POST', '/api/exams', { title: '  Lotin tili ', date: addDays(today, 12), quizId: quiz.id });
    assert.deepEqual(r.json.exams.map((e: any) => [e.title, e.days, e.quizId]), [['Lotin tili', 12, quiz.id], ['Anatomiya', 15, null]]);
    const moved = await me('PUT', `/api/exams/${r.json.id}`, { title: 'Lotin tili', date: today, quizId: null });
    assert.deepEqual([moved.json.exams[0].days, moved.json.exams[0].quizId], [0, null], 'bugungi imtihon ham ko\'rinadi');
    assert.deepEqual((await me('DELETE', `/api/exams/${r.json.id}`)).json.exams.map((e: any) => e.title), ['Anatomiya']);
    const dash = getDashboard(String(uid));
    assert.deepEqual([dash.today, dash.exams.map((e) => e.days)], [today, [15]]);
  });

  test("o'tgan kun, bo'lmagan sana, begona imtihon va begona yopiq test qabul qilinmaydi", async () => {
    const uid = newUser(), other = newUser();
    const today = tashkentDay();
    for (const date of [addDays(today, -1), addDays(today, 5000), '2027-02-30', '']) assert.equal((await as(uid)('POST', '/api/exams', { title: 'Fan', date })).status, 400, date);
    assert.equal((await as(uid)('POST', '/api/exams', { title: ' ', date: today })).status, 400);
    const hidden = makeQuiz(other, { visibility: 'private' });
    assert.equal((await as(uid)('POST', '/api/exams', { title: 'Fan', date: today, quizId: hidden.id })).status, 404);
    const { id } = (await as(uid)('POST', '/api/exams', { title: 'Fan', date: today })).json;
    assert.equal((await as(other)('PUT', `/api/exams/${id}`, { title: 'Buzildi', date: today })).status, 404);
    assert.equal((await as(other)('DELETE', `/api/exams/${id}`)).status, 404);
    assert.equal(listExams(String(uid))[0].title, 'Fan');
    assert.equal((await realFetch(`${base}/api/exams`)).status, 401);
  });

  test("imtihon testi yopilsa, sana qoladi, havolasi yo'qoladi; o'tgan imtihon chiqmaydi", () => {
    const uid = newUser(), owner = newUser();
    const quiz = makeQuiz(owner);
    const now = Date.now();
    assert.equal(addExam(String(uid), { title: 'Kimyo', date: addDays(tashkentDay(now), 1), quizId: quiz.id }, now).ok, true);
    setQuizVisibility(quiz.id, 'private');
    assert.deepEqual(listExams(String(uid), now).map((e) => [e.title, e.days, e.quizId]), [['Kimyo', 1, null]]);
    assert.deepEqual(listExams(String(uid), now + 2 * 86_400_000), []);
  });

  test('yechilgan kunlar: shu hafta, Toshkent kuni bilan', () => {
    const uid = newUser();
    const quiz = makeQuiz(uid);
    const attempts = ['2026-12-20 18:00:00', '2026-12-20 19:30:00', '2026-12-22 10:00:00', '2026-12-22 23:00:00'].map((at) => {
      const { attempt } = solve(uid, quiz.id, [true, true, true, true]);
      run('UPDATE attempts SET completed_at = ? WHERE id = ?', at, attempt!.id);
      return attempt;
    });
    assert.equal(attempts.length, 4);
    // 20-dekabr 19:30 UTC — Toshkentda 21-dekabr, dushanba; 18:00 esa hali yakshanba
    assert.deepEqual(solvedDays(String(uid), Date.parse('2026-12-24T06:00:00Z')), ['2026-12-21', '2026-12-22', '2026-12-23']);
  });

  test('ketma-ket kunlar ham Toshkent kuni bilan sanaladi', () => {
    const streak = (n: number) => currentStreak({ streak_days: 5, streak_updated_on: addDays(tashkentDay(), -n) });
    // Bitta o'tkazilgan kun dam olish kuni bo'ladi, kunga kamida 10 savol kerak (v6/F4.3, DEC-035)
    assert.deepEqual([streak(0), streak(1), streak(2), streak(3)], [5, 5, 5, 0]);
    const uid = newUser();
    solve(uid, makeQuiz(uid, { n: 10 }).id, Array(10).fill(true));
    assert.equal(getUser(String(uid))!.streak_updated_on, tashkentDay());
  });
});

describe('F8.3 — Kunlik eslatma', () => {
  const NINE = Date.parse('2027-03-10T04:00:00Z'); // Toshkentda 09:00
  const MIN = 60_000;
  /** n ta ochiq xatosi bor va eslatmani 09:00 ga yoqqan odam */
  function forgetful(n = 12) {
    const uid = newUser();
    const quiz = makeQuiz(uid, { n, title: 'Lotin tili' });
    if (n) solve(uid, quiz.id, Array(n).fill(false));
    setReminder(String(uid), true, '09:00', NINE - 5 * MIN);
    return { uid, quiz };
  }
  beforeEach(() => { run('UPDATE reminders SET enabled = 0'); });

  test("QABUL: tanlangan vaqtda 10 ta ochiq xato, havola va «Eslatmani o'chirish» bilan keladi", async () => {
    const { uid, quiz } = forgetful(12);
    assert.equal(await runReminders(TOKEN, NINE - MIN), 0, 'hali vaqti kelmadi');
    assert.equal(await runReminders(TOKEN, NINE), 1);
    const m = last(uid);
    assert.match(m.text, /<b>Bugun takrorlash uchun 10 ta xato<\/b>\nHammasi: 12 ta/);
    assert.equal(m.text.match(/^\d+\. Savol/gm)!.length, 10);
    assert.doesNotMatch(m.text, /to'g'ri"|Javob:/, 'javob xabarda ko\'rsatilmaydi');
    // Bepul tarifda xatolarni alohida yechish yopiq: havola paywall'ga emas, testning o'ziga olib boradi
    assert.deepEqual(labels(m), ['Testni qayta yechish', "Eslatmani o'chirish"]);
    assert.equal(buttons(m)[0].web_app.url, `${APP}/quiz/${quiz.id}`);
  });

  test('tarifida bor odamda havola aynan shu 10 ta xatoni ochadi', async () => {
    const { uid } = forgetful(12);
    activateSubscription(String(uid), 'start', { source: 'admin_grant' });
    const s = buildReminder(String(uid), APP)!;
    const button = s.reply_markup!.inline_keyboard[0][0];
    assert.deepEqual([button.text, button.web_app.url], ['Shu xatolarni yechish', `${APP}/mistakes?n=10`]);
    const r = await as(uid)('POST', '/api/attempts', { scope: 'mistakes', mode: 'retry_wrong', limit: 10 });
    assert.equal(r.json.questions.length, 10);
    for (const q of r.json.questions) assert.ok(s.text.includes(q.question));
  });

  test("xatosi yo'q odamga xabar ketmaydi", async () => {
    const { uid } = forgetful(0);
    assert.equal(await runReminders(TOKEN, NINE), 0);
    assert.equal(seen(uid).length, 0);
  });

  test("kuniga bitta: keyingi daqiqada ham, server qayta yonganda ham takrorlanmaydi; ertaga yana keladi", async () => {
    const { uid } = forgetful();
    await runReminders(TOKEN, NINE);
    await runReminders(TOKEN, NINE + MIN);
    await runReminders(TOKEN, NINE + 30 * MIN);
    assert.equal(seen(uid).length, 1);
    await runReminders(TOKEN, NINE + 24 * 60 * MIN);
    assert.equal(seen(uid).length, 2);
  });

  test("server o'chib turgan bo'lsa: 40 daqiqa kechiksa yuboriladi, kechqurun yuborilmaydi", async () => {
    const late = forgetful();
    assert.equal(await runReminders(TOKEN, NINE + 40 * MIN), 1);
    assert.equal(seen(late.uid).length, 1);
    const { uid } = forgetful();
    assert.equal(await runReminders(TOKEN, NINE + 8 * 60 * MIN), 0);
    assert.equal(seen(uid).length, 0);
  });

  test("vaqti o'tib ketgan soatga yoqilsa, darhol emas, ertaga keladi", async () => {
    const { uid } = forgetful();
    setReminder(String(uid), true, '09:00', NINE + 5 * MIN);
    assert.equal(getReminder(String(uid), NINE + 5 * MIN).next, 1);
    assert.equal(await runReminders(TOKEN, NINE + 6 * MIN), 0);
    assert.equal(await runReminders(TOKEN, NINE + 24 * 60 * MIN), 1);
    // Bugun xabar olgan odam vaqtni kechroqqa sursa, bugun ikkinchisi kelmaydi
    setReminder(String(uid), true, '18:00', NINE + 24 * 60 * MIN + MIN);
    assert.equal(await runReminders(TOKEN, NINE + (24 + 9) * 60 * MIN), 0);
  });

  test("botni bloklagan va bloklangan odam o'tkazib yuboriladi, boshqalarga yetadi", async () => {
    const gone = forgetful(), banned = forgetful(), fine = forgetful();
    run('UPDATE users SET is_banned = 1 WHERE id = ?', String(banned.uid));
    refuse = (_m, body) => (Number(body.chat_id) === gone.uid ? { error_code: 403, description: 'Forbidden: bot was blocked by the user' } : null);
    assert.equal(await runReminders(TOKEN, NINE), 1);
    assert.equal(seen(fine.uid).length, 1);
    assert.ok((getUser(String(gone.uid)) as any).bot_blocked_at);
    calls = [];
    await runReminders(TOKEN, NINE + 24 * 60 * MIN);
    assert.ok(!calls.some((c) => Number(c.body.chat_id) === gone.uid));
    assert.equal(seen(banned.uid).length, 0);
  });

  test("tugma eslatmani o'chiradi, xabarning o'zi yangilanadi", async () => {
    const bot = makeBot();
    const { uid } = forgetful();
    await runReminders(TOKEN, NINE);
    const m = last(uid);
    await bot.handleUpdate({ update_id: ++seq, callback_query: { id: 'c', from: person(uid), chat_instance: 'x', data: buttons(m)[1].callback_data, message: { message_id: m.id, date: 0, chat: { id: uid, type: 'private' }, text: 'x' } } } as any);
    assert.equal(getReminder(String(uid)).enabled, false);
    assert.equal(seen(uid).length, 1);
    assert.match(last(uid).text, /Eslatma o'chirildi/);
    assert.equal(await runReminders(TOKEN, NINE + 24 * 60 * MIN), 0);
  });

  test("sozlama: standart o'chiq, yoqilganda bot tasdiq yozadi, bot yopiq bo'lsa yoqilmaydi", async () => {
    const uid = newUser();
    const me = as(uid);
    assert.deepEqual((await me('GET', '/api/me/reminder')).json.reminder.enabled, false);
    const on = await me('PUT', '/api/me/reminder', { enabled: true, time: '07:30' });
    assert.deepEqual([on.json.reminder.enabled, on.json.reminder.time], [true, '07:30']);
    assert.match(last(uid).text, /Har kuni 07:30 da/);
    assert.deepEqual(labels(last(uid)), ["Eslatmani o'chirish"]);
    await me('PUT', '/api/me/reminder', { enabled: true, time: '21:00' });
    assert.equal(seen(uid).length, 1, 'vaqt almashganda yana xabar yuborilmaydi');
    for (const time of ['25:00', '9:00', '']) assert.equal((await me('PUT', '/api/me/reminder', { enabled: true, time })).status, 400, time);

    const shy = newUser();
    refuse = () => ({ error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" });
    const no = await as(shy)('PUT', '/api/me/reminder', { enabled: true, time: '09:00' });
    assert.deepEqual([no.status, no.json.code], [409, 'BOT_CLOSED']);
    assert.equal(getReminder(String(shy)).enabled, false);
  });
});

describe('F8.4 — Telegram Stars', () => {
  const price = (n: number | null) => { run("UPDATE plans SET stars_price = ? WHERE id = 'pro'", n); loadPlansFromDb(getDatabase()); };
  const flag = (on: boolean, token: string | undefined = TOKEN) => { (env as any).STARS_ENABLED = on; (env as any).TELEGRAM_BOT_TOKEN = token; };
  const pay = (uid: number, order: any, extra = {}) => ({ from: { id: uid }, id: 'q', currency: 'XTR', total_amount: 250, invoice_payload: order.id, telegram_payment_charge_id: `ch-${order.id}`, ...extra });
  after(() => { flag(false, undefined); price(null); });

  test("standart holatda o'chiq: flag yo'q yoki narx bo'sh bo'lsa usul hech qayerda ko'rinmaydi", async () => {
    assert.equal(parseEnv({ NODE_ENV: 'test' }).STARS_ENABLED, false);
    const visible = () => [starsPrices() !== null, getProvider('stars')!.isConfigured()];
    flag(true); price(null);
    assert.deepEqual(visible(), [false, false], "narx E3 hal bo'lguncha bo'sh");
    flag(false); price(250);
    assert.deepEqual(visible(), [false, false]);
    assert.doesNotMatch(plansScreen().text, /Stars/);
    flag(true);
    assert.deepEqual(starsPrices(), { pro: 250 });
    assert.ok(PROVIDERS.some((p) => p.id === 'stars'));
  });

  test('QABUL: havola XTR da, tekshiruvdan o\'tgan to\'lov tarifni bir marta ochadi', async () => {
    flag(true); price(250);
    const uid = newUser();
    const order = createOrder({ userId: String(uid), plan: 'pro', paymentMethod: 'stars' });
    const { url } = await getProvider('stars')!.createCheckout(order, '');
    assert.equal(url, `https://t.me/$invoice-${order.id}`);
    const { body } = calls.at(-1)!;
    assert.deepEqual([body.currency, body.provider_token, body.prices.length, body.prices[0].amount, body.payload], ['XTR', '', 1, 250, order.id]);
    assert.ok(body.title.length <= 32 && body.description.length <= 255);

    assert.deepEqual(validatePreCheckout(pay(uid, order)), { ok: true });
    assert.equal(validatePreCheckout(pay(uid, order, { total_amount: 1 })).ok, false);
    assert.equal(validatePreCheckout(pay(newUser(), order)).ok, false);
    assert.equal(validatePreCheckout(pay(uid, order, { currency: 'USD' })).ok, false);
    // Narx keyin o'zgarsa ham, ochilgan havoladagi summa amal qiladi
    price(400);
    for (let i = 0; i < 3; i++) assert.equal(handleSuccessfulPayment(uid, pay(uid, order)).success, true);
    const e = getEffectiveEntitlements(String(uid));
    assert.deepEqual([e.plan, e.days_left], ['pro', PRICING_PLANS.pro.durationDays]);
    assert.deepEqual([getOrder(order.id)!.status, getOrder(order.id)!.payment_method], ['completed', 'stars']);
    assert.equal(validatePreCheckout(pay(uid, order)).ok, false, 'ikkinchi marta to\'lanmaydi');
    assert.equal(sql("SELECT COUNT(*) AS c FROM events WHERE name = 'payment_done' AND user_id = ?", String(uid))[0].c, 1);
  });

  test("Stars buyurtmasini boshqa usulda arzonga to'lab bo'lmaydi, Stars so'mdagi daromadga qo'shilmaydi", async () => {
    flag(true); price(250);
    const before = getAdminStats();
    const uid = newUser();
    const order = createOrder({ userId: String(uid), plan: 'pro' });
    await getProvider('stars')!.createCheckout(order, '');
    const now = getOrder(order.id)!;
    assert.equal(now.amount, PRICING_PLANS.pro.price, "so'mdagi narx o'zgarmaydi");
    assert.equal(validatePreCheckout(pay(uid, order, { currency: 'UZS', total_amount: 250 * 100 })).ok, false);
    const plain = createOrder({ userId: String(uid), plan: 'pro' });
    assert.equal(validatePreCheckout(pay(uid, plain)).ok, false, 'Stars narxi so\'ralmagan buyurtma');
    handleSuccessfulPayment(uid, pay(uid, order));
    const stats = getAdminStats();
    assert.deepEqual([stats.totalRevenue - before.totalRevenue, stats.totalStars - before.totalStars], [0, 250]);
  });

  test('/refund: Telegram qaytargach buyurtma yopiladi, tarif olinadi, ikkinchi marta qaytmaydi', async () => {
    flag(true); price(250);
    const uid = newUser();
    const order = createOrder({ userId: String(uid), plan: 'pro' });
    await getProvider('stars')!.createCheckout(order, '');
    assert.equal((await refundStars(order.id, 'admin')).ok, false, "to'lanmagan buyurtma");
    handleSuccessfulPayment(uid, pay(uid, order));
    refuse = (m) => (m === 'refundStarPayment' ? { error_code: 400, description: 'Bad Request: USER_BOT_INVALID' } : null);
    assert.equal((await refundStars(order.id, 'admin')).ok, false);
    assert.equal(getEffectiveEntitlements(String(uid)).plan, 'pro', 'pul qaytmasa tarif ham olinmaydi');
    refuse = () => null;
    assert.equal((await refundStars(order.id, 'admin')).ok, true);
    assert.deepEqual(calls.at(-1), { method: 'refundStarPayment', body: { user_id: uid, telegram_payment_charge_id: `ch-${order.id}` } });
    assert.deepEqual([getOrder(order.id)!.status, getEffectiveEntitlements(String(uid)).plan], ['refunded', 'free']);
    assert.equal((await refundStars(order.id, 'admin')).ok, false);
  });

  test("/paysupport: yo'riqnoma, murojaat adminga boradi, ketma-ket yuborilmaydi", async () => {
    const bot = makeBot();
    const uid = newUser();
    const admin = 930001;
    const ids = env.ADMIN_TELEGRAM_IDS;
    const me = { id: uid, type: 'private' };
    try {
      (env as any).ADMIN_TELEGRAM_IDS = [];
      await say(bot, '/paysupport pul yechildi', me, person(uid));
      assert.match(last(uid).text, /To'lov bo'yicha yordam/);
      assert.doesNotMatch(last(uid).text, /<code>\/paysupport/, 'javob beradigan odam yo\'q: yozing deyilmaydi');
      (env as any).ADMIN_TELEGRAM_IDS = [String(admin)];
      await say(bot, '/paysupport', me, person(uid));
      assert.match(last(uid).text, /<code>\/paysupport/);
      const order = createOrder({ userId: String(uid), plan: 'pro' });
      await say(bot, '/paysupport pul <yechildi>, tarif ochilmadi', me, person(uid, 'Ali <x>'));
      assert.match(last(uid).text, /administratorga yetdi/);
      assert.ok(last(admin).text.includes('pul &lt;yechildi&gt;, tarif ochilmadi') && last(admin).text.includes(order.id) && last(admin).text.includes('Ali &lt;x&gt;'));
      await say(bot, '/paysupport yana', me, person(uid));
      assert.equal(seen(admin).length, 1);
    } finally { (env as any).ADMIN_TELEGRAM_IDS = ids; }
  });

  test('admin Stars narxini qo\'yadi va olib tashlaydi, bepul tarifga qo\'yib bo\'lmaydi', async () => {
    const admin = newUser();
    run("UPDATE users SET role = 'admin' WHERE id = ?", String(admin));
    const put = (id: string, starsPrice: any) => as(admin, 'admin')('PUT', `/api/admin/plans/${id}`, { starsPrice });
    price(null);
    assert.equal((await put('pro', 300)).json.plan.starsPrice, 300);
    assert.equal(PRICING_PLANS.pro.starsPrice, 300);
    assert.equal((await put('pro', null)).json.plan.starsPrice, null);
    assert.equal((await put('free', 5)).status, 400);
    assert.equal((await put('pro', 0)).status, 400);
  });
});

describe('F8.5 — Shikoyat', () => {
  const reporters = (quizId: string, n: number) => { let r; for (let i = 0; i < n; i++) r = reportQuiz(String(newUser()), quizId, 'copyright', 'darslikdan olingan'); return r!; };
  const listed = (id: string) => [
    searchPublicQuizzes({ limit: 500 }).some((q) => q.id === id),
    getFeaturedQuizzes(500).some((q) => q.id === id),
  ];
  const publicQuiz = () => { const q = makeQuiz(newUser(), { visibility: 'public', n: 20 }); return q; };

  test('QABUL: uchta turli odam shikoyat qilsa, test kutubxonadan yashirinadi, admin rad etsa qaytadi', () => {
    const quiz = publicQuiz();
    assert.deepEqual(listed(quiz.id), [true, true]);
    const one = String(newUser());
    for (let i = 0; i < 5; i++) reportQuiz(one, quiz.id, 'spam');
    assert.equal(reporters(quiz.id, 1).hidden, false);
    assert.deepEqual(listed(quiz.id), [true, true], 'bir odamning takroriy shikoyati bitta');
    const count = countPublicQuizzes()['Umumiy'];
    assert.equal(reporters(quiz.id, 1).hidden, true);
    assert.deepEqual(listed(quiz.id), [false, false]);
    assert.equal(countPublicQuizzes()['Umumiy'] ?? 0, count - 1, 'fanlar soni ham mos');
    // Havolasi va guruh xonasi ishlayveradi: uch kishi butun guruhning imtihonini to'xtatib qo'ya olmaydi
    assert.equal(canViewQuiz(getQuizRow(quiz.id), { uid: 'begona' }), true);
    const report = getReportedQuizzes().find((r) => r.quiz_id === quiz.id);
    assert.equal(Boolean(report.unlisted), true);
    assert.equal(resolveReport(report.report_id, 'dismiss', 'admin'), true);
    assert.deepEqual(listed(quiz.id), [true, true]);
    assert.ok(getReportedQuizzes(500).filter((r) => r.quiz_id === quiz.id).every((r) => r.report_status === 'resolved'), 'bitta qaror hamma ochiq shikoyatni yopadi');
  });

  test("admin yashirsa, test havoladan ham yopiladi va o'zi qaytmaydi", () => {
    const quiz = publicQuiz();
    reporters(quiz.id, 3);
    resolveReport(getReportedQuizzes().find((r) => r.quiz_id === quiz.id).report_id, 'hide', 'admin');
    assert.deepEqual(listed(quiz.id), [false, false]);
    assert.equal(canViewQuiz(getQuizRow(quiz.id), { uid: 'begona' }), false);
  });
  const getQuizRow = (id: string) => sql('SELECT * FROM quizzes WHERE id = ?', id)[0];
});

describe("F8.6 — O'lchov", () => {
  test('voqealar yoziladi: imtihon boshlandi va tugadi, demo odam sanalmaydi, xato ishni to\'xtatmaydi', async () => {
    const uid = newUser();
    const quiz = makeQuiz(newUser());
    const { json } = await as(uid)('POST', '/api/attempts', { quizId: quiz.id });
    await as(uid)('POST', `/api/attempts/${json.attempt.id}/finish`, { answersGiven: [0, 0, 0, 0] });
    await as(uid)('POST', `/api/attempts/${json.attempt.id}/finish`, { answersGiven: [0, 0, 0, 0] });
    assert.deepEqual(sql('SELECT name FROM events WHERE user_id = ? ORDER BY id', String(uid)).map((r) => r.name), ['quiz_start', 'quiz_finish']);
    assert.equal(getUserAttempts(String(uid)).length, 1);
    track('quiz_start', 'demo_1');
    assert.equal(sql("SELECT COUNT(*) AS c FROM events WHERE user_id = 'demo_1'")[0].c, 0);
    assert.doesNotThrow(() => track('quiz_start', { yaroqsiz: true } as any));
    assert.ok(!sql('SELECT props FROM events').some((r) => /Savol|to'g'ri/.test(r.props || '')), 'savol matni yozilmaydi');
  });

  test('voronka va 1, 7 kunlik qaytish: Toshkent kunlari, kuni tugamaganlar kutiladi', () => {
    run('DELETE FROM events');
    const add = (user: string | null, name: string, at: string) => run('INSERT INTO events (name, user_id, created_at) VALUES (?, ?, ?)', name, user, at);
    const now = Date.parse('2026-12-25T06:00:00Z');
    // a: 10-dekabr keldi, 11-da (Toshkent: 10-dekabr 20:00 UTC) va 17-da qaytdi
    add('a', 'file_upload', '2026-12-10 08:00:00'); add('a', 'quiz_start', '2026-12-10 20:00:00'); add('a', 'quiz_start', '2026-12-17 08:00:00');
    // b: 10-dekabr keldi, 12-da qaytdi: 1-kunga ham, 7-kunga ham kirmaydi
    add('b', 'file_upload', '2026-12-10 09:00:00'); add('b', 'quiz_start', '2026-12-12 09:00:00');
    // c: kecha keldi, 1-kuni bugun, hali tugamagan
    add('c', 'file_upload', '2026-12-24 09:00:00');
    add(null, 'file_upload', '2026-12-24 09:00:00');
    // d: davrdan oldin kelgan
    add('d', 'file_upload', '2026-10-01 09:00:00'); add('d', 'quiz_start', '2026-10-02 09:00:00');
    const r = usageReport(30, now);
    assert.deepEqual(r.funnel.map((s) => s.name), [...EVENTS]);
    assert.deepEqual(r.funnel.slice(0, 3).map((s) => [s.people, s.times]), [[3, 4], [0, 0], [2, 3]]);
    assert.deepEqual([r.day1, r.day7], [{ size: 2, back: 1 }, { size: 2, back: 1 }]);
    assert.equal(usageReport(90, now).day1.size, 3);
  });

  test('hisobot faqat adminga', async () => {
    const uid = newUser(), admin = newUser();
    run("UPDATE users SET role = 'admin' WHERE id = ?", String(admin));
    assert.equal((await as(uid)('GET', '/api/admin/usage')).status, 403);
    const r = await as(admin, 'admin')('GET', '/api/admin/usage?days=7');
    assert.deepEqual([r.status, r.json.days, r.json.funnel.length], [200, 7, EVENTS.length]);
  });
});

test("F8 bot matnlarida emoji, undov va'dalar yo'q", () => {
  const bad = everything.filter((t) => EMOJI.test(t) || /cheksiz|mutlaqo|100% (aniq|kafolat)/i.test(t));
  assert.deepEqual(bad, []);
  assert.ok(everything.length > 30);
});
