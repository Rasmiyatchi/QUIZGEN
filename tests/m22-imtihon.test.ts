/**
 * M22 — v6/F1: haqiqiy imtihondek. Savol sonini tanlash, butun fayldan imtihon, xona sozlamasi, fayl bo'yicha limit.
 * Marshrutlar shu jarayonda ko'tariladi. Limit va o'chirish yo'llari server.ts da, ular alohida serverda tekshiriladi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import {
  countUserFiles, createQuiz, deleteQuiz, dropTemporary, getAttempt, getDashboard, getDatabase, getQuiz, getQuizLeaderboard, getUserAttempts, getUserQuizzes,
  initDatabase, keepTemporary, saveQuizToLibrary, TEMPORARY_MS, upsertUser,
} from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { partsScreen, quizScreen, readyScreen } from '../src/bot/cards.ts';
import { activateSubscription } from '../src/lib/entitlements.ts';
import { env } from '../src/lib/env.ts';
import { PLAN_ENTITLEMENTS } from '../src/lib/plan-defaults.ts';
import { getRoom, joinRoom, openRoom, roomTop } from '../src/lib/rooms.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { createAttemptsRouter } from '../src/routes/attempts.ts';
import { createRoomsRouter } from '../src/routes/rooms.ts';
import { stopRooms } from '../src/services/room-board.ts';
import { QuizCreationService } from '../src/services/quiz-creation.service.ts';
import { examSize, MAX_TOGETHER, minutesFor, parseRoomParam, roomParam } from '../shared/exam.ts';
import { api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const realFetch = globalThis.fetch;
const sql = (q: string, ...args: any[]) => getDatabase().prepare(q).all(...args) as any[];

let seq = 0;
let USER = 980000;
const newUser = (paid = false) => {
  const uid = String(++USER);
  upsertUser({ id: uid, first_name: `Talaba ${uid}`, role: 'student' });
  if (paid) activateSubscription(uid, 'start', { source: 'payment' });
  return uid;
};
const questions = (n: number, tag = '') => Array.from({ length: n }, (_, i) => ({ question: `${tag}${i + 1}-savol?`, options: ["to'g'ri", 'ikki', 'uch', "to'rt"], correctAnswer: 0 }));
function makeQuiz(owner: string, n: number, o: { minutes?: number; title?: string; visibility?: string; bundle?: string } = {}) {
  const id = `m22-${++seq}`;
  return createQuiz({
    id, slug: `${id}-slug`, user_id: owner, title: o.title || `Test ${seq}`, source_type: 'manual', visibility: o.visibility || 'unlisted', status: 'published',
    total_questions: n, time_limit_minutes: o.minutes ?? 0, bundle_id: o.bundle,
  } as any, questions(n, `${seq}/`) as any);
}

let http: Server;
let base = '';
const as = (uid: string) => async (method: string, path: string, body?: any) => {
  const r = await realFetch(base + path, { method, headers: { Authorization: `Bearer ${createAccessToken({ uid, role: 'student', plan: 'free' } as any)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, json: JSON.parse(text) as any, text };
};
type Call = ReturnType<typeof as>;
const start = async (call: Call, body: any) => { const r = await call('POST', '/api/attempts', body); assert.equal(r.status, 200, r.text); return r; };
const asked = (r: { json: any }) => (r.json.questions || r.json.quiz.questions).map((q: any) => q.question as string);
/** Hammasiga to'g'ri javob, wrong tasiga xato: variantlar aralashgan bo'lsa ham matnidan topiladi */
async function finish(call: Call, r: { json: any }, wrong = 0) {
  const answersGiven = r.json.questions.map((q: any, i: number) => { const right = q.options.indexOf("to'g'ri"); return i < wrong ? (right + 1) % q.options.length : right; });
  const done = await call('POST', `/api/attempts/${r.json.attempt.id}/finish`, { answersGiven, timeSpentSeconds: 60 });
  assert.equal(done.status, 200, done.text);
  return done.json.attempt;
}

