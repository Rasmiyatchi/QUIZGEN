/**
 * M26 — v6 F5: xona muddati, ochgan odam uchun tahlil, Excel va "Xatolardan yangi test".
 *
 * Soxta Telegram m18 dagidek: tarmoqqa chiqilmaydi, bot xabari va HTTP javob bitta bazadan tekshiriladi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import JSZip from 'jszip';
import { initDatabase, getDatabase, upsertUser, createQuiz, createAttempt, deleteQuiz, getQuiz, setQuizVisibility, updateAttemptAnswers } from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { activateSubscription, publicPlanLimits } from '../src/lib/entitlements.ts';
import { env } from '../src/lib/env.ts';
import { PLAN_ENTITLEMENTS, PLAN_SEEDS } from '../src/lib/plan-defaults.ts';
import { getRoom, joinRoom, justClosed, openRoom, roomTop, setRoomMessage, staleRooms } from '../src/lib/rooms.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { createAttemptsRouter, finalizeAttempt } from '../src/routes/attempts.ts';
import { createRoomsRouter } from '../src/routes/rooms.ts';
import { closeRooms, stopRooms } from '../src/services/room-board.ts';
import { momentText } from '../shared/tashkent.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const HOUR = 3_600_000;
const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true };
const realFetch = globalThis.fetch;

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][] }
let chat: Shown[] = [];
let edits = 0;
let files: { chat: string; name: string; caption: string; body: Buffer }[] = [];
let refuseFiles = false;
let seq = 1000;
let USER = 960000;
let GROUP = -100900;

function telegram(method: string, body: any): any {
  const keyboard = body?.reply_markup?.inline_keyboard || [];
  if (method === 'sendMessage') {
    const m: Shown = { id: ++seq, chat: Number(body.chat_id), text: body.text, keyboard };
    chat.push(m);
    return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat }, text: m.text } };
  }
  if (method === 'editMessageText') {
    edits++;
    const m = chat.find((x) => x.id === body.message_id);
    if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
    Object.assign(m, { text: body.text, keyboard });
  }
  return { ok: true, result: true };
}
const seen = (id: number) => chat.filter((m) => m.chat === id);
const last = (id: number) => seen(id).at(-1)!;
const until = async (ok: () => unknown, what: string, ms = 3000) => {
  for (const end = Date.now() + ms; !ok();) { assert.ok(Date.now() < end, `kutib bo'lmadi: ${what}`); await new Promise((r) => setTimeout(r, 10)); }
};
const quiet = () => new Promise((r) => setTimeout(r, 60));

// ---------- Ma'lumot ----------
const sql = (q: string, ...args: any[]) => getDatabase().prepare(q).all(...args) as any[];
const run = (q: string, ...args: any[]) => getDatabase().prepare(q).run(...args);
const newUser = (first_name = 'Talaba', last_name?: string) => { const id = ++USER; upsertUser({ id: String(id), first_name, last_name, role: 'student' } as any); return id; };
let quizSeq = 0;
/** To'g'ri javob hamma savolda "A" (0-variant) */
function makeQuiz(owner: number, n = 4, extra: any = {}) {
  const id = `m26-${++quizSeq}`;
  const questions = Array.from({ length: n }, (_, i) => ({ question: `Savol ${i + 1}?`, options: ['A', 'B', 'C', 'D'], correctAnswer: 0, explanation: `Izoh ${i + 1}` }));
  return createQuiz({ id, slug: `${id}-slug`, user_id: String(owner), title: `Test ${quizSeq}`, source_type: 'manual', visibility: 'unlisted', is_public: 0, status: 'published', total_questions: n, time_limit_minutes: 20, category: 'Tibbiyot', ...extra } as any, questions as any);
}
const newRoom = (quizId: string, owner: number | null, setup = {}) => openRoom(quizId, --GROUP, owner === null ? null : String(owner), setup);
const idsOf = (quizId: string) => sql('SELECT id FROM questions WHERE quiz_id = ? ORDER BY order_num', quizId).map((q) => q.id as string);
const PERMS = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2]];
/** picks: har savolga tanlangan variant (testdagi tartibda), -1 javobsiz. Variantlar odamga aralash ko'rsatiladi */
function start(uid: number, quizId: string, n: number, o: { room?: string; only?: number[]; partial?: boolean } = {}) {
  const ids = idsOf(quizId);
  const order = (o.only ?? Array.from({ length: n }, (_, i) => i)).map((q, i) => ({ id: ids[q], perm: PERMS[(uid + i) % 3] }));
  return createAttempt({ user_id: String(uid), quiz_id: quizId, mode: 'exam', scope: 'quiz', total: order.length, question_order: order, partial: o.partial, room_id: o.room } as any);
}
const shownAs = (attempt: any, picks: number[]) => picks.map((p, i) => (p < 0 ? -1 : attempt.question_order[i].perm.indexOf(p)));
const finish = (attempt: any, picks: number[], seconds = 65) => finalizeAttempt('', attempt, shownAs(attempt, picks), seconds, 'completed', false)!;
const solve = (uid: number, quizId: string, picks: number[], o: Parameters<typeof start>[3] = {}) => finish(start(uid, quizId, picks.length, o), picks);
const member = (room: any, name = 'Talaba', surname?: string) => { const id = newUser(name, surname); joinRoom(getRoom(room.id)!, String(id)); return id; };

