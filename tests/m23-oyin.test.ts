/**
 * M23 — v6/F4: katak daftar, imtihongacha reja, kunlik vazifalar, XP, ketma-ket kunlar, muhrlar va guruh maqsadi.
 * Kun almashishi bazadagi yozuvlarni orqaga surib tekshiriladi (passDays): serverning o'z soati o'zgartirilmaydi.
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { createQuiz, currentStreak, getActiveAttempt, getDashboard, getDatabase, getUser, getUserStats, initDatabase, updateUserGamification, upsertUser } from '../src/lib/db.ts';
import { activateSubscription } from '../src/lib/entitlements.ts';
import { runMigrations } from '../src/lib/migrations.ts';
import { countOpenMistakes } from '../src/lib/mistakes.ts';
import { addExam, getReminder, setReminder } from '../src/lib/planner.ts';
import { catchUpStep, getGroupGoal, getNotebook, getPlan, goalsFor, listSeals, nextStreak, XP_CELL, XP_FIRST } from '../src/lib/progress.ts';
import { joinRoom, openRoom } from '../src/lib/rooms.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { createAttemptsRouter } from '../src/routes/attempts.ts';
import { createProgressRouter } from '../src/routes/progress.ts';
import { createRoomsRouter } from '../src/routes/rooms.ts';
import { buildReminder, runReminders } from '../src/services/reminders.ts';
import { stopRooms } from '../src/services/room-board.ts';
import { DRILL_SIZE, drillPath, groupGoal, planLine, STREAK_MIN, toDrill } from '../shared/progress.ts';
import { SEALS } from '../shared/seals.ts';
import { addDays, DAY_MS, tashkentDay } from '../shared/tashkent.ts';

const APP = 'https://app.test';
const realFetch = globalThis.fetch;
const sql = (q: string, ...args: any[]) => getDatabase().prepare(q).all(...args) as any[];
const run = (q: string, ...args: any[]) => getDatabase().prepare(q).run(...args);

let seq = 0;
let USER = 990000;
const newUser = (paid = false) => {
  const uid = String(++USER);
  upsertUser({ id: uid, first_name: `Talaba ${uid}`, role: 'student' });
  if (paid) activateSubscription(uid, 'start', { source: 'payment' });
  return uid;
};
const questions = (n: number, tag = '') => Array.from({ length: n }, (_, i) => ({ question: `${tag}${i + 1}-savol?`, options: ["to'g'ri", 'ikki', 'uch', "to'rt"], correctAnswer: 0 }));
function makeQuiz(owner: string, n: number, o: { minutes?: number; visibility?: string; bundle?: string; source?: string } = {}) {
  const id = `m23-${++seq}`;
  return createQuiz({
    id, slug: `${id}-slug`, user_id: owner, title: `Test ${seq}`, source_type: o.source || 'manual', visibility: o.visibility || 'unlisted', status: 'published',
    total_questions: n, time_limit_minutes: o.minutes ?? 0, bundle_id: o.bundle,
  } as any, questions(n, `${seq}/`) as any);
}
/** Kunlar o'tdi: shu odamning hamma izi n kun orqaga suriladi */
function passDays(uid: string, n = 1) {
  run('UPDATE question_progress SET last_at = last_at - ? WHERE user_id = ?', n * DAY_MS, uid);
  // Kunlar kalitga kiradi: eskisidan boshlab suriladi, ikki qator to'qnashmaydi
  for (const { day } of sql('SELECT day FROM study_days WHERE user_id = ? ORDER BY day', uid)) run('UPDATE study_days SET day = ? WHERE user_id = ? AND day = ?', addDays(day, -n), uid, day);
  run("UPDATE users SET streak_updated_on = date(streak_updated_on, ?), rest_day = date(rest_day, ?) WHERE id = ?", `-${n} days`, `-${n} days`, uid);
  run("UPDATE attempts SET started_at = datetime(started_at, ?), completed_at = datetime(completed_at, ?) WHERE user_id = ?", `-${n} days`, `-${n} days`, uid);
}
const xpOf = (uid: string) => Number(getUser(uid)!.xp || 0);
const cells = (uid: string, id: string) => getNotebook(uid, [id]).cells;
const exam = (uid: string, quizId: string, days: number) => assert.equal(addExam(uid, { title: 'Anatomiya', date: addDays(tashkentDay(), days), quizId }).ok, true);