before(async () => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_USERNAME: 'qbot', APP_URL: APP });
  const app = express().use(express.json());
  app.use('/api/rooms', createRoomsRouter({ botToken: '' }));
  app.use('/api/attempts', createAttemptsRouter({ botToken: '' }));
  await new Promise<void>((done) => { http = app.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
after(() => { stopRooms(); http.close(); });

describe('F1.1 — Nechta savol va qaysilari', () => {
  test("1197 savoldan 30 tasi: takrorsiz, sahifa yangilansa ham o'sha 30 tasi, natija ham shular bo'yicha", async () => {
    const uid = newUser();
    const call = as(uid);
    const quiz = makeQuiz(uid, 1197);
    const r = await start(call, { quizId: quiz.id, mode: 'exam', count: 30, restart: true });
    const first = asked(r);
    assert.equal(first.length, 30);
    assert.equal(new Set(first).size, 30);
    assert.doesNotMatch(r.text, /correct/i, 'javoblar imtihon tugamaguncha chiqmaydi');

    const active = await call('GET', `/api/attempts/active/${quiz.id}`);
    assert.deepEqual(asked(active), first);
    assert.deepEqual(active.json.questions, r.json.questions, "variantlar tartibi ham o'zgarmaydi");
    assert.deepEqual(asked(await call('GET', `/api/attempts/${r.json.attempt.id}`)), first);

    const result = await finish(call, r, 6);
    assert.deepEqual([result.score, result.total, result.percentage], [24, 30, 80]);
    const opened = await call('GET', `/api/attempts/${result.id}`);
    assert.deepEqual(asked(opened), first);
    assert.equal(opened.json.attempt.partial, true);
    // Yana boshlansa, boshqa savollar tushadi
    assert.notDeepEqual([...asked(await start(call, { quizId: quiz.id, count: 30, restart: true }))].sort(), [...first].sort());
  });

  test("parametrsiz so'rov avvalgidek: hamma savol o'z tartibida, testning o'z vaqti, reytingga kiradi", async () => {
    const uid = newUser();
    const call = as(uid);
    const quiz = makeQuiz(uid, 25, { minutes: 20 });
    const r = await start(call, { quizId: quiz.id, mode: 'exam', restart: true });
    assert.deepEqual(asked(r), questions(25, `${seq}/`).map((q) => q.question));
    assert.ok(r.json.questions.every((q: any) => q.options[0] === "to'g'ri"), 'variantlar aralashmagan');
    assert.equal(r.json.attempt.time_limit_minutes, 20);
    for (const key of ['partial', 'setup', 'room_id']) assert.equal(key in r.json.attempt, false, key);
    await finish(call, r);
    assert.equal(getQuizLeaderboard(quiz.id).length, 1);
  });

  test("so'ralgani testdagidan ko'p bo'lsa, xato emas: hammasi olinadi", async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 12);
    const r = await start(as(uid), { quizId: quiz.id, count: 500 });
    assert.equal(new Set(asked(r)).size, 12);
    assert.equal('partial' in r.json.attempt, false);
  });

  test("hali tushmaganlari oldin: hamma savol bir martadan tushmaguncha takrorlanmaydi", async () => {
    const uid = newUser();
    const call = as(uid);
    const quiz = makeQuiz(uid, 100);
    const shown: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await start(call, { quizId: quiz.id, count: 30, pick: 'unseen', restart: true });
      shown.push(...asked(r));
      await finish(call, r);
    }
    assert.equal(new Set(shown).size, 90);
    const info = await call('GET', `/api/attempts/setup?ids=${quiz.id}`);
    assert.deepEqual([info.json.total, info.json.unseen], [100, 10]);
    const fourth = asked(await start(call, { quizId: quiz.id, count: 30, pick: 'unseen', restart: true }));
    assert.equal(new Set([...shown, ...fourth]).size, 100, "qolgan 10 tasi to'rtinchisida tushadi");
    assert.equal(new Set(fourth).size, 30);
  });

  test("xato qilinganlari oldin: pullik tarifda, bepulda 402", async () => {
    const free = newUser();
    const quiz = makeQuiz(free, 60, { visibility: 'public' });
    const denied = await as(free)('POST', '/api/attempts', { quizId: quiz.id, count: 20, pick: 'weak' });
    assert.equal(denied.status, 402);

    const uid = newUser(true);
    const call = as(uid);
    const first = await start(call, { quizId: quiz.id, count: 20 });
    const wrong = asked(first).slice(0, 5);
    await finish(call, first, 5);
    const info = await call('GET', `/api/attempts/setup?ids=${quiz.id}`);
    assert.deepEqual([info.json.mistakes, info.json.weakOpen], [5, true]);
    const next = asked(await start(call, { quizId: quiz.id, count: 20, pick: 'weak', restart: true }));
    assert.equal(new Set(next).size, 20);
    for (const q of wrong) assert.ok(next.includes(q), q);
  });

  test("oraliq: faqat shu savollar, tashqarisi va teskarisi rad etiladi", async () => {
    const uid = newUser();
    const call = as(uid);
    const quiz = makeQuiz(uid, 300);
    const number = (q: string) => Number(/(\d+)-savol/.exec(q)![1]);
    const whole = asked(await start(call, { quizId: quiz.id, from: 101, to: 200, restart: true })).map(number);
    assert.deepEqual(whole, Array.from({ length: 100 }, (_, i) => 101 + i), "sonsiz oraliq o'z tartibida tushadi");
    const some = asked(await start(call, { quizId: quiz.id, from: 101, to: 200, count: 30, restart: true })).map(number);
    assert.equal(new Set(some).size, 30);
    assert.ok(some.every((n: number) => n >= 101 && n <= 200));
    const outside = await call('POST', '/api/attempts', { quizId: quiz.id, from: 301 });
    assert.deepEqual([outside.status, outside.json.code], [400, 'NO_QUESTIONS']);
    assert.equal((await call('POST', '/api/attempts', { quizId: quiz.id, from: 200, to: 101 })).status, 400);
    assert.equal((await call('POST', '/api/attempts', { quizId: quiz.id, count: 0 })).status, 400);
  });

  test("vaqt testnikining o'rniga olinadi, 0 bo'lsa chegara yo'q", async () => {
    const uid = newUser();
    const call = as(uid);
    const quiz = makeQuiz(uid, 40, { minutes: 60 });
    const short = await start(call, { quizId: quiz.id, count: 20, minutes: 15 });
    assert.ok(Math.abs(short.json.attempt.time_left_seconds - 900) <= 2);
    const free = await start(call, { quizId: quiz.id, minutes: 0, restart: true });
    assert.equal(getAttempt(free.json.attempt.id)!.deadline_at ?? null, null);
    assert.equal((await call('POST', '/api/attempts', { quizId: quiz.id, minutes: 9999 })).status, 400);
  });

  test("test reytingiga faqat to'liq imtihon kiradi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 40, { minutes: 30, visibility: 'public' });
    const names = () => getQuizLeaderboard(quiz.id).length;
    for (const setup of [{ count: 20 }, { from: 1, to: 39 }, { minutes: 0 }, { minutes: 31 }]) {
      const call = as(newUser());
      const r = await start(call, { quizId: quiz.id, ...setup });
      assert.equal(r.json.attempt.partial, true, JSON.stringify(setup));
      await finish(call, r);
    }
    assert.equal(names(), 0);
    // Hamma savol, vaqti ham testdagidan ko'p emas: bu to'liq imtihon
    const call = as(newUser());
    await finish(call, await start(call, { quizId: quiz.id, count: 40, minutes: 25 }));
    assert.equal(names(), 1);
  });

  test("birovning yopiq testidan sozlama ham, imtihon ham olib bo'lmaydi", async () => {
    const quiz = makeQuiz(newUser(), 30, { visibility: 'private' });
    const call = as(newUser());
    assert.equal((await call('GET', `/api/attempts/setup?ids=${quiz.id}`)).status, 403);
    assert.equal((await call('POST', '/api/attempts', { quizId: quiz.id, count: 20 })).status, 403);
    assert.equal((await call('GET', "/api/attempts/setup?ids=yo'q")).status, 404);
  });
});