// ---------- HTTP ----------
let http: Server;
let base = '';
const as = (uid: number, role: any = 'student') => async (method: string, path: string, body?: any) => {
  const r = await realFetch(base + path, { method, headers: { Authorization: `Bearer ${createAccessToken({ uid: String(uid), role, plan: 'free' })}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const raw = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, raw, json: (r.headers.get('content-type')?.includes('json') ? JSON.parse(raw.toString()) : null) as any };
};
const analysisOf = async (uid: number, roomId: string) => (await as(uid)('GET', `/api/rooms/${roomId}/analysis`)).json.analysis;

before(async () => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_USERNAME: 'qbot', APP_URL: APP });
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return realFetch(url, init);
    const method = u.split('/').pop()!;
    let answer: any;
    if (method === 'sendDocument') {
      const doc = init.body.get('document') as File;
      if (!refuseFiles) files.push({ chat: init.body.get('chat_id'), name: doc.name, caption: init.body.get('caption'), body: Buffer.from(await doc.arrayBuffer()) });
      answer = refuseFiles ? { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' } : { ok: true, result: {} };
    } else answer = telegram(method, JSON.parse(init.body));
    return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });
  }) as any;
  const app = express().use(express.json());
  app.use('/api/rooms', createRoomsRouter({ botToken: TOKEN }));
  app.use('/api/attempts', createAttemptsRouter({ botToken: '' }));
  await new Promise<void>((done) => { http = app.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
beforeEach(() => { chat = []; files = []; edits = 0; refuseFiles = false; });
after(() => { stopRooms(); globalThis.fetch = realFetch; http.close(); });

describe('Xona muddati', () => {
  test("muddat berilmasa, xona avvalgidek ishlaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    const a = member(room);
    solve(a, quiz.id, [0, 0, 0, 1]);
    const seenByA = (await as(a)('GET', `/api/rooms/${room.id}`)).json.room;
    assert.deepEqual([seenByA.closesAt, seenByA.closed, seenByA.owner, seenByA.watched, seenByA.member, seenByA.me.place], [null, false, false, true, true, 1]);
    const mine = (await as(owner)('GET', `/api/rooms/${room.id}`)).json.room;
    assert.deepEqual([mine.owner, mine.watched, mine.member], [true, false, false]);
    assert.ok(!('closed' in (await as(a)('GET', '/api/rooms')).json.rooms[0]));
  });

  test("muddatni faqat xonani ochgan odam qo'yadi, o'tgan yoki juda uzoq vaqt olinmaydi", async () => {
    const owner = newUser();
    const room = newRoom(makeQuiz(owner).id, owner);
    const url = `/api/rooms/${room.id}/deadline`;
    const at = Date.now() + 2 * HOUR;
    for (const other of [as(member(room)), as(newUser(), 'admin')]) assert.equal((await other('PUT', url, { closesAt: at })).status, 403);
    const nobodys = newRoom(makeQuiz(owner).id, null);
    assert.equal((await as(owner)('PUT', `/api/rooms/${nobodys.id}/deadline`, { closesAt: at })).status, 403);
    assert.equal((await as(owner)('PUT', '/api/rooms/yoq/deadline', { closesAt: at })).status, 404);
    for (const bad of [Date.now() - HOUR, Date.now() + 400 * 24 * HOUR, 'ertaga', undefined]) assert.equal((await as(owner)('PUT', url, { closesAt: bad })).status, 400, String(bad));
    assert.equal(getRoom(room.id)!.closes_at, null);
    const set = await as(owner)('PUT', url, { closesAt: at });
    assert.deepEqual([set.status, set.json.room.closesAt, set.json.room.closed], [200, at, false]);
    assert.equal((await as(owner)('PUT', url, { closesAt: null })).json.room.closesAt, null);
  });

  test("yopilgandan keyin tugagan imtihon reytingga kirmaydi, muddat uzaysa kiradi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    const [early, slow] = [member(room, 'Erta'), member(room, 'Kech')];
    solve(early, quiz.id, [0, 0, 1, 1]);
    const going = start(slow, quiz.id, 4);
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', Date.now() - 5000, room.id);
    run("UPDATE room_results SET completed_at = datetime('now', '-1 minute') WHERE room_id = ? AND user_id = ?", room.id, String(early));
    const done = finish(going, [0, 0, 0, 0]).attempt as any;

    assert.deepEqual(roomTop(room.id, 5).top.map((p) => p.name), ['Erta']);
    const closed = getRoom(room.id)!.closes_at;
    assert.deepEqual((await as(slow)('GET', `/api/attempts/${done.id}`)).json.room, { id: room.id, late: closed });
    // Yopiq xonaga yangi odam kirmaydi, oldin kirgan odam esa ko'raveradi
    const late = newUser();
    const refused = await as(late)('POST', `/api/rooms/${room.id}/join`);
    assert.deepEqual([refused.status, refused.json.code], [409, 'ROOM_CLOSED']);
    assert.equal((await as(slow)('POST', `/api/rooms/${room.id}/join`)).status, 200);
    assert.equal((await as(late)('GET', `/api/rooms/${room.id}`)).json.room.closed, true);
    assert.equal((await as(slow)('GET', '/api/rooms')).json.rooms[0].closed, true);

    const longer = (await as(owner)('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: Date.now() + HOUR })).json.room;
    assert.deepEqual([longer.closed, longer.top.map((p: any) => [p.name, p.percentage])], [false, [['Kech', 100], ['Erta', 50]]]);
    assert.equal((await as(slow)('GET', `/api/attempts/${done.id}`)).json.room.place, 1);
    assert.equal((await as(late)('POST', `/api/rooms/${room.id}/join`)).status, 200);
  });

  test("«Hozir yopish» reytingdagilarni chiqarib yubormaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    solve(member(room, 'Birinchi'), quiz.id, [0, 0, 0, 0]);
    const now = (await as(owner)('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: 'now' })).json.room;
    assert.deepEqual([now.closed, now.people], [true, 1]);
    assert.equal((await as(owner)('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: null })).json.room.people, 1);
  });

  test("xona sozlamasi bilan: yopilgan xonada ham imtihon boshlanadi, lekin hisoblanmaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 6);
    const room = newRoom(quiz.id, owner, { count: 3, minutes: 5 });
    const a = member(room);
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', Date.now() - 5000, room.id);
    const begun = await as(a)('POST', '/api/attempts', { quizId: quiz.id, roomId: room.id });
    assert.deepEqual([begun.status, begun.json.questions.length, begun.json.attempt.time_limit_minutes], [200, 3, 5]);
    await as(a)('POST', `/api/attempts/${begun.json.attempt.id}/finish`, { answersGiven: [0, 0, 0] });
    assert.equal(roomTop(room.id, 5).people, 0);
    assert.equal((await as(a)('GET', `/api/attempts/${begun.json.attempt.id}`)).json.room.late, getRoom(room.id)!.closes_at);
  });
});

describe('Guruhdagi xabar', () => {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  const open = (quizId: string, group: number, who: any) => bot.handleUpdate({
    update_id: ++seq,
    message: { message_id: ++seq, date: 0, chat: { id: group, type: 'supergroup', title: '101-guruh' }, from: who, text: `/start@qbot quiz_${quizId}`, entities: [{ type: 'bot_command', offset: 0, length: 11 }] },
  } as any);
  const person = (id: number) => ({ id, is_bot: false, first_name: 'Sardor' });
  const roomIn = (group: number) => sql('SELECT * FROM rooms WHERE chat_id = ?', String(group))[0];

  test("muddat va «Yopilgan» xabarda yoziladi, vaqti kelganda xabar bir marta yangilanadi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const group = --GROUP;
    await open(quiz.id, group, person(owner));
    assert.ok(!/Muddat|Yopilgan/.test(last(group).text));
    const room = roomIn(group);
    solve(member(room, 'Ali'), quiz.id, [0, 0, 0, 0]);

    const at = Date.now() + HOUR;
    setRoomMessage(room.id, last(group).id, 0);
    await as(owner)('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: at });
    await until(() => last(group).text.includes(`Muddat: ${momentText(at)} gacha`), 'muddat xabarda');
    assert.equal(last(group).keyboard[0][0].text, 'Xonaga kirish');
    assert.deepEqual(justClosed(), []);

    // Vaqti keldi: 30 soniyalik oraliq o'tgan bo'lsin
    const past = Date.now() - 1000;
    run('UPDATE rooms SET closes_at = ?, shown_at = ? WHERE id = ?', past, past - 60_000, room.id);
    assert.deepEqual(justClosed(), [room.id]);
    assert.ok(staleRooms().includes(room.id));
    const before = edits;
    closeRooms(TOKEN);
    await until(() => last(group).text.includes('<b>Yopilgan</b>'), 'yopilgani xabarda');
    assert.match(last(group).text, /1\. Ali: <b>100%<\/b>/);
    assert.equal(last(group).keyboard[0][0].text, "Reytingni ko'rish");
    closeRooms(TOKEN);
    await quiet();
    assert.equal(edits, before + 1);
    assert.deepEqual(justClosed(), []);
  });

  test("o'chirilgan testning yoki xabari yo'q xona navbatga tushmaydi", () => {
    const owner = newUser();
    const [gone, silent] = [makeQuiz(owner), makeQuiz(owner)].map((q) => ({ q, room: newRoom(q.id, owner) }));
    run('UPDATE rooms SET closes_at = ?, message_id = 5 WHERE id = ?', Date.now() - 1000, gone.room.id);
    run('UPDATE rooms SET closes_at = ?, message_id = 0 WHERE id = ?', Date.now() - 1000, silent.room.id);
    assert.deepEqual(justClosed(), [gone.room.id]);
    deleteQuiz(gone.q.id, String(owner));
    assert.deepEqual(justClosed(), []);
  });

  test("yopilgan xonani guruhda qayta ochish", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const group = --GROUP;
    await open(quiz.id, group, person(owner));
    const { id } = roomIn(group);
    // Hech kim kirmagan: muddat olinadi, hali kelmagan muddat esa qoladi
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', Date.now() - 1000, id);
    await open(quiz.id, group, person(owner));
    assert.equal(roomIn(group).closes_at, null);
    const ahead = Date.now() + HOUR;
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', ahead, id);
    await open(quiz.id, group, person(newUser()));
    assert.deepEqual([roomIn(group).closes_at, roomIn(group).created_by], [ahead, String(owner)]);
    // Odam kirgan: reyting yopiqligicha turadi, sababi aytiladi
    member({ id });
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', Date.now() - 1000, id);
    chat = [];
    await open(quiz.id, group, person(newUser()));
    assert.ok(roomIn(group).closes_at);
    assert.match(seen(group)[0].text, /yopilgan.+muddatni uzaytirsa/s);
    assert.match(last(group).text, /Yopilgan/);
  });

  test("egasi yo'q xona: hech kim kirmagan bo'lsa, qayta ochgan odamniki bo'ladi", async () => {
    const quiz = makeQuiz(newUser());
    const [empty, busy] = [--GROUP, --GROUP];
    for (const g of [empty, busy]) await open(quiz.id, g, { id: 1087968824, is_bot: true, first_name: 'Group' });
    assert.equal(roomIn(empty).created_by, null);
    member(roomIn(busy));
    const who = newUser();
    for (const g of [empty, busy]) await open(quiz.id, g, person(who));
    // Odamlar "egasi ko'radi" degan yozuvsiz kirgan xonaga keyin ega chiqmaydi
    assert.deepEqual([roomIn(empty).created_by, roomIn(busy).created_by], [String(who), null]);
  });
});

describe('Tahlil', () => {
  test("eng qiyin savollar: foiz, eng ko'p tanlangan noto'g'ri variant va javobsizlar testdagi tartibda", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 4);
    const room = newRoom(quiz.id, owner);
    // 1-savol: hamma to'g'ri. 2: uch kishi C, bir kishi B. 3: bir kishi D, ikkitasi javobsiz. 4: ikki kishi B
    for (const picks of [[0, 2, 3, 1], [0, 2, -1, 1], [0, 2, -1, 0], [0, 1, 0, 0]]) solve(member(room), quiz.id, picks);
    const a = await analysisOf(owner, room.id);
    assert.deepEqual(a.questions.map((q: any) => [q.no, q.question, q.percent, q.wrong, q.blank, q.asked, q.options[q.trap.option], q.trap.people, q.options[q.correctAnswer]]), [
      [2, 'Savol 2?', 100, 4, 0, 4, 'C', 3, 'A'],
      [4, 'Savol 4?', 50, 2, 0, 4, 'B', 2, 'A'],
      [3, 'Savol 3?', 25, 1, 2, 4, 'D', 1, 'A'],
    ]);
    const scores = sql('SELECT percentage AS p FROM room_results WHERE room_id = ?', room.id).map((r) => r.p);
    assert.deepEqual([a.people, a.solved, a.average], [4, 4, Math.round(scores.reduce((x, y) => x + y, 0) / 4)]);
    assert.ok(!('hidden' in a));
  });

  test("o'ntadan ko'p bo'lmaydi; savollar har xil tushadigan xonada bir kishining xatosi oldinga chiqib ketmaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 14);
    const room = newRoom(quiz.id, owner, { count: 2, minutes: 5 });
    // 1-savol besh kishiga tushdi, to'rttasi xato qildi. Qolganlari bittadan odamga
    for (let i = 0; i < 5; i++) solve(member(room), quiz.id, [i < 4 ? 1 : 0, 2], { only: [0, i + 1], room: room.id, partial: true });
    let { questions } = await analysisOf(owner, room.id);
    assert.deepEqual([questions.length, questions[0].no, questions[0].percent, questions[0].asked, questions[1].percent], [6, 1, 80, 5, 100]);

    const whole = newRoom(quiz.id, owner);
    for (let i = 0; i < 2; i++) solve(member(whole), quiz.id, Array(14).fill(1));
    ({ questions } = await analysisOf(owner, whole.id));
    assert.deepEqual(questions.map((q: any) => q.no), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test("egasi javobni tuzatgan bo'lsa, tahlil yangi kalit bilan hisoblanadi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 2);
    const room = newRoom(quiz.id, owner);
    for (let i = 0; i < 3; i++) solve(member(room), quiz.id, [2, 0]);
    assert.equal((await analysisOf(owner, room.id)).questions[0].percent, 100);
    run('UPDATE questions SET correct_answer = 2 WHERE quiz_id = ? AND order_num = 0', quiz.id);
    assert.deepEqual((await analysisOf(owner, room.id)).questions, []);
  });

  test("kim boshlab tugatmagan, kim kechikkan, kim boshlamagan", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 4);
    const room = newRoom(quiz.id, owner);
    solve(member(room), quiz.id, [0, 0, 0, 0]);
    const half = member(room, 'Dilnoza', 'Karimova');
    const going = start(half, quiz.id, 4);
    updateAttemptAnswers(going.id, [1, null, 2, -1] as any);
    member(room, 'Boshlamagan');
    // O'rganish va qisqa imtihon xona imtihoni emas
    const study = member(room, 'Mashqchi');
    createAttempt({ user_id: String(study), quiz_id: quiz.id, mode: 'study', scope: 'quiz', total: 4, question_order: [] } as any);
    const late = start(member(room, 'Kech'), quiz.id, 4);
    run('UPDATE rooms SET closes_at = ? WHERE id = ?', Date.now() - 5000, room.id);
    finish(late, [0, 0, 1, 1]);

    const a = await analysisOf(owner, room.id);
    assert.deepEqual(a.unfinished.map((p: any) => [p.name, p.answered, p.total]), [['Dilnoza Karimova', 2, 4]]);
    assert.ok(Math.abs(a.unfinished[0].startedAt - Date.now()) < 60_000);
    assert.deepEqual([a.late.map((p: any) => [p.name, p.percentage]), a.notStarted, a.people], [[['Kech', 50]], 2, 5]);
  });

  test("faqat xonani ochgan odamga: a'zo, begona va admin ko'rmaydi, a'zo javobida tahlil yo'q", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    const a = member(room);
    solve(a, quiz.id, [1, 1, 1, 1]);
    for (const other of [as(a), as(newUser()), as(newUser(), 'admin')]) {
      assert.equal((await other('GET', `/api/rooms/${room.id}/analysis`)).status, 403);
      assert.equal((await other('GET', `/api/rooms/${room.id}/results.xlsx`)).status, 403);
      assert.equal((await other('POST', `/api/rooms/${room.id}/results.xlsx`)).status, 403);
      assert.equal((await other('POST', `/api/rooms/${room.id}/hardest-quiz`)).status, 403);
    }
    assert.equal(files.length, 0);
    const text = JSON.stringify((await as(a)('GET', `/api/rooms/${room.id}`)).json);
    assert.ok(!/trap|unfinished|correctAnswer|average/.test(text));
  });

  test("umumiy son bitta odamning javobi bo'lib qolmaydi: o'zidan boshqa ikki kishi yechgach ochiladi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    joinRoom(getRoom(room.id)!, String(owner));
    solve(owner, quiz.id, [0, 0, 0, 0]);
    const friend = member(room, 'Dost');
    solve(friend, quiz.id, [0, 1, 2, 0]);
    let a = await analysisOf(owner, room.id);
    assert.deepEqual([a.hidden, a.needed, a.questions, a.solved], ['few', 2, [], 2]);
    const refused = await as(owner)('POST', `/api/rooms/${room.id}/hardest-quiz`);
    assert.deepEqual([refused.status, refused.json.code], [409, 'NO_QUESTIONS']);
    solve(member(room), quiz.id, [0, 1, 0, 0]);
    a = await analysisOf(owner, room.id);
    assert.deepEqual(a.questions.map((q: any) => [q.no, q.wrong]), [[2, 2], [3, 1]]);
    // Kim xato qilgani hech qayerda yo'q
    const text = JSON.stringify(a);
    assert.ok(!text.includes('Dost') && !text.includes(String(friend)));
  });

  test("egasining shu testdan imtihoni ketayotgan bo'lsa, to'g'ri javoblar chiqmaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    for (let i = 0; i < 3; i++) solve(member(room), quiz.id, [1, 1, 0, 0]);
    const going = start(owner, quiz.id, 4);
    const a = await analysisOf(owner, room.id);
    assert.deepEqual([a.hidden, a.questions, a.solved], ['running', [], 3]);
    assert.equal((await as(owner)('POST', `/api/rooms/${room.id}/hardest-quiz`)).json.code, 'EXAM_RUNNING');
    finish(going, [0, 0, 0, 0]);
    assert.equal((await analysisOf(owner, room.id)).questions.length, 2);
  });

  test("test yopilgan bo'lsa, begona testning savollari ko'rinmaydi", async () => {
    const author = newUser();
    const quiz = makeQuiz(author);
    const opener = newUser();
    const room = newRoom(quiz.id, opener);
    for (let i = 0; i < 2; i++) solve(member(room), quiz.id, [1, 0, 0, 0]);
    assert.equal((await analysisOf(opener, room.id)).questions.length, 1);
    setQuizVisibility(quiz.id, 'private');
    const a = await analysisOf(opener, room.id);
    assert.deepEqual([a.hidden, a.questions, a.solved], ['closed', [], 2]);
  });
});

describe('Tarif chegarasi', () => {
  test("besh kishigacha bepul, ko'pi Pro'da; muddat hammaga bepul", async () => {
    assert.deepEqual(PLAN_SEEDS.map((s) => [s.id, s.entitlements.room_analysis_people]), [['free', 5], ['start', 5], ['pro', 99999], ['master', 99999]]);
    assert.equal(publicPlanLimits().free.roomAnalysis, PLAN_ENTITLEMENTS.free.room_analysis_people);
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    const limit = PLAN_ENTITLEMENTS.free.room_analysis_people;
    for (let i = 0; i < limit; i++) solve(member(room), quiz.id, [1, 0, 0, 0]);
    member(room); // kirgan, lekin yechmagan odam hisobga kirmaydi
    const me = as(owner);
    assert.equal((await me('GET', `/api/rooms/${room.id}/analysis`)).status, 200);
    solve(member(room), quiz.id, [1, 0, 0, 0]);
    for (const [method, path] of [['GET', 'analysis'], ['GET', 'results.xlsx'], ['POST', 'results.xlsx'], ['POST', 'hardest-quiz']]) {
      const { status, json } = await me(method, `/api/rooms/${room.id}/${path}`);
      assert.deepEqual([status, json.code, json.requiredPlan, json.currentPlan, json.limit, json.people, json.paywall], [402, 'FEATURE_LOCKED', 'pro', 'free', limit, limit + 1, true], path);
      assert.ok(!JSON.stringify(json).includes('Savol 1'));
    }
    assert.equal((await me('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: Date.now() + HOUR })).status, 200);
    activateSubscription(String(owner), 'pro', { source: 'admin_grant' });
    assert.equal((await me('GET', `/api/rooms/${room.id}/analysis`)).json.analysis.solved, limit + 1);
  });
});

describe('Excel', () => {
  const sheet = async (body: Buffer) => {
    const xml = await (await JSZip.loadAsync(body)).file('xl/worksheets/sheet1.xml')!.async('string');
    const text = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c ([^>]*)>(.*?)<\/c>/g)].map((c) => (c[1].includes('inlineStr') ? text(/<t[^>]*>(.*?)<\/t>/.exec(c[2])![1]) : Number(/<v>(.*?)<\/v>/.exec(c[2])![1]))));
  };

  test("ism, natija va vaqt: reyting tartibida, sonlar son bo'lib, formula bo'lib qolmaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner, 4, { title: 'Fiziologiya: 1-kurs' });
    const room = newRoom(quiz.id, owner);
    solve(member(room, '=1+1', '<b>'), quiz.id, [0, 0, 1, 1]);
    solve(member(room, 'Zilola', 'Aliyeva'), quiz.id, [0, 0, 0, 0]);
    start(member(room, 'Yarim'), quiz.id, 4);
    member(room, 'Kirgan');
    const res = await as(owner)('GET', `/api/rooms/${room.id}/results.xlsx`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type')!, /spreadsheetml/);
    assert.match(decodeURIComponent(res.headers.get('content-disposition')!), /Fiziologiya +1-kurs, natijalar\.xlsx/);
    const rows = await sheet(res.raw);
    assert.deepEqual(rows[0], ['№', 'Ism', 'Natija, %', "To'g'ri javob", 'Savollar', 'Sarflangan vaqt', 'Tugatgan payti', 'Holati']);
    const at = momentText(Date.now()).split(',')[0];
    assert.deepEqual(rows.slice(1).map((r) => r.map((v, i) => (i === 6 ? String(v).split(',')[0] : v))), [
      [1, 'Zilola Aliyeva', 100, 4, 4, '1:05', at, 'Reytingda'],
      [2, '=1+1 <b>', 50, 2, 4, '1:05', at, 'Reytingda'],
      ['', 'Yarim', '', '', 4, '', '', 'Tugatmagan'],
      ['', 'Kirgan', '', '', '', '', '', 'Boshlamagan'],
    ]);
    // Telegram ID faylda yo'q
    assert.ok(!rows.flat().includes(String(owner)));
  });

  test("Mini App'da fayl xonani ochgan odamning shaxsiy chatiga boradi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    solve(member(room, 'Ali'), quiz.id, [0, 0, 0, 0]);
    assert.equal((await as(owner)('POST', `/api/rooms/${room.id}/results.xlsx`)).status, 200);
    assert.deepEqual([files.length, files[0].chat, files[0].name], [1, String(owner), `${quiz.title}, natijalar.xlsx`]);
    assert.equal((await sheet(files[0].body))[1][1], 'Ali');
    refuseFiles = true;
    const refused = await as(owner)('POST', `/api/rooms/${room.id}/results.xlsx`);
    assert.deepEqual([refused.status, refused.json.code], [502, 'BOT_BLOCKED']);
  });
});

describe('Xatolardan yangi test', () => {
  test("eng qiyin savollardan, havola bilan ochiladigan test tuziladi", async () => {
    const author = newUser();
    const quiz = makeQuiz(author, 3, { title: 'Anatomiya', visibility: 'public', is_public: 1 });
    const opener = newUser();
    const room = newRoom(quiz.id, opener);
    for (let i = 0; i < 2; i++) solve(member(room), quiz.id, [0, i, 3]);
    const made = await as(opener)('POST', `/api/rooms/${room.id}/hardest-quiz`);
    assert.deepEqual([made.status, made.json.quiz.total, made.json.quiz.title], [200, 2, 'Anatomiya: eng qiyin 2 savol']);
    const saved = getQuiz(made.json.quiz.id)!;
    assert.deepEqual([saved.user_id, saved.visibility, saved.category, Number(saved.is_public)], [String(opener), 'unlisted', 'Tibbiyot', 0]);
    assert.deepEqual(saved.questions!.map((q) => [q.question, q.options, q.correctAnswer, q.explanation]), [['Savol 3?', ['A', 'B', 'C', 'D'], 0, 'Izoh 3'], ['Savol 2?', ['A', 'B', 'C', 'D'], 0, 'Izoh 2']]);
  });

  test("testlar limiti to'lgan bo'lsa 402, xato qilinmagan bo'lsa test tuzilmaydi", async () => {
    const owner = newUser();
    const quiz = makeQuiz(owner);
    const room = newRoom(quiz.id, owner);
    for (let i = 0; i < 2; i++) solve(member(room), quiz.id, [0, 0, 0, -1]);
    const none = await as(owner)('POST', `/api/rooms/${room.id}/hardest-quiz`);
    assert.deepEqual([none.status, none.json.code], [409, 'NO_QUESTIONS']);
    solve(member(room), quiz.id, [1, 0, 0, 0]);
    const free = PLAN_ENTITLEMENTS.free;
    const before = free.max_quizzes;
    free.max_quizzes = 1;
    try {
      const full = await as(owner)('POST', `/api/rooms/${room.id}/hardest-quiz`);
      assert.deepEqual([full.status, full.json.code, full.json.paywall], [402, 'QUIZ_LIMIT_EXCEEDED', true]);
    } finally { free.max_quizzes = before; }
  });
});