let http: Server;
let base = '';
const as = (uid: string) => async (method: string, path: string, body?: any) => {
  const r = await realFetch(base + path, { method, headers: { Authorization: `Bearer ${createAccessToken({ uid, role: 'student', plan: 'free' } as any)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, json: JSON.parse(text) as any, text };
};
type Reply = { json: any };
const start = async (uid: string, body: any) => { const r = await as(uid)('POST', '/api/attempts', body); assert.equal(r.status, 200, r.text); return r; };
/** right(i, savol): shu savolga to'g'ri javob beriladimi. null — javobsiz qoladi */
async function finish(uid: string, r: Reply, right: (i: number, question: string) => boolean | null = () => true) {
  const answersGiven = r.json.questions.map((q: any, i: number) => { const good = q.options.indexOf("to'g'ri"); const ok = right(i, q.question); return ok === null ? -1 : ok ? good : (good + 1) % q.options.length; });
  const done = await as(uid)('POST', `/api/attempts/${r.json.attempt.id}/finish`, { answersGiven, timeSpentSeconds: 60 });
  assert.equal(done.status, 200, done.text);
  return done.json;
}
const solve = async (uid: string, body: any, right?: (i: number, question: string) => boolean | null) => finish(uid, await start(uid, body), right);
const number = (question: string) => Number(/(\d+)-savol/.exec(question)![1]);

before(async () => {
  initDatabase();
  const app = express().use(express.json());
  app.use('/api/rooms', createRoomsRouter({ botToken: '' }));
  app.use('/api/attempts', createAttemptsRouter({ botToken: '' }));
  app.use('/api', createProgressRouter());
  await new Promise<void>((done) => { http = app.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
after(() => { stopRooms(); http?.close(); });

describe('F4.2 — Katak daftar', () => {
  test("bo'sh, xato, yarim va to'la: ikkinchi to'g'ri javob faqat boshqa kunda to'ldiradi", async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 4);
    assert.equal(cells(uid, quiz.id), '0000');
    await solve(uid, { quizId: quiz.id }, (i) => [true, true, false, null][i]);
    assert.equal(cells(uid, quiz.id), '2210', "javobsiz savol ko'rilgan hisoblanmaydi");
    await solve(uid, { quizId: quiz.id });
    assert.equal(cells(uid, quiz.id), '2222', 'shu kuni qayta topilgani katakni to\'ldirmaydi');
    passDays(uid);
    await solve(uid, { quizId: quiz.id }, (i) => i !== 1);
    assert.equal(cells(uid, quiz.id), '3133');
    const [row] = sql('SELECT seen, right_count, wrong_count FROM question_progress WHERE user_id = ? AND question_id = (SELECT id FROM questions WHERE quiz_id = ? AND order_num = 1)', uid, quiz.id);
    assert.deepEqual({ ...row }, { seen: 3, right_count: 2, wrong_count: 1 });
  });

  test('QABUL: kun Toshkent bo\'yicha almashadi', () => {
    const at = (iso: string) => Date.parse(iso);
    // 18:59 UTC — Toshkentda 23:59, 19:01 UTC — ertasi kuni 00:01
    const first = { streak: 1, last_at: at('2026-12-28T10:00:00Z') };
    assert.equal(nextStreak(first, true, at('2026-12-28T18:59:00Z')), 1);
    assert.equal(nextStreak(first, true, at('2026-12-28T19:01:00Z')), 2);
    // UTC bo'yicha kun almashgan, Toshkentda esa hali o'sha kun
    assert.equal(nextStreak({ streak: 1, last_at: at('2026-12-28T20:00:00Z') }, true, at('2026-12-29T02:00:00Z')), 1);
    assert.equal(nextStreak({ streak: 5, last_at: at('2026-12-28T10:00:00Z') }, false, at('2026-12-29T10:00:00Z')), 0);
  });

  test("butun fayl bitta varaq, to'lgan kataklar natijada ko'rinadi", async () => {
    const uid = newUser();
    const parts = [makeQuiz(uid, 3, { bundle: 'm23-fayl' }), makeQuiz(uid, 5, { bundle: 'm23-fayl' })].reverse();
    const ids = parts.map((p) => p.id);
    await solve(uid, { quizId: ids[1] });
    const sheet = (await as(uid)('GET', `/api/notebook?ids=${ids[0]}`)).json;
    assert.deepEqual([sheet.ids, sheet.total, sheet.cells], [ids, 8, '00000222']);
    passDays(uid);
    const done = await solve(uid, { quizId: ids[1] }, (i) => i < 2);
    const result = (await as(uid)('GET', `/api/attempts/${done.attempt.id}`)).json;
    assert.equal(result.filled, 2);
    const after = (await as(uid)('GET', `/api/notebook?ids=${ids[1]}&attempt=${done.attempt.id}`)).json;
    assert.deepEqual([after.cells, after.fresh], ['00000331', [5, 6]]);
  });

  test("begona yopiq test varag'i ochilmaydi, katakda to'g'ri javob va variantlar yo'q", async () => {
    const owner = newUser(), other = newUser();
    const closed = makeQuiz(owner, 3, { visibility: 'private' });
    assert.equal((await as(other)('GET', `/api/notebook?ids=${closed.id}`)).status, 403);
    assert.equal((await as(other)('GET', `/api/notebook/cell?ids=${closed.id}&n=1`)).status, 403);
    assert.equal((await as(other)('GET', '/api/notebook?ids=yoq')).status, 404);
    await solve(owner, { quizId: closed.id }, (i) => i !== 1);
    const cell = await as(owner)('GET', `/api/notebook/cell?ids=${closed.id}&n=2`);
    assert.deepEqual(cell.json.cell, { n: 2, question: `${closed.title.split(' ')[1]}/2-savol?`, state: 'wrong', right: 0, wrong: 1 });
    assert.doesNotMatch(cell.text, /to'g'ri|correct|options/);
    for (const n of ['0', '4', 'x', '1.5']) assert.equal((await as(owner)('GET', `/api/notebook/cell?ids=${closed.id}&n=${n}`)).status, 404, n);
  });

  test("daftardan ochilgan savol yarim qolgan imtihonga tegmaydi, xatoni esa yopadi", async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 30);
    await solve(uid, { quizId: quiz.id }, (i) => i !== 6);
    assert.equal(countOpenMistakes(getDatabase(), uid), 1);
    const paused = await start(uid, { quizId: quiz.id, mode: 'exam' });
    await as(uid)('PUT', `/api/attempts/${paused.json.attempt.id}/answers`, { answersGiven: [0, ...Array(29).fill(-1)] });

    const one = await start(uid, { quizId: quiz.id, mode: 'study', drill: 'cells', from: 7, to: 7, restart: true });
    assert.deepEqual(one.json.questions.map((q: any) => number(q.question)), [7]);
    assert.equal(getActiveAttempt(uid, quiz.id)!.id, paused.json.attempt.id, 'imtihon joyida');
    assert.equal(getActiveAttempt(uid, quiz.id, 'cells')!.id, one.json.attempt.id);
    // Javob berilmagan mashq yangisi ochilganda yig'ilib qolmaydi
    const row = await start(uid, { quizId: quiz.id, mode: 'study', drill: 'cells', from: 6, to: 10 });
    assert.deepEqual(row.json.questions.map((q: any) => number(q.question)), [6, 7, 8, 9, 10]);
    assert.equal(sql("SELECT COUNT(*) AS n FROM attempts WHERE user_id = ? AND status = 'in_progress'", uid)[0].n, 2);
    await finish(uid, row);
    assert.equal(countOpenMistakes(getDatabase(), uid), 0);
    assert.equal((await as(uid)('GET', `/api/attempts/active/${quiz.id}`)).json.attempt.id, paused.json.attempt.id);
  });

  test("eski urinishlar bo'laklab, vaqt tartibida yoziladi; XP qayta berilmaydi", async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 6);
    await solve(uid, { quizId: quiz.id }, (i) => i > 1);
    passDays(uid);
    await solve(uid, { quizId: quiz.id }, (i) => i > 0);
    const [xp, want] = [xpOf(uid), cells(uid, quiz.id)];
    assert.equal(want, '123333');
    // Oldingi versiya yozgandek: urinishlar bor, daftar bo'sh
    run('DELETE FROM question_progress WHERE user_id = ?', uid);
    run('DELETE FROM study_days WHERE user_id = ?', uid);
    run('UPDATE attempts SET counted = 0 WHERE user_id = ?', uid);
    let steps = 0;
    while (catchUpStep(1)) steps++;
    assert.ok(steps >= 2);
    assert.equal(sql('SELECT group_concat(p.streak, \'\') AS s FROM questions q JOIN question_progress p ON p.question_id = q.id WHERE q.quiz_id = ? AND p.user_id = ? ORDER BY q.order_num', quiz.id, uid)[0].s, '012222');
    assert.equal(cells(uid, quiz.id), want);
    assert.equal(xpOf(uid), xp);
    assert.equal(catchUpStep(), false, 'ikkinchi marta yozilmaydi');
  });

  test('migratsiya 017 qayta yuritilsa ham hech narsa o\'zgarmaydi', () => {
    assert.deepEqual(runMigrations(getDatabase()).applied, []);
    assert.equal(sql("SELECT name FROM schema_migrations WHERE version = 17")[0].name, 'question_progress');
  });
});

describe('F4.1 — Imtihongacha reja', () => {
  test('kunlik son: (ko\'rilmagan + xato) / qolgan kun, imtihon kuni faqat xatolar', () => {
    assert.deepEqual(goalsFor({ empty: 785, wrong: 0, half: 0 }, 6, true), { fresh: 131, wrong: 0, again: 0, exam: 1 });
    assert.deepEqual(goalsFor({ empty: 100, wrong: 20, half: 5 }, 4, true), { fresh: 25, wrong: 5, again: 0, exam: 1 });
    assert.deepEqual(goalsFor({ empty: 1, wrong: 10, half: 0 }, 2, true), { fresh: 1, wrong: 5, again: 0, exam: 1 });
    assert.deepEqual(goalsFor({ empty: 0, wrong: 3, half: 9 }, 1, true), { fresh: 0, wrong: 3, again: 0, exam: 1 });
    assert.deepEqual(goalsFor({ empty: 50, wrong: 7, half: 9 }, 0, true), { fresh: 0, wrong: 7, again: 0, exam: 0 });
    // Xatolarni alohida yechish yopiq tarifda ular takrorlashga aralashib tushadi
    assert.deepEqual(goalsFor({ empty: 100, wrong: 20, half: 5 }, 4, false), { fresh: 30, wrong: 0, again: 0, exam: 1 });
    assert.deepEqual(goalsFor({ empty: 2, wrong: 20, half: 5 }, 2, false), { fresh: 2, wrong: 0, again: 9, exam: 1 });
    // Hammasi ko'rilgan, xato yo'q: yarim kataklar
    assert.deepEqual(goalsFor({ empty: 0, wrong: 0, half: 9 }, 2, true), { fresh: 0, wrong: 0, again: 5, exam: 1 });
    // Yig'indi hech qachon bor savoldan oshmaydi
    for (let empty = 0; empty < 12; empty++) for (let wrong = 0; wrong < 12; wrong++) for (let days = 1; days < 5; days++) for (const weak of [true, false]) {
      const g = goalsFor({ empty, wrong, half: 0 }, days, weak);
      assert.ok(g.fresh <= empty && g.fresh + g.wrong + g.again === Math.ceil((empty + wrong) / days) && (weak ? g.wrong <= wrong : !g.wrong), JSON.stringify({ empty, wrong, days, weak, g }));
    }
  });

  test('karta matni: faqat nima qilingani', () => {
    const p = { days: 6, total: 1197, seen: 412, goal: 131, done: 0 };
    assert.equal(planLine(p), "6 kun qoldi. 1197 savoldan 412 tasi ko'rilgan. Bugun 131 ta.");
    assert.equal(planLine({ ...p, days: 1, done: 40 }), "Imtihon ertaga. 1197 savoldan 412 tasi ko'rilgan. Bugun 131 ta, 40 tasi yechildi.");
    assert.equal(planLine({ ...p, done: 131 }), "6 kun qoldi. 1197 savoldan 412 tasi ko'rilgan. Bugungi savollar yechildi.");
    assert.equal(planLine({ days: 0, total: 30, seen: 0, goal: 0, done: 0 }), 'Imtihon bugun. 30 savol, hali boshlanmagan.');
  });

  test('mashq havolasi: butun fayl, birga tanlangan testlar, kataklar oralig\'i; notanish nom qabul qilinmaydi', async () => {
    assert.equal(drillPath('a', false, 'today'), '/quiz/a?mode=study&drill=today');
    assert.equal(drillPath('a', true, 'exam'), '/quiz/a?with=file&mode=exam&drill=exam');
    assert.equal(drillPath('a', ['b', 'c'], 'cells', { from: 31, to: 60 }), '/quiz/a?with=b,c&mode=study&drill=cells&from=31&to=60');
    assert.deepEqual(['cells', 'toString', '', null, ['today']].map(toDrill), ['cells', null, null, null, null]);
    const uid = newUser();
    const quiz = makeQuiz(uid, 12);
    await start(uid, { quizId: quiz.id, mode: 'exam' });
    for (const query of ['drill[]=today', 'drill=toString']) {
      const r = await as(uid)('GET', `/api/attempts/active/${quiz.id}?${query}`);
      assert.deepEqual([r.status, r.json.hasActive], [200, true], "notanish mashq: testning o'z urinishi, avvalgidek");
    }
  });

  test('QABUL: imtihoni yo\'q odamda hech narsa o\'zgarmaydi', async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 12);
    await solve(uid, { quizId: quiz.id }, (i) => i > 2);
    const d = getDashboard(uid);
    assert.deepEqual([d.plan, d.sealedDays, d.exams, d.mistakes], [null, [], [], 3]);
    assert.deepEqual([getReminder(uid).plan, getReminder(uid).count], [false, 3]);
    assert.match(buildReminder(uid, APP)!.text, /Bugun takrorlash uchun 3 ta xato/);
    // Test bog'lanmagan imtihon ham reja bermaydi
    assert.equal(addExam(uid, { title: 'Falsafa', date: addDays(tashkentDay(), 3) }).ok, true);
    assert.equal(getPlan(uid), null);
  });

  test("bugungi mashq rejadagi yangi savol va xatolarni beradi, son kun davomida o'zgarmaydi", async () => {
    const uid = newUser(true);
    const quiz = makeQuiz(uid, 60);
    await solve(uid, { quizId: quiz.id, from: 1, to: 20 }, (i) => i >= 8); // 8 xato, 12 yarim
    passDays(uid);
    exam(uid, quiz.id, 4);
    const before = getPlan(uid)!;
    assert.deepEqual([before.total, before.seen, before.goal, before.done, before.days], [60, 20, 12, 0, 4]);
    assert.deepEqual(before.tasks.map((t) => [t.kind, t.goal]), [['fresh', 10], ['wrong', 2], ['exam', 1]]);

    const drill = await start(uid, { quizId: quiz.id, mode: 'study', drill: 'today' });
    const asked = drill.json.questions.map((q: any) => number(q.question));
    assert.equal(asked.length, 12);
    assert.deepEqual([asked.filter((n: number) => n <= 8).length, asked.filter((n: number) => n > 20).length], [2, 10]);
    await finish(uid, drill, (_, q) => number(q) <= 8 || number(q) % 2 === 0);
    const now = getPlan(uid)!;
    assert.deepEqual([now.seen, now.goal, now.done], [30, 12, 12]);
    assert.deepEqual(now.tasks.map((t) => [t.kind, t.done, t.goal]), [['fresh', 10, 10], ['wrong', 2, 2], ['exam', 0, 1]]);
    assert.equal(now.sealed, false);
    // Reja bajarilgan: yana mashq qilsa, navbatdagilari tushadi
    assert.equal((await start(uid, { quizId: quiz.id, mode: 'study', drill: 'today' })).json.questions.length, 20);
  });

  test("katta reja bir o'tirishda DRILL_SIZE tadan, butun fayldan olinadi", async () => {
    const uid = newUser(true);
    const parts = [makeQuiz(uid, 100, { bundle: 'm23-katta', minutes: 80 }), makeQuiz(uid, 100, { bundle: 'm23-katta', minutes: 80 })].reverse();
    exam(uid, parts[1].id, 2);
    const plan = getPlan(uid)!;
    assert.deepEqual([plan.total, plan.goal, plan.whole], [200, 100, true]);
    const quizIds = parts.map((p) => p.id);
    const drill = await start(uid, { scope: 'bundle', quizIds, mode: 'study', drill: 'today' });
    assert.equal(drill.json.questions.length, DRILL_SIZE);
    assert.ok(new Set(drill.json.questions.map((q: any) => q.quiz_id)).size === 2);
    // Yarmida qolgan mashq davom etadi, testning o'z imtihoni esa alohida
    await as(uid)('POST', `/api/attempts/${drill.json.attempt.id}/answer`, { questionIndex: 0, chosenOption: 0 });
    const active = (q: string) => as(uid)('GET', `/api/attempts/active/bundle?ids=${quizIds.join()}${q}`).then((r) => r.json);
    assert.equal((await active('&drill=today')).attempt.id, drill.json.attempt.id);
    assert.equal((await active('')).hasActive, false);
    await finish(uid, drill);
    assert.deepEqual([getPlan(uid)!.goal, getPlan(uid)!.done], [100, 50]);
    const short = await start(uid, { scope: 'bundle', quizIds, mode: 'exam', drill: 'exam' });
    assert.deepEqual([short.json.questions.length, short.json.attempt.time_limit_minutes], [20, 16]);
  });

  test("bepul tarifda xatolar alohida so'ralmaydi", async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 30);
    await solve(uid, { quizId: quiz.id }, (i) => i >= 20);
    passDays(uid);
    exam(uid, quiz.id, 2);
    assert.deepEqual(getPlan(uid)!.tasks.map((t) => [t.kind, t.goal]), [['again', 10], ['exam', 1]]);
    assert.equal((await start(uid, { quizId: quiz.id, mode: 'study', drill: 'today' })).json.questions.length, 10);
    await solve(uid, { quizId: quiz.id, mode: 'study', drill: 'today' });
    assert.equal(getPlan(uid)!.done, 10);
  });

  test("imtihon o'zgartirilsa, bugungi reja qaytadan tuziladi", async () => {
    const uid = newUser(true);
    const quiz = makeQuiz(uid, 40);
    exam(uid, quiz.id, 2);
    await solve(uid, { quizId: quiz.id, mode: 'study', drill: 'today' });
    assert.deepEqual([getPlan(uid)!.goal, getPlan(uid)!.done], [20, 20]);
    run('UPDATE exams SET exam_date = ? WHERE user_id = ?', addDays(tashkentDay(), 1), uid);
    assert.deepEqual([getPlan(uid)!.goal, getPlan(uid)!.done], [20, 0]);
  });

  test("eslatma reja haqida yozadi, bugungi ish tugagan bo'lsa yozmaydi, kuniga bitta", async () => {
    const uid = newUser(true);
    const quiz = makeQuiz(uid, 20);
    exam(uid, quiz.id, 2);
    const NINE = Date.parse(`${tashkentDay()}T04:00:00Z`); // Toshkentda 09:00
    setReminder(uid, true, '09:00', NINE - 5 * 60_000);
    const s = buildReminder(uid, APP)!;
    assert.match(s.text, /<b>Anatomiya<\/b>\n2 kun qoldi\. 20 savol, hali boshlanmagan\. Bugun 10 ta\./);
    assert.match(s.text, /• 10 ta yangi savol\n• Bitta qisqa imtihon/);
    assert.doesNotMatch(s.text, /tayyorsiz|foiz|100%/i);
    const button = s.reply_markup!.inline_keyboard[0][0];
    assert.equal(button.web_app.url, `${APP}/quiz/${quiz.id}?mode=study&drill=today`);
    const sent: string[] = [];
    const send = async (id: string) => { sent.push(id); return { ok: true } as any; };
    assert.equal(await runReminders('t', NINE, send), 1);
    assert.equal(await runReminders('t', NINE + 60_000, send), 0);
    assert.deepEqual(sent, [uid]);
    run('UPDATE reminders SET enabled = 0');

    await solve(uid, { quizId: quiz.id, mode: 'study', drill: 'today' });
    assert.match(buildReminder(uid, APP)!.text, /Bugungi vazifalar:\n• Bitta qisqa imtihon$/);
    await solve(uid, { quizId: quiz.id, mode: 'exam', drill: 'exam' });
    assert.equal(buildReminder(uid, APP), null);
  });
});

describe('F4.3 — XP, daraja va ketma-ket kunlar', () => {
  test("QABUL: bir testni 10 marta yechish 1 marta yechgandan ko'p XP bermaydi", async () => {
    const [once, ten] = [newUser(), newUser()];
    const quiz = makeQuiz(once, 15);
    await solve(once, { quizId: quiz.id });
    for (let i = 0; i < 10; i++) await solve(ten, { quizId: quiz.id }, (k) => (i ? true : k > 3));
    assert.equal(xpOf(once), XP_FIRST);
    assert.equal(xpOf(ten), xpOf(once));
    // Ertasi kuni to'lgan kataklar uchun, bir marta
    passDays(ten);
    await solve(ten, { quizId: quiz.id });
    assert.equal(xpOf(ten), XP_FIRST + 15 * XP_CELL);
    await solve(ten, { quizId: quiz.id }, () => false);
    passDays(ten); await solve(ten, { quizId: quiz.id });
    passDays(ten); await solve(ten, { quizId: quiz.id });
    assert.equal(cells(ten, quiz.id), '3'.repeat(15));
    assert.equal(xpOf(ten), XP_FIRST + 15 * XP_CELL, 'qayta to\'lgan katak uchun XP yo\'q');
  });

  test(`kun ${STREAK_MIN} ta savoldan keyin sanaladi, bir nechta urinish qo'shiladi`, async () => {
    const uid = newUser();
    const quiz = makeQuiz(uid, 6);
    await solve(uid, { quizId: quiz.id });
    assert.equal(getUserStats(uid).streak_days, 0);
    await solve(uid, { quizId: quiz.id }, (i) => (i < 3 ? true : null));
    assert.equal(getUserStats(uid).streak_days, 0, "javobsiz savol sanalmaydi: 9 ta");
    await solve(uid, { quizId: quiz.id });
    assert.equal(getUserStats(uid).streak_days, 1);
  });

  test('haftada bitta dam olish kuni: hisob uzilmaydi, ikkinchisida uziladi', () => {
    const uid = newUser();
    const today = tashkentDay();
    const set = (streak: number, ago: number, rest: string | null = null) => run('UPDATE users SET streak_days = ?, streak_updated_on = ?, rest_day = ? WHERE id = ?', streak, addDays(today, -ago), rest, uid);
    set(5, 1);
    assert.equal(updateUserGamification(uid, 0).streak_days, 6);
    set(5, 2);
    assert.equal(currentStreak(getUser(uid)), 5, 'kecha yechilmagan, hisob turibdi');
    assert.equal(updateUserGamification(uid, 0).streak_days, 6);
    assert.equal(getUser(uid)!.rest_day, addDays(today, -1));
    // Shu haftaning dam olish kuni ishlatib bo'lingan
    set(5, 2, addDays(today, -1));
    assert.equal(currentStreak(getUser(uid)), 0);
    assert.equal(updateUserGamification(uid, 0).streak_days, 1);
    // O'tgan haftadagisi xalaqit bermaydi
    set(5, 2, addDays(today, -8));
    assert.equal(updateUserGamification(uid, 0).streak_days, 6);
    // Ikki kun o'tkazib yuborilsa, uziladi
    set(5, 3);
    assert.equal(currentStreak(getUser(uid)), 0);
    assert.equal(updateUserGamification(uid, 0).streak_days, 1);
  });

  test('daraja hech narsani ochmaydi: kabinetda faqat nomi va XP', () => {
    const uid = newUser();
    updateUserGamification(uid, 320);
    assert.deepEqual(getDashboard(uid).level, { xp: 320, title: 'Faol talaba', level: 3, next: 700 });
  });
});