describe('F1.2 — Butun fayldan bitta imtihon', () => {
  const was = { ...PLAN_ENTITLEMENTS.free };
  after(() => { Object.assign(PLAN_ENTITLEMENTS.free, was); });
  const split = (uid: string, n: number, title = 'Tarix') => {
    Object.assign(PLAN_ENTITLEMENTS.free, { max_questions: 50 });
    const r = QuizCreationService.publish({ userId: uid, title, questions: questions(n) as any });
    Object.assign(PLAN_ENTITLEMENTS.free, was);
    return r.parts!;
  };

  test("qismlarning bundle_id si bir xil, bo'linmagan testda yo'q", () => {
    const uid = newUser();
    const parts = split(uid, 130);
    const bundles = parts.map((p) => getQuiz(p.id)!.bundle_id);
    assert.equal(parts.length, 3);
    assert.ok(bundles[0]);
    assert.equal(new Set(bundles).size, 1);
    assert.equal(getQuiz(split(uid, 10)[0].id)!.bundle_id ?? null, null);
  });

  test("butun fayldan 30 savol: hamma qismdan tushadi, yangilansa o'zgarmaydi, nomi faylniki, xatosi qayta yechiladi", async () => {
    const uid = newUser(true);
    const call = as(uid);
    const parts = split(uid, 1000);
    // Qaysi qismidan ochilsa ham butun fayl, fayldagi tartibda
    const { file } = (await call('GET', `/api/attempts/setup?ids=${parts[3].id}`)).json;
    assert.deepEqual([file.title, file.total, file.ids], ['Tarix', 1000, parts.map((p) => p.id)]);
    assert.ok(file.ids.length <= MAX_TOGETHER);

    const body = { scope: 'bundle', quizIds: file.ids, mode: 'exam', restart: true };
    assert.deepEqual(asked(await start(call, body)), questions(1000).map((q) => q.question), 'sonsiz: butun fayl tartibi bilan');
    const r = await start(call, { ...body, count: 30 });
    const list = asked(r);
    assert.equal(new Set(list).size, 30);
    assert.doesNotMatch(r.text, /correct/i);
    const from = new Set(getAttempt(r.json.attempt.id)!.question_order!.map((o: any) => sql('SELECT quiz_id FROM questions WHERE id = ?', o.id)[0].quiz_id));
    assert.ok(from.size > 3, `${from.size} qismdan tushdi`);
    const active = await call('GET', `/api/attempts/active/bundle?ids=${file.ids.join(',')}`);
    assert.deepEqual([asked(active), active.json.attempt.quiz_title], [list, 'Tarix']);
    assert.equal(sql("SELECT COUNT(*) n FROM attempts WHERE user_id = ? AND status = 'in_progress'", uid)[0].n, 1, 'eskisi bekor qilingan');

    const result = await finish(call, r, 4);
    assert.deepEqual([result.score, result.total], [26, 30]);
    const opened = await call('GET', `/api/attempts/${result.id}`);
    assert.deepEqual([opened.json.quiz.title, asked(opened)], ['Tarix', list]);
    assert.equal(getQuizLeaderboard(parts[0].id).length, 0, 'qism reytingiga kirmaydi');
    // Xatolar o'z testiga yozilgan
    assert.equal(sql('SELECT COUNT(*) n FROM user_mistakes WHERE user_id = ? AND resolved_at IS NULL', uid)[0].n, 4);

    const again = await start(call, { scope: 'bundle', mode: 'retry_wrong', retryWrongFromAttemptId: result.id });
    assert.deepEqual([...asked(again)].sort(), list.slice(0, 4).sort());
    assert.equal(getUserAttempts(uid)[0].quiz_title!.startsWith('Tarix'), true);
  });

  test("o'zi tanlagan testlar birga yechiladi, yopiq yoki yo'q testli ro'yxat rad etiladi", async () => {
    const uid = newUser();
    const call = as(uid);
    const [a, b] = [makeQuiz(uid, 15, { title: 'Fizika', minutes: 10 }), makeQuiz(uid, 15, { title: 'Kimyo', minutes: 20 })];
    const info = (await call('GET', `/api/attempts/setup?ids=${a.id},${b.id}`)).json;
    assert.deepEqual([info.title, info.total, info.minutes, info.file], ['Fizika va yana 1 ta test', 30, 30, null]);
    assert.equal(asked(await start(call, { scope: 'bundle', quizIds: [a.id, b.id], count: 20 })).length, 20);
    const closed = makeQuiz(newUser(), 5, { visibility: 'private' });
    for (const other of [closed.id, "yo'q"]) assert.equal((await call('POST', '/api/attempts', { scope: 'bundle', quizIds: [a.id, other] })).status, 404);
    assert.equal((await call('POST', '/api/attempts', { scope: 'bundle' })).status, 400);
  });

  test("eski qismlar nomidagi oraliqqa qarab bog'lanmaydi, begonaga ham butun fayl taklif qilinmaydi", async () => {
    const uid = newUser();
    const old = ['1–50: Tarix', '51–100: Tarix'].map((title) => makeQuiz(uid, 50, { title }));
    assert.equal((await as(uid)('GET', `/api/attempts/setup?ids=${old[0].id}`)).json.file, null);
    const parts = split(uid, 100);
    assert.equal((await as(newUser())('GET', `/api/attempts/setup?ids=${parts[0].id}`)).json.file, null);
  });

  test("birga yechilgan testlardan biri o'chirilsa ham natija ochiladi", async () => {
    const uid = newUser();
    const call = as(uid);
    const [a, b] = [makeQuiz(uid, 10), makeQuiz(uid, 10)];
    const r = await start(call, { scope: 'bundle', quizIds: [a.id, b.id] });
    await finish(call, r);
    assert.ok(deleteQuiz(b.id, uid) && deleteQuiz(a.id, uid));
    const opened = await call('GET', `/api/attempts/${r.json.attempt.id}`);
    assert.equal(opened.json.quiz.questions.length, 20);
  });
});