describe('F4.4, F4.5 — Vazifalar va muhrlar', () => {
  test("hamma vazifa bajarilsa, kun muhrlanadi; ertasiga vazifalar yangilanadi", async () => {
    const uid = newUser(true);
    const quiz = makeQuiz(uid, 30);
    exam(uid, quiz.id, 5);
    assert.deepEqual(getPlan(uid)!.tasks.map((t) => [t.kind, t.goal]), [['fresh', 6], ['exam', 1]]);
    await solve(uid, { quizId: quiz.id, mode: 'study', drill: 'today' });
    assert.deepEqual(getDashboard(uid).sealedDays, []);
    const last = await solve(uid, { quizId: quiz.id, mode: 'exam', drill: 'exam' }, (i) => i > 2);
    const d = getDashboard(uid);
    assert.equal(d.plan!.sealed, true);
    assert.deepEqual(d.sealedDays, [tashkentDay()]);
    const result = (await as(uid)('GET', `/api/attempts/${last.attempt.id}`)).json;
    assert.deepEqual(result.seals.sort(), ['day', 'first_exam']);

    passDays(uid);
    run('UPDATE exams SET exam_date = ? WHERE user_id = ?', addDays(tashkentDay(), 4), uid);
    const next = getPlan(uid)!;
    assert.equal(next.sealed, false);
    assert.ok(next.tasks.every((t) => t.done === 0));
    assert.ok(next.tasks.some((t) => t.kind === 'wrong'));
  });

  test('muhrlar aniq ish uchun, bir marta va ko\'pi bilan 12 ta', async () => {
    assert.ok(SEALS.length <= 12);
    const uid = newUser(true);
    const quiz = makeQuiz(uid, 20, { source: 'hemis' });
    const seals = async () => ((await as(uid)('GET', '/api/me/seals')).json.seals as any[]).map((s) => s.id).sort();
    assert.deepEqual(await seals(), ['first_file']);
    await solve(uid, { quizId: quiz.id }, (i) => i > 0);
    assert.deepEqual(await seals(), ['first_exam', 'first_file']);
    await solve(uid, { quizId: quiz.id });
    assert.deepEqual(await seals(), ['clean', 'first_exam', 'first_file']);
    passDays(uid);
    await solve(uid, { quizId: quiz.id });
    assert.deepEqual(await seals(), ['clean', 'first_exam', 'first_file', 'page']);
    openRoom(quiz.id, -100230, uid);
    assert.ok((await seals()).includes('room'));
    const count = listSeals(uid).length;
    await seals();
    assert.equal(listSeals(uid).length, count);
    // Begonaning muhri ko'rinmaydi
    assert.deepEqual((await as(newUser())('GET', '/api/me/seals')).json.seals, []);
  });
});