describe('F1.3 — Guruh xonasi sozlamasi', () => {
  let chatId = -100500;
  const percents = (id: string) => roomTop(id, 10).top.map((p) => p.percentage);
  const view = async (uid: string, id: string) => (await as(uid)('GET', `/api/rooms/${id}`)).json.room;

  test("xonada hammaga bir xil son, savollari har xil; reytingga faqat xonada boshlangan imtihon kiradi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 300, { minutes: 240, visibility: 'public' });
    const room = openRoom(quiz.id, --chatId, owner, { count: 30, minutes: 24 });
    const [a, b] = [newUser(), newUser()];
    const v = await view(a, room.id);
    assert.deepEqual([v.total, v.outOf, v.minutes, v.own], [30, 300, 24, true]);

    // Xonadan tashqaridagi imtihonlar hisobga olinmaydi: qisqasi ham, to'lig'i ham
    for (const body of [{ count: 30, minutes: 24 }, {}]) await finish(as(a), await start(as(a), { quizId: quiz.id, ...body }));
    assert.equal((await as(a)('POST', `/api/rooms/${room.id}/join`)).json.room.me, null);

    joinRoom(getRoom(room.id)!, b);
    // Odam o'zicha boshqa son so'rasa ham xonaniki ishlaydi
    const [ra, rb] = [await start(as(a), { quizId: quiz.id, roomId: room.id, count: 5, minutes: 600 }), await start(as(b), { quizId: quiz.id, roomId: room.id })];
    for (const r of [ra, rb]) assert.deepEqual([r.json.questions.length, r.json.attempt.time_limit_minutes, r.json.attempt.room_id], [30, 24, room.id]);
    assert.notDeepEqual([...asked(ra)].sort(), [...asked(rb)].sort());
    await finish(as(a), ra, 3);
    await finish(as(b), rb, 6);
    assert.deepEqual(percents(room.id), [90, 80]);
    // Ikkinchi urinish reytingni o'zgartirmaydi
    await finish(as(b), await start(as(b), { quizId: quiz.id, roomId: room.id }));
    assert.deepEqual(percents(room.id), [90, 80]);
    const opened = await as(a)('GET', `/api/attempts/${ra.json.attempt.id}`);
    assert.equal(opened.json.room.place, 1);
    assert.equal((await view(a, room.id)).hardest, null, "savollar har xil: «eng ko'p xato» savoli aytilmaydi");
  });

  test("oddiy xonaga qisqa imtihon kirmaydi, to'liq imtihon kiradi", async () => {
    const quiz = makeQuiz(newUser(), 40, { visibility: 'public' });
    const room = openRoom(quiz.id, --chatId, null);
    const uid = newUser();
    await as(uid)('POST', `/api/rooms/${room.id}/join`);
    await finish(as(uid), await start(as(uid), { quizId: quiz.id, count: 20 }));
    assert.deepEqual(percents(room.id), []);
    await finish(as(uid), await start(as(uid), { quizId: quiz.id }), 4);
    assert.deepEqual(percents(room.id), [90]);
  });

  test("odam kirgan xonaning sozlamasi o'zgarmaydi, boshqa testning xonasi bilan boshlab bo'lmaydi", async () => {
    const owner = newUser();
    const [quiz, other] = [makeQuiz(owner, 100), makeQuiz(owner, 100)];
    const room = openRoom(quiz.id, --chatId, owner, { count: 20 });
    assert.equal(openRoom(quiz.id, chatId, owner, { count: 50 }).count, 50, "hali hech kim kirmagan: o'zgaradi");
    joinRoom(getRoom(room.id)!, newUser());
    assert.equal(openRoom(quiz.id, chatId, owner, { count: 20 }).count, 50);
    for (const roomId of [room.id, "yo'q"]) assert.equal((await as(owner)('POST', '/api/attempts', { quizId: other.id, roomId })).status, 404);
  });

  test("havola qiymati: sozlama ketadi va qaytib o'qiladi, Telegram sig'imiga sig'adi", () => {
    const id = '123e4567-e89b-42d3-a456-426614174000';
    for (const setup of [{}, { count: 30 }, { count: 30, minutes: 24 }, { minutes: 90 }, { count: 9999, minutes: 0 }]) {
      const param = roomParam(id, setup);
      assert.match(param, /^[A-Za-z0-9_-]{1,64}$/);
      assert.deepEqual(parseRoomParam(param), { quizId: id, count: undefined, minutes: undefined, ...setup });
    }
    assert.equal(roomParam(id), `quiz_${id}`, "sozlamasiz havola avvalgidek");
    assert.equal(parseRoomParam('boshqa_narsa'), null);
    assert.deepEqual([minutesFor(240, 300, 30), minutesFor(0, 300, 30), minutesFor(10, 300, 1)], [24, 0, 1]);
    assert.deepEqual([examSize(300, 30, 24), examSize(300), examSize(20, 30)], ['300 savoldan 30 tasi, 24 daqiqa', '300 savol', '20 savol']);
  });

  test("botda: katta testda avval son tanlanadi, guruhdagi xabar savollar har xil tushishini aytadi", async () => {
    const sent: { method: string; body: any }[] = [];
    const bot = createBot({ token: TOKEN, appUrl: APP, botInfo: { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot' } as any });
    bot.api.config.use(async (_prev, method, payload) => { sent.push({ method, body: payload }); return { ok: true, result: { message_id: ++seq, date: 0, chat: { id: 1 }, text: '' } } as any; });
    const owner = newUser();
    const quiz = makeQuiz(owner, 300, { minutes: 240 });
    const from = { id: Number(owner), is_bot: false, first_name: 'Dilnoza' };
    const small = quizScreen(getQuiz(makeQuiz(owner, 20).id)!, { uid: owner, appUrl: APP } as any);
    assert.match(JSON.stringify(small), /startgroup=quiz_/, 'kichik testda tugma darhol guruhni tanlatadi');

    await bot.handleUpdate({ update_id: ++seq, callback_query: { id: '1', from, chat_instance: '1', data: `q:room:${quiz.id}`, message: { message_id: 5, date: 1, chat: { id: from.id, type: 'private' }, text: 'x' } } } as any);
    const shown = sent.find((c) => c.body.reply_markup?.inline_keyboard?.flat().some((b: any) => /startgroup/.test(b.url || '')))!.body;
    const buttons = shown.reply_markup.inline_keyboard.flat();
    assert.deepEqual(buttons.map((b: any) => b.text).slice(0, 4), ['20 savol, 16 daqiqa', '30 savol, 24 daqiqa', '50 savol, 40 daqiqa', 'Hammasi: 300 savol, 240 daqiqa']);

    const param = new URL(buttons[1].url).searchParams.get('startgroup');
    sent.length = 0;
    const text = `/start@qbot ${param}`;
    await bot.handleUpdate({ update_id: ++seq, message: { message_id: ++seq, date: 0, from, chat: { id: --chatId, type: 'supergroup', title: '101' }, text, entities: [{ type: 'bot_command', offset: 0, length: 11 }] } } as any);
    const room = sql('SELECT * FROM rooms WHERE quiz_id = ?', quiz.id)[0];
    assert.deepEqual([room.count, room.minutes], [30, 24]);
    const message = sent.find((c) => c.method === 'sendMessage')!.body.text;
    assert.match(message, /300 savoldan 30 tasi, 24 daqiqa/);
    assert.match(message, /Savollar har kimda har xil tushadi/);
  });
});

describe('F1.4 — Limit fayl bo\'yicha', () => {
  const was = { ...PLAN_ENTITLEMENTS.free };
  beforeEach(() => { Object.assign(PLAN_ENTITLEMENTS.free, was, { max_questions: 50, max_quizzes: 3 }); });
  after(() => { Object.assign(PLAN_ENTITLEMENTS.free, was); });
  const publish = (userId: string, n: number, extra = {}) => QuizCreationService.publish({ userId, title: 'Tarix', questions: questions(n) as any, ...extra });
  const later = () => Date.now() + TEMPORARY_MS + 1000;

  test("bitta fayldan chiqqan qismlar bitta hisoblanadi", () => {
    const uid = newUser();
    assert.deepEqual([publish(uid, 5), publish(uid, 200), publish(uid, 5)].map((r) => r.parts!.length), [1, 4, 1]);
    assert.equal(countUserFiles(uid), 3);
    assert.equal(publish(uid, 5).quizLimit, true, "ruxsat so'ralmasa, saqlanmaydi");
  });

  test("saqlab qo'yilgan va begona testlar limitga kirmaydi", async () => {
    const owner = newUser();
    const uid = newUser();
    for (let i = 0; i < 4; i++) {
      const quiz = makeQuiz(owner, 3, { visibility: 'public' });
      saveQuizToLibrary(uid, quiz.id);
      await finish(as(uid), await start(as(uid), { quizId: quiz.id }));
    }
    assert.equal(countUserFiles(uid), 0);
    assert.equal(publish(uid, 5).parts![0].expires_at ?? null, null);
  });

  test("4-fayl yo'qolmaydi: test tuziladi, yechiladi, 24 soatdan keyin o'chadi, natijasi qoladi", async () => {
    const uid = newUser();
    for (let i = 0; i < 3; i++) publish(uid, 5);
    const r = publish(uid, 130, { temporary: true });
    assert.equal(r.parts!.length, 3);
    const [part] = r.parts!;
    assert.ok(Math.abs(part.expires_at! - Date.now() - TEMPORARY_MS) < 5000);
    const call = as(uid);
    const done = await finish(call, await start(call, { quizId: part.id }));
    assert.ok((await call('GET', `/api/attempts/${done.id}`)).json.quiz.expires_at, 'egasi natijada ham eslatmani ko\'radi');
    assert.ok(getDashboard(uid).quizzes.some((q: any) => q.expiresAt));

    dropTemporary();
    assert.equal(getUserQuizzes(uid).length, 6, 'muddati kelmagan');
    assert.ok(dropTemporary(later()) >= 3);
    assert.deepEqual([getUserQuizzes(uid).length, countUserFiles(uid)], [3, 3]);
    const opened = await call('GET', `/api/attempts/${done.id}`);
    assert.equal(opened.json.quiz.questions.length, 50);
    assert.equal('expires_at' in opened.json.quiz, false);
  });

  test("bot: qachon o'chishi va ikkita yo'l aytiladi, oddiy testda bunday yozuv yo'q", () => {
    const uid = newUser();
    const v = { uid, appUrl: APP, chatType: 'private' } as any;
    const kept = getQuiz(publish(uid, 5).quiz!.id)!;
    for (let i = 0; i < 2; i++) publish(uid, 5);
    const one = getQuiz(publish(uid, 5, { temporary: true }).quiz!.id)!;
    const many = publish(uid, 100, { temporary: true });
    for (const screen of [readyScreen(one, v), quizScreen(one, v), partsScreen(many.parts!, 'Tarix', many.notice!, v)]) {
      assert.match(screen.text, /vaqtincha turibdi: \d{1,2}-[a-z]+, \d\d:\d\d da o'chadi\. Natijangiz tarixda qoladi/);
      const buttons = (screen.reply_markup as any).inline_keyboard.flat();
      assert.equal(buttons.find((b: any) => b.text === "Eskisini o'chirish").web_app.url, `${APP}/library?tab=mine`);
      assert.equal(buttons.find((b: any) => b.text === "Tarifni ko'rish").callback_data, 'view_plans');
    }
    assert.doesNotMatch(JSON.stringify([readyScreen(kept, v), quizScreen(kept, v)]), /vaqtincha|Eskisini/);
    // Boshqa odam testni ochsa, egasining limiti unga aytilmaydi
    assert.doesNotMatch(quizScreen(one, { ...v, uid: newUser() }).text, /vaqtincha/);
  });

  test("joy bo'shasa yoki tarif olinsa, vaqtincha test saqlanib qoladi", () => {
    const uid = newUser();
    const [old] = [0, 1, 2].map(() => publish(uid, 5).quiz!);
    const temporary = publish(uid, 130, { temporary: true });
    assert.deepEqual(keepTemporary(uid), [], 'joy hali yo\'q');
    deleteQuiz(old.id, uid);
    assert.deepEqual(keepTemporary(uid), ['Tarix']);
    assert.ok(temporary.parts!.every((p) => !getQuiz(p.id)!.expires_at));
    assert.equal(countUserFiles(uid), 3);

    const more = publish(uid, 5, { temporary: true }).quiz!;
    activateSubscription(uid, 'start', { source: 'payment' });
    assert.equal(getQuiz(more.id)!.expires_at ?? null, null);
  });

  test("yechilayotgan vaqtincha test imtihon o'rtasida o'chmaydi", async () => {
    const uid = newUser();
    for (let i = 0; i < 3; i++) publish(uid, 5);
    const quiz = publish(uid, 5, { temporary: true }).quiz!;
    const r = await start(as(uid), { quizId: quiz.id });
    dropTemporary(later());
    assert.equal(getUserQuizzes(uid).length, 4);
    await finish(as(uid), r);
    dropTemporary(later());
    assert.equal(getUserQuizzes(uid).length, 3);
  });

  test("limit pasaytirilganda ortiqcha testlarga tegilmaydi, faqat yangisi to'xtaydi", () => {
    const uid = newUser();
    Object.assign(PLAN_ENTITLEMENTS.free, { max_quizzes: 20 });
    for (let i = 0; i < 6; i++) publish(uid, 5);
    Object.assign(PLAN_ENTITLEMENTS.free, { max_quizzes: 3 });
    dropTemporary(later());
    assert.equal(getUserQuizzes(uid).length, 6);
    assert.equal(publish(uid, 5).quizLimit, true);
  });

  test("vaqtincha testlar soni ham cheklangan: disk to'lib ketmaydi", () => {
    const uid = newUser();
    for (let i = 0; i < 3; i++) publish(uid, 5);
    for (let i = 0; i < 3; i++) assert.equal(publish(uid, 5, { temporary: true }).success, true);
    assert.equal(publish(uid, 5, { temporary: true }).quizLimit, true);
  });
});

describe('F1.4 — HTTP: saqlash va o\'chirish', () => {
  let srv: TestServer;
  before(async () => { srv = await startTestServer(); });
  after(async () => { await srv?.stop(); });

  test("limit to'lganda: `temporary` siz 402, u bilan saqlanadi; butun fayl o'chirilsa joy bo'shaydi va vaqtincha test qoladi", async () => {
    const { token } = await demoLogin(srv.url);
    const call = api(srv.url, token);
    const make = (n: number, extra = {}) => call('POST', '/api/quizzes', { title: 'Tarix', questions: questions(n), sourceType: 'hemis', timeLimitMinutes: 0, ...extra });
    const plan = (await call('GET', '/api/users/me/subscription')).json;
    const max: number = plan?.subscription?.entitlements?.max_quizzes ?? plan?.entitlements?.max_quizzes ?? was.max_quizzes;
    const perQuiz: number = plan?.subscription?.entitlements?.max_questions ?? was.max_questions;
    const big = await make(perQuiz + 20);
    assert.equal(big.json.parts.length, 2, JSON.stringify(big.json).slice(0, 300));
    for (let i = 1; i < max; i++) assert.equal((await make(1)).status, 200);
    assert.equal((await make(1)).status, 402);

    const extra = await make(25, { temporary: true });
    assert.equal(extra.status, 200);
    const review = (await call('GET', `/api/quizzes/${extra.json.quiz.id}/review`)).json;
    assert.ok(review.quiz.expires_at > Date.now());
    const mine = (await call('GET', '/api/library/mine')).json.quizzes;
    assert.ok(mine.find((q: any) => q.id === extra.json.quiz.id).expires_at);
    assert.equal(mine.filter((q: any) => q.bundle_id).length, 2);

    // Bitta qismi o'chsa, joy bo'shamaydi
    const one = await call('DELETE', `/api/quizzes/${big.json.parts[0].id}`);
    assert.deepEqual([one.json.removed, one.json.kept], [[big.json.parts[0].id], undefined]);
    const rest = await call('DELETE', `/api/quizzes/${big.json.parts[1].id}?file=1`);
    assert.deepEqual([rest.json.removed, rest.json.kept], [[big.json.parts[1].id], ['Tarix']]);
    assert.equal((await call('GET', `/api/quizzes/${extra.json.quiz.id}/review`)).json.quiz.expires_at ?? null, null);
  });
  const was = { ...PLAN_ENTITLEMENTS.free };
});