describe('F4.6 — Guruh maqsadi', () => {
  test('hamma hissa qo\'shadi, hisob kamaymaydi, maqsad guruhdagi kataklardan oshmaydi', async () => {
    assert.deepEqual([groupGoal(0, 5000), groupGoal(100, 5000), groupGoal(640, 5000), groupGoal(640, 900), groupGoal(900, 900)], [100, 250, 1000, 900, 900]);
    const [a, b, outsider] = [newUser(), newUser(), newUser()];
    const quiz = makeQuiz(a, 70);
    const room = openRoom(quiz.id, -100231, a);
    assert.equal(getGroupGoal(room.id, a), null, "hali hech kim yo'q");
    for (const uid of [a, b]) joinRoom(room, uid);
    assert.deepEqual(getGroupGoal(room.id, a), { goal: 100, filled: 0, mine: 0 });
    for (const uid of [a, b, outsider]) { await solve(uid, { quizId: quiz.id }); passDays(uid); }
    await solve(a, { quizId: quiz.id });
    await solve(outsider, { quizId: quiz.id });
    assert.deepEqual(getGroupGoal(room.id, b), { goal: 100, filled: 70, mine: 0 }, 'xonaga kirmagan odam hisobga kirmaydi');
    await solve(b, { quizId: quiz.id }, (i) => i < 50);
    const view = (await as(b)('GET', `/api/rooms/${room.id}`)).json.room;
    assert.deepEqual(view.goal, { goal: 140, filled: 120, mine: 50 });
    await solve(a, { quizId: quiz.id }, () => false);
    assert.equal(getGroupGoal(room.id, a)!.filled, 120);
    assert.ok(listSeals(b).some((s) => s.id === 'goal'));
  });
});
