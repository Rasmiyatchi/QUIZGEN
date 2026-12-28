/**
 * v6/F3 — "Javob xato" belgisi, talaba izohi va AI izohi: kimga va qachon ochiq, suiiste'mol, egasiga xabar, AI chaqiruvlari soni.
 */
import './helpers/private-db.ts';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { adminLogin, api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';
import { createQuiz, deleteQuiz, getDatabase, getQuiz, getUserQuizzes, initDatabase, updateQuiz, upsertUser } from '../src/lib/db.ts';
import { activateSubscription, getDailyAiUsage } from '../src/lib/entitlements.ts';
import { markWrong, takeWrongNotices } from '../src/lib/notes.ts';
import { PLAN_ENTITLEMENTS, PLAN_SEEDS } from '../src/lib/plan-defaults.ts';
import { setSetting } from '../src/lib/settings.ts';
import { tellWrongAnswers } from '../src/services/wrong-answers.ts';
import { cleanNote, hasLink, NOTE_MAX, noteProblem } from '../shared/notes.ts';

const DAY = 86_400_000;
let srv: TestServer;
let mock: http.Server;
/** Soxta Gemini: nechta so'rov keldi va nima qaytaradi */
let asked: string[] = [];
let reply: { status?: number; body?: unknown; wait?: number } = {};
const sql = (q: string, ...a: any[]) => getDatabase().prepare(q).all(...a) as any[];

interface Person { uid: string; call: ReturnType<typeof api> }
const person = async (plan?: 'start' | 'pro'): Promise<Person> => {
  const { uid, token } = await demoLogin(srv.url);
  if (plan) activateSubscription(uid, plan);
  return { uid, call: api(srv.url, token) };
};
const people = (n: number) => Promise.all(Array.from({ length: n }, () => person()));

let seq = 0;
/** Har testda savollar matni boshqacha: AI keshi testlar orasida aralashmasin */
const quizOf = (owner: string, n = 3, extra: object = {}, visibility: 'public' | 'private' = 'public') => {
  const k = ++seq;
  const quiz = createQuiz({ id: `m25-${process.pid}-${k}`, user_id: owner, title: `Izohli <test> ${k}`, visibility, is_public: visibility === 'public' ? 1 : 0 } as any,
    Array.from({ length: n }, (_, i) => ({ question: `${k}.${i} Poytaxt qaysi shahar?`, options: ['Samarqand', 'Toshkent', 'Buxoro', 'Xiva'], correctAnswer: 1, order_num: i, ...extra })) as any);
  return { id: quiz.id!, q: getQuiz(quiz.id!)!.questions!.map((x) => String(x.id)) };
};
const start = async (p: Person, quizId: string, body: object = {}) => {
  const r = await p.call('POST', '/api/attempts', { quizId, mode: 'exam', restart: true, ...body });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json as { attempt: any; quiz: any };
};
/** Yechib bo'ladi: har savolda birinchi variant */
const solve = async (p: Person, quizId: string, body: object = {}) => {
  const { attempt } = await start(p, quizId, body);
  const r = await p.call('POST', `/api/attempts/${attempt.id}/finish`, { answersGiven: Array(attempt.total).fill(0), timeSpentSeconds: 5 });
  assert.equal(r.status, 200);
  return attempt.id as string;
};
const note = (p: Person, q: string, text: string) => p.call('PUT', `/api/questions/${q}/note`, { text });
const notes = (p: Person, q: string) => p.call('GET', `/api/questions/${q}/notes`);
const explain = (p: Person, q: string) => p.call('POST', `/api/questions/${q}/explain`);
const RULE = "Qoidasi shunday eslab qolinadi: poytaxt eng katta shahar.";

before(async () => {
  initDatabase();
  mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', async () => {
      asked.push(raw);
      const { status = 200, body = { answer: 0, explanation: '' }, wait = 0 } = reply;
      if (wait) await new Promise((r) => setTimeout(r, wait));
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status === 200
        ? { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(body) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 90 }, modelVersion: 'gemini-2.5-flash-lite' }
        : { error: { code: status, message: 'maxfiy texnik matn' } }));
    });
  });
  await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
  srv = await startTestServer({ GEMINI_API_KEY: 'soxta', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(mock.address() as any).port}`, AI_DAILY_BUDGET_USD: '5' });
});
after(async () => {
  sql("DELETE FROM app_settings WHERE key = 'ai_explain_enabled'");
  await srv?.stop();
  mock?.close();
});
beforeEach(() => { asked = []; reply = {}; });

describe('Izoh matni', () => {
  test("havola va @nom ushlanadi, oddiy gap va kod o'tadi", () => {
    for (const bad of ['https://t.me/kanal', 'kanal: t.me/abc', 'www.sayt.uz', 'sayt.uz ga kiring', 'Javoblar @javob_kanal da', 'telegram.me/x', 'zo\u200Br.com', 'ｔ.ｍｅ/kanal', 'bit.ly/3xYz', 'qisqa.link', 'misol.academy/kurs', 'HTTP://A.B', 'tg://resolve?domain=x']) {
      assert.equal(hasLink(bad), true, bad);
    }
    for (const good of ["Kislorod tashish. Gemoglobin temirli oqsil", "Javob shunday bo'ladi.Me'yor 60-90", 'java.io va System.out.println', 'ASP.NET platformasi', 'x² + 2x = 0, a.b.c', 'va h.k./boshqalar', '5 km.soat', 'pH 7.4, 0.33 s', "Topish oson.Uzunligi 5", 'm/s², kg/m', 'a@b']) {
      assert.equal(hasLink(good), false, good);
    }
  });

  test('uzunligi va ortiqcha belgilar', () => {
    assert.equal(cleanNote('  bir\n\n\n ikki\u200B\t uch '), 'bir ikki uch');
    assert.equal(noteProblem('a'.repeat(NOTE_MAX)), null);
    assert.match(noteProblem('a'.repeat(NOTE_MAX + 1))!, new RegExp(String(NOTE_MAX)));
    assert.ok(noteProblem(''));
  });
});

describe('Imtihon tugamaguncha izoh chiqmaydi', () => {
  test("imtihon paytida hamma yo'l 403, egasiga ham; izoh matni javobda yo'q; AI chaqirilmaydi", async () => {
    setSetting('ai_explain_enabled', 'true');
    const [owner, p] = await Promise.all([person('pro'), person('pro')]);
    const { id, q } = quizOf(owner.uid);
    await note(owner, q[0], RULE);
    const first = await solve(p, id);
    assert.equal((await notes(p, q[0])).json.notes[0].text, RULE);
    const noteId = (await notes(p, q[0])).json.notes[0].id;

    for (const who of [p, owner]) {
      const { attempt } = await start(who, id);
      const tries = await Promise.all([
        notes(who, q[0]), note(who, q[0], 'Boshqa izoh'), explain(who, q[1]), who.call('DELETE', `/api/questions/${q[0]}/note`),
        who.call('GET', `/api/questions/notes?attempt=${attempt.id}`),
        who.call('PUT', `/api/questions/notes/${noteId}/useful`, { useful: true }),
        who.call('POST', `/api/questions/notes/${noteId}/report`, { reason: 'spam' }),
        who.call('PUT', `/api/questions/${q[0]}/wrong-answer`, { attemptId: attempt.id, option: 0 }),
      ]);
      for (const [i, r] of tries.entries()) {
        assert.equal(r.status, 403, `${i}: ${JSON.stringify(r.json)}`);
        assert.equal(r.json.code, 'EXAM_RUNNING', String(i));
        assert.ok(!JSON.stringify(r.json).includes('poytaxt eng katta'));
      }
      // Imtihonning o'zida ham izoh haqida hech narsa yo'q
      const running = await who.call('GET', `/api/attempts/${attempt.id}`);
      assert.ok(!JSON.stringify(running.json).includes('poytaxt eng katta'));
      if (who === p) {
        // Avvalgi natija sahifasi ikkinchi oynada ochiq tursa ham
        const old = await p.call('GET', `/api/questions/notes?attempt=${first}`);
        assert.equal(old.status, 200);
        assert.deepEqual([old.json.questions, old.json.waiting], [{}, 3]);
      }
      await who.call('POST', `/api/attempts/${attempt.id}/finish`, { timeSpentSeconds: 1 });
      assert.equal((await notes(who, q[0])).status, 200);
    }
    assert.equal(asked.length, 0);
    const old = await p.call('GET', `/api/questions/notes?attempt=${first}`);
    assert.deepEqual([old.json.waiting, old.json.questions[q[0]].notes[0].text], [0, RULE]);
  });

  test("vaqti o'tib ketgan, yakunlanmagan imtihon izohlarni yopib turmaydi", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid);
    await solve(p, id);
    const { attempt } = await start(p, id);
    assert.equal((await notes(p, q[0])).status, 403);
    sql('UPDATE attempts SET deadline_at = ? WHERE id = ?', new Date(Date.now() - 60_000).toISOString(), attempt.id);
    assert.equal((await notes(p, q[0])).status, 200);
  });

  test("o'rganish rejimi: javob bergandan keyin o'qiladi, yozish esa yakunlangach", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid);
    const { attempt } = await start(p, id, { mode: 'study' });
    assert.deepEqual([(await notes(p, q[0])).status, (await notes(p, q[0])).json.code], [403, 'NOT_SOLVED']);
    await p.call('POST', `/api/attempts/${attempt.id}/answer`, { questionIndex: 0, chosenOption: 0 });
    const seen = await notes(p, q[0]);
    assert.deepEqual([seen.status, seen.json.canWrite], [200, false]);
    assert.equal((await notes(p, q[1])).status, 403, 'javob berilmagan savol yopiq');
    assert.equal((await note(p, q[0], RULE)).status, 403);
    await p.call('POST', `/api/attempts/${attempt.id}/finish`, { timeSpentSeconds: 1 });
    assert.equal((await note(p, q[0], RULE)).status, 200);
  });

  test("begona odam, faqat tushgan savollar, kartochka huquqi va yopiq test", async () => {
    const [owner, p, cards] = await Promise.all([person(), person(), person('pro')]);
    const { id, q } = quizOf(owner.uid, 12);
    assert.deepEqual([(await notes(p, q[0])).status, (await note(p, q[0], RULE)).json.code], [403, 'NOT_SOLVED']);
    await solve(p, id, { count: 10 });
    const statuses = await Promise.all(q.map(async (x) => (await notes(p, x)).status));
    assert.deepEqual([statuses.filter((s) => s === 200).length, statuses.filter((s) => s === 403).length], [10, 2]);

    const read = await notes(cards, q[0]);
    assert.deepEqual([read.status, read.json.canWrite], [200, false]);
    assert.equal((await note(cards, q[0], RULE)).status, 403);
    assert.equal((await notes(cards, quizOf(owner.uid, 1, {}, 'private').q[0])).status, 403);
    assert.equal((await notes(p, 'yoq')).status, 404);
    assert.equal((await api(srv.url)('GET', `/api/questions/${q[0]}/notes`)).status, 401);
  });

  test("birovning natijasi orqali izoh olinmaydi", async () => {
    const [owner, p, other] = await people(3);
    const { id } = quizOf(owner.uid);
    const attempt = await solve(p, id);
    assert.equal((await other.call('GET', `/api/questions/notes?attempt=${attempt}`)).status, 403);
    assert.equal((await other.call('GET', '/api/questions/notes')).status, 404);
  });
});

describe('Talaba izohi', () => {
  test("eng foydalisi birinchi, bir odam bir marta, o'z izohiga bosib bo'lmaydi, matn o'zgarsa belgilar o'chadi", async () => {
    const [owner, a, b, c] = await people(4);
    const { id, q } = quizOf(owner.uid);
    const attempts = await Promise.all([a, b, c].map((p) => solve(p, id)));
    await note(a, q[0], 'Birinchi izoh');
    await note(b, q[0], 'Ikkinchi <b>izoh</b>');
    const list = (await notes(c, q[0])).json.notes;
    assert.deepEqual(list.map((n: any) => [n.text, n.votes, n.mine]), [['Birinchi izoh', 0, false], ['Ikkinchi <b>izoh</b>', 0, false]]);
    assert.ok(!JSON.stringify(list).includes(a.uid), 'yozgan odam oshkor bo\'lmaydi');

    const second = list[1].id;
    const vote = (p: Person, useful = true) => p.call('PUT', `/api/questions/notes/${second}/useful`, { useful });
    assert.deepEqual((await vote(c)).json.votes, 1);
    assert.deepEqual((await vote(c)).json.votes, 1, 'ikkinchi bosish sanalmaydi');
    assert.equal((await vote(b)).json.code, 'OWN_NOTE');
    assert.equal((await vote(owner)).json.votes, 2);
    assert.equal((await vote(owner, false)).json.votes, 1);

    // Natija sahifasi: bitta eng foydali izoh, qolgani soni bilan; o'z izohi esa doim bor
    const [forC, forA] = await Promise.all([c.call('GET', `/api/questions/notes?attempt=${attempts[2]}`), a.call('GET', `/api/questions/notes?attempt=${attempts[0]}`)]);
    assert.deepEqual(Object.keys(forC.json.questions), [q[0]]);
    assert.deepEqual([forC.json.questions[q[0]].notes.map((n: any) => [n.text, n.voted]), forC.json.questions[q[0]].total], [[['Ikkinchi <b>izoh</b>', true]], 2]);
    assert.deepEqual(forA.json.questions[q[0]].notes.map((n: any) => n.mine), [false, true]);

    await note(b, q[0], 'Ikkinchi <b>izoh</b>');
    assert.equal((await notes(c, q[0])).json.notes[0].votes, 1, "matn o'zgarmadi");
    await note(b, q[0], 'Endi butunlay boshqa gap');
    assert.deepEqual((await notes(c, q[0])).json.notes.map((n: any) => [n.text, n.votes]), [['Birinchi izoh', 0], ['Endi butunlay boshqa gap', 0]]);
    assert.equal(sql('SELECT COUNT(*) AS c FROM question_notes WHERE question_id = ?', q[0])[0].c, 2, 'bir odam bitta izoh');
    assert.deepEqual((await b.call('DELETE', `/api/questions/${q[0]}/note`)).json.notes.map((n: any) => n.text), ['Birinchi izoh']);
    assert.equal((await b.call('DELETE', `/api/questions/${q[0]}/note`)).status, 404);
  });

  test("teng ovozda test egasining izohi oldinda; havola, uzun va bo'sh matn yozilmaydi", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid);
    await solve(p, id);
    for (const bad of ['Javoblar t.me/kanal da', '', '  \u200B ', 'x'.repeat(NOTE_MAX + 1), '@javob_bot ga yozing']) {
      const r = await note(p, q[0], bad);
      assert.deepEqual([r.status, r.json.code], [400, 'BAD_NOTE'], bad.slice(0, 20));
    }
    assert.equal((await notes(p, q[0])).json.notes.length, 0);
    await note(p, q[0], 'Talaba izohi');
    await note(owner, q[0], 'Egasining izohi');
    assert.deepEqual((await notes(p, q[0])).json.notes.map((n: any) => [n.text, n.byOwner]), [['Egasining izohi', true], ['Talaba izohi', false]]);
  });

  test("uch kishi shikoyat qilsa yashirinadi, admin qaytaradi yoki olib tashlaydi, testning o'zi yashirinmaydi", async () => {
    const [[owner, a, b, c, d], admin] = await Promise.all([people(5), adminLogin(srv.url)]);
    const boss = api(srv.url, admin.token);
    const { id, q } = quizOf(owner.uid);
    await Promise.all([a, b, c, d].map((p) => solve(p, id)));
    await note(a, q[0], 'Yomon izoh');
    const noteId = (await notes(b, q[0])).json.notes[0].id;
    const complain = (p: Person, reason = 'spam') => p.call('POST', `/api/questions/notes/${noteId}/report`, { reason });
    assert.equal((await complain(a)).json.code, 'OWN_NOTE');
    assert.equal((await complain(b, 'boshqa')).status, 400);
    const before = (await boss('GET', '/api/admin/stats')).json.stats.openReports;
    for (let i = 0; i < 4; i++) assert.equal((await complain(b)).json.hidden, false, 'bir odamning takrori sanalmaydi');
    assert.equal((await complain(c, 'wrong')).json.hidden, false);
    assert.equal((await notes(b, q[0])).json.notes[0].reported, true);
    assert.equal((await complain(d)).json.hidden, true);
    assert.equal((await boss('GET', '/api/admin/stats')).json.stats.openReports, before + 1, "admin navbatida bitta izoh turibdi, yorliqda ham bitta");

    assert.deepEqual((await notes(b, q[0])).json.notes, []);
    assert.deepEqual((await notes(a, q[0])).json.notes.map((n: any) => n.hidden), [true], "muallif o'ziniki yashirilganini ko'radi");
    assert.equal((await b.call('PUT', `/api/questions/notes/${noteId}/useful`, { useful: true })).status, 404);
    // Testning o'zi kutubxonada qoladi: shikoyat test ustidan emas
    assert.equal(sql("SELECT COUNT(*) AS c FROM quiz_reports WHERE quiz_id = ?", id)[0].c, 0);

    const row = (await boss('GET', '/api/admin/note-reports')).json.notes.find((n: any) => n.noteId === noteId);
    assert.deepEqual([row.text, row.people, row.hidden, [...row.reasons].sort(), row.quizId], ['Yomon izoh', 3, true, ['spam', 'wrong'], id]);
    assert.equal((await b.call('GET', '/api/admin/note-reports')).status, 403);
    assert.equal((await b.call('POST', `/api/admin/note-reports/${noteId}/resolve`, { action: 'delete' })).status, 403);

    await boss('POST', `/api/admin/note-reports/${noteId}/resolve`, { action: 'dismiss' });
    assert.equal((await notes(b, q[0])).json.notes.length, 1, 'qaytdi');
    assert.equal((await complain(b)).json.duplicate, true, "rad etilgan shikoyatni o'sha odam qaytarolmaydi");
    assert.equal((await boss('POST', `/api/admin/note-reports/${noteId}/resolve`, { action: 'delete' })).status, 200);
    assert.deepEqual((await notes(a, q[0])).json.notes, []);
    assert.equal((await note(a, q[0], 'Yana yozaman')).json.code, 'NOTE_REMOVED');
    assert.equal((await boss('POST', '/api/admin/note-reports/yoq/resolve', { action: 'delete' })).status, 404);
  });

  test("savol yoki test o'chsa, izohi ham o'chadi", async () => {
    const [owner] = await people(1);
    const { id, q } = quizOf(owner.uid);
    await note(owner, q[0], RULE);
    deleteQuiz(id, owner.uid);
    assert.equal(sql('SELECT COUNT(*) AS c FROM question_notes WHERE question_id = ?', q[0])[0].c, 0);
  });
});

describe('Javob xato', () => {
  const wrong = (p: Person, q: string, attemptId: string, option: number | null) => p.call('PUT', `/api/questions/${q}/wrong-answer`, { attemptId, option });

  test("aralash variantlarda ham to'g'ri variant yoziladi; javob ham, ball ham o'zgarmaydi", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid, 5);
    const { attempt } = await start(p, id, { shuffle: true });
    await p.call('POST', `/api/attempts/${attempt.id}/finish`, { answersGiven: Array(5).fill(0), timeSpentSeconds: 1 });
    const before = (await p.call('GET', `/api/attempts/${attempt.id}`)).json;
    for (const shown of before.quiz.questions) {
      const k = shown.options.indexOf('Buxoro');
      assert.equal((await wrong(p, shown.id, attempt.id, k)).status, 200);
      assert.equal((await wrong(p, shown.id, attempt.id, shown.correctAnswer)).status, 400, "hozirgi javobni xato deb, o'zini taklif qilib bo'lmaydi");
    }
    assert.deepEqual(sql('SELECT DISTINCT option_index FROM question_reports WHERE quiz_id = ?', id).map((r) => r.option_index), [2], "bazada asl tartib");
    const back = (await p.call('GET', `/api/questions/notes?attempt=${attempt.id}`)).json.questions;
    for (const shown of before.quiz.questions) assert.equal(shown.options[back[shown.id].mark.option], 'Buxoro');

    const after = (await p.call('GET', `/api/attempts/${attempt.id}`)).json;
    assert.deepEqual([after.attempt.score, after.quiz.questions.map((x: any) => x.correctAnswer)], [before.attempt.score, before.quiz.questions.map((x: any) => x.correctAnswer)]);
    assert.deepEqual(getQuiz(id)!.questions!.map((x) => x.correctAnswer), [1, 1, 1, 1, 1]);

    assert.equal((await wrong(p, q[0], attempt.id, 5)).status, 400);
    assert.equal((await wrong(p, quizOf(owner.uid).q[0], attempt.id, 0)).status, 403);
    assert.equal((await p.call('DELETE', `/api/questions/${q[0]}/wrong-answer`)).status, 200);
    assert.equal((await p.call('GET', `/api/questions/notes?attempt=${attempt.id}`)).json.questions[q[0]], undefined);
  });

  test("egasi tekshirish sahifasida ko'radi va Muharrirsiz tuzatadi; eski ball qoladi, belgilar yopiladi", async () => {
    const [owner, a, b] = await people(3);
    const { id, q } = quizOf(owner.uid);
    const [forA, forB] = await Promise.all([solve(a, id), solve(b, id)]);
    const fix = (who: Person, question: string, correctAnswer: number) => who.call('PATCH', `/api/quizzes/${id}/questions/${question}/answer`, { correctAnswer });
    assert.equal((await fix(owner, q[0], 0)).status, 404, "belgilanmagan savol javobi pullik Muharrirda o'zgaradi");
    await wrong(a, q[0], forA, 0);
    await wrong(b, q[0], forB, null);
    await wrong(b, q[2], forB, 3);
    const review = (await owner.call('GET', `/api/quizzes/${id}/review`)).json;
    assert.deepEqual(review.reported.map((r: any) => [r.position, r.people, r.suggested, r.none, r.correctAnswer]), [[1, 2, [1, 0, 0, 0], 1, 1], [3, 1, [0, 0, 0, 1], 0, 1]]);
    assert.ok(!JSON.stringify(review).includes(a.uid));
    assert.equal(getUserQuizzes(owner.uid).find((x) => x.id === id)!.reported_count, 2);
    assert.equal((await a.call('GET', `/api/quizzes/${id}/review`)).status, 403);
    assert.equal((await fix(a, q[0], 0)).status, 403);

    assert.equal((await fix(owner, q[0], 0)).status, 200);
    assert.equal(getQuiz(id)!.questions![0].correctAnswer, 0);
    const old = (await a.call('GET', `/api/attempts/${forA}`)).json;
    assert.deepEqual([old.attempt.score, old.quiz.questions[0].correctAnswer], [0, 0], "yangi javob ko'rinadi, ball eski");
    // Avvalgi javobni qoldirish ham qaror: savol ro'yxatdan tushadi, belgilagan odam biladi
    assert.equal((await fix(owner, q[2], 1)).status, 200);
    assert.deepEqual((await owner.call('GET', `/api/quizzes/${id}/review`)).json.reported, []);
    assert.equal((await wrong(b, q[2], forB, 3)).json.code, 'KEPT');
    assert.equal((await b.call('GET', `/api/questions/notes?attempt=${forB}`)).json.questions[q[2]].mark.status, 'kept');
    // Tuzatilgan savol yana xato bo'lib chiqsa, qayta belgilanadi
    assert.equal((await wrong(b, q[0], forB, 2)).status, 200);
  });

  test("muharrirda javob yoki variantlar o'zgarsa, belgilar yopiladi; matn o'zgarsa qoladi", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid);
    const attempt = await solve(p, id);
    for (const x of q) await wrong(p, x, attempt, 0);
    const all = getQuiz(id)!.questions!;
    updateQuiz(id, {}, [{ ...all[0], correctAnswer: 0 }, { ...all[1], options: ['Samarqand', 'Toshkent', 'Navoiy', 'Xiva'] }, { ...all[2], question: 'Imlo tuzatildi?' }]);
    assert.deepEqual(q.map((x) => sql('SELECT status FROM question_reports WHERE question_id = ?', x)[0].status), ['fixed', 'fixed', 'open']);
  });

  test("uch kishi belgilasa egasiga bitta xabar: egasining o'zi sanalmaydi, bir kunda bitta, matn himoyalangan", async () => {
    const owner = String(7_250_000 + (process.pid % 10_000) * 10);
    upsertUser({ id: owner, first_name: 'Egasi' } as any);
    const { id } = quizOf(owner);
    const [q1, q2] = getQuiz(id)!.questions!;
    const sent: { to: string; text: string; url?: string }[] = [];
    const send = async (to: string, s: any) => { if (to === owner) sent.push({ to, text: s.text, url: JSON.stringify(s.reply_markup ?? '') }); return { ok: true }; };
    const T0 = Date.now();
    const tell = (at: number) => tellWrongAnswers('soxta', at, send);

    for (const u of [owner, 'x1', 'x2']) markWrong(u, q1, 0);
    await tell(T0);
    assert.equal(sent.length, 0, 'egasi sanalmaydi');
    markWrong('x3', q1, 2);
    await tell(T0);
    await tell(T0 + 1000);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /1 ta savolda/);
    assert.match(sent[0].text, /Izohli &lt;test&gt;/);
    assert.match(sent[0].text, /Kamida 3 kishi/);

    // Shu kuni ikkinchi savol ham yig'ildi: ertasiga aytiladi, birinchisi takrorlanmaydi
    markWrong('x4', q1, 2);
    for (const u of ['x1', 'x2', 'x3']) markWrong(u, q2, null);
    await tell(T0 + 2 * 3600_000);
    assert.equal(sent.length, 1);
    await tell(T0 + DAY + 5000);
    await tell(T0 + 3 * DAY);
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /1 ta savolda/);
    assert.equal(await tellWrongAnswers('', T0 + 9 * DAY, send), 0, "bot ulanmagan bo'lsa ham xato chiqmaydi");

    // O'chirilgan testning egasi bezovta qilinmaydi
    const gone = quizOf(owner);
    for (const u of ['x1', 'x2', 'x3']) markWrong(u, getQuiz(gone.id)!.questions![0], 0);
    sql("UPDATE quizzes SET status = 'deleted' WHERE id = ?", gone.id);
    assert.equal(takeWrongNotices(T0 + 9 * DAY).filter((n) => n.userId === owner).length, 0);
  });

  test("o'chirilgan test: belgi qo'yilmaydi, izohlar o'qiladi", async () => {
    const [owner, p] = await people(2);
    const { id, q } = quizOf(owner.uid);
    const attempt = await solve(p, id);
    deleteQuiz(id, owner.uid);
    assert.equal((await wrong(p, q[0], attempt, 0)).status, 410);
    const list = await p.call('GET', `/api/questions/notes?attempt=${attempt}`);
    assert.deepEqual([list.status, list.json.deleted, list.json.own], [200, [id], []]);
  });
});

describe('AI izohi', () => {
  const OK = { answer: 4, explanation: "Toshkent 1930-yildan beri poytaxt. Undan oldin Samarqand bo'lgan." };
  // Variantlar saralanganda: Buxoro, Samarqand, Toshkent, Xiva. Toshkent — uchinchi
  const right = { ...OK, answer: 3 };
  const solved = async (plan?: 'start' | 'pro', extra: object = {}) => {
    const [owner, p] = await Promise.all([person(), person(plan)]);
    const made = quizOf(owner.uid, 3, extra);
    return { owner, p, ...made, attempt: await solve(p, made.id) };
  };

  test("o'chirgich o'chiq (standart holat): tugma yo'q, AI chaqiruvi 0", async () => {
    sql("DELETE FROM app_settings WHERE key = 'ai_explain_enabled'");
    const { p, q, attempt } = await solved('pro');
    assert.equal((await notes(p, q[0])).json.ai, false);
    assert.equal((await p.call('GET', `/api/questions/notes?attempt=${attempt}`)).json.ai, false);
    const r = await explain(p, q[0]);
    assert.deepEqual([r.status, r.json.code, asked.length], [503, 'AI_DISABLED', 0]);
    assert.ok(!('explainPerDay' in (await p.call('GET', '/api/pricing/plans')).json.limits.pro));
    // AI ning umumiy o'chirgichi bundan ustun
    setSetting('ai_explain_enabled', 'true');
    setSetting('ai_enabled', 'false');
    try { assert.equal((await explain(p, q[0])).json.code, 'AI_DISABLED'); } finally { setSetting('ai_enabled', 'true'); }
    assert.equal(asked.length, 0);
  });

  test("bir xil savol ikki testda: bitta AI chaqiruvi, tayyor izoh hammaga, limitdan bir marta", async () => {
    setSetting('ai_explain_enabled', 'true');
    reply = { body: right };
    const { p, q } = await solved('start');
    assert.equal((await notes(p, q[0])).json.ai, true);
    const first = await explain(p, q[0]);
    assert.deepEqual([first.status, first.json.explanation], [200, { text: right.explanation }]);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Faylda belgilangan variant: 3/);
    assert.equal(getDailyAiUsage(p.uid, 'ai_explain'), 1);
    assert.equal(getDailyAiUsage(p.uid), 0, 'AI test limitiga tegmaydi');

    // Boshqa odamning testida shu savol, variantlari boshqa tartibda; odam bepul tarifda
    const [other, free] = await people(2);
    const src = getQuiz(sql('SELECT quiz_id FROM questions WHERE id = ?', q[0])[0].quiz_id)!.questions![0];
    const copy = createQuiz({ id: `m25-nusxa-${process.pid}`, user_id: other.uid, title: 'Nusxa', visibility: 'public', is_public: 1 } as any,
      [{ question: ` ${src.question}  `, options: ['Xiva', 'Toshkent ', 'Samarqand', 'Buxoro'], correctAnswer: 1 }] as any);
    await solve(free, copy.id!);
    const again = await explain(free, String(getQuiz(copy.id!)!.questions![0].id));
    assert.deepEqual([again.status, again.json.explanation.text, asked.length], [200, right.explanation, 1]);
    await explain(p, q[0]);
    assert.deepEqual([asked.length, getDailyAiUsage(p.uid, 'ai_explain'), getDailyAiUsage(free.uid, 'ai_explain')], [1, 1, 0]);
    assert.deepEqual(sql('SELECT verdict, model FROM explanations WHERE text = ?', right.explanation).map((r) => ({ ...r })), [{ verdict: 'agree', model: 'gemini-2.5-flash-lite' }]);
    assert.equal(sql('SELECT COUNT(*) AS c FROM ai_usage WHERE user_id = ?', p.uid)[0].c, 1, 'xarajat yozildi');

    // Egasi javobni o'zgartirsa, savol boshqa: eski izoh yangi javobga yopishib qolmaydi
    sql('UPDATE questions SET correct_answer = 0 WHERE id = ?', q[0]);
    await explain(p, q[0]);
    assert.equal(asked.length, 2);
  });

  test("ikki kishi birdan bossa ham bitta chaqiruv", async () => {
    setSetting('ai_explain_enabled', 'true');
    reply = { body: right, wait: 300 };
    const { id, p, q } = await solved('start');
    const p2 = await person('start');
    await solve(p2, id);
    const r = await Promise.all([explain(p, q[0]), explain(p2, q[0]), explain(p, q[0])]);
    assert.deepEqual([r.map((x) => x.status), asked.length], [[200, 200, 200], 1]);
    assert.equal(getDailyAiUsage(p.uid, 'ai_explain') + getDailyAiUsage(p2.uid, 'ai_explain'), 1);
  });

  test("model fayldagi javobga qo'shilmasa yoki ishonchi bo'lmasa, ochiq aytiladi", async () => {
    setSetting('ai_explain_enabled', 'true');
    const { p, q } = await solved('start');
    reply = { body: { ...OK, answer: 1 } };
    assert.deepEqual((await explain(p, q[0])).json.explanation, { text: OK.explanation, suggested: 'Buxoro' });
    reply = { body: { ...OK, answer: 0 } };
    assert.deepEqual((await explain(p, q[1])).json.explanation, { text: OK.explanation, unsure: true });
    reply = { body: { ...OK, answer: 'uchinchi' } };
    assert.equal((await explain(p, q[2])).json.explanation.unsure, true);
    assert.deepEqual(getQuiz(sql('SELECT quiz_id FROM questions WHERE id = ?', q[0])[0].quiz_id)!.questions!.map((x) => x.correctAnswer), [1, 1, 1], "javobni AI o'zgartirmaydi");
  });

  test("izohi bor va rasmli savolda AI taklif qilinmaydi va chaqirilmaydi; yashirilgan izoh sanalmaydi", async () => {
    setSetting('ai_explain_enabled', 'true');
    reply = { body: right };
    const file = await solved('start', { explanation: 'Fayldagi izoh' });
    assert.equal((await notes(file.p, file.q[0])).json.ai, false);
    assert.equal((await explain(file.p, file.q[0])).json.code, 'HAS_NOTE');
    const { owner, p, q } = await solved('start');
    await note(owner, q[0], RULE);
    assert.equal((await notes(p, q[0])).json.ai, false);
    assert.equal((await explain(p, q[0])).json.code, 'HAS_NOTE');
    assert.equal(asked.length, 0);
    const noteId = (await notes(p, q[0])).json.notes[0].id;
    for (const u of ['y1', 'y2', 'y3']) sql("INSERT INTO note_reports (note_id, user_id, reason) VALUES (?, ?, 'spam')", noteId, u);
    assert.equal((await explain(p, q[0])).status, 200);
  });

  test("limit tarif jadvalidan: bepul tarifda 402, Start'da kuniga beshta, xatoda qaytariladi", async () => {
    assert.deepEqual(PLAN_SEEDS.map((s) => [s.id, s.entitlements.ai_explain_daily]), [['free', 0], ['start', 5], ['pro', 20], ['master', 40]]);
    setSetting('ai_explain_enabled', 'true');
    reply = { body: right };
    const free = await solved();
    const no = await explain(free.p, free.q[0]);
    assert.deepEqual([no.status, no.json.code, no.json.paywall, no.json.requiredPlan, asked.length], [402, 'FEATURE_LOCKED', true, 'start', 0]);
    assert.match(no.json.error, /Start/);

    const { p, q } = await solved('start');
    reply = { status: 400 };
    const failed = await explain(p, q[0]);
    assert.deepEqual([failed.status, failed.json.code, getDailyAiUsage(p.uid, 'ai_explain')], [502, 'AI_FAILED', 0]);
    assert.ok(!JSON.stringify(failed.json).includes('texnik'));
    // Savolga yashirilgan buyruq reklama yozdirsa, saqlanmaydi va limit qaytadi
    for (const explanation of ["To'liq javoblar t.me/kanal da, tezroq kiring", 'qisqa', 'x'.repeat(2000), 5]) {
      reply = { body: { answer: 3, explanation } };
      assert.equal((await explain(p, q[0])).json.code, 'AI_FAILED', String(explanation).slice(0, 20));
    }
    assert.equal(getDailyAiUsage(p.uid, 'ai_explain'), 0);
    reply = { body: right };
    sql("INSERT INTO usage_counters (id, user_id, feature, day, count) SELECT ?, ?, 'ai_explain', day, 5 FROM usage_counters WHERE user_id = ? AND feature = 'ai_explain' LIMIT 1 ON CONFLICT(user_id, feature, day) DO UPDATE SET count = 5", `u${p.uid}`, p.uid, p.uid);
    const spent = await explain(p, q[0]);
    assert.deepEqual([spent.status, spent.json.code, spent.json.limit], [402, 'QUOTA_EXCEEDED', PLAN_ENTITLEMENTS.start.ai_explain_daily]);
  });

  test("admin yoqadi va limitni o'zgartiradi; yoqilgach tariflar sahifasida ko'rinadi", async () => {
    const [{ token }, p] = await Promise.all([adminLogin(srv.url), person()]);
    const boss = api(srv.url, token);
    sql("DELETE FROM app_settings WHERE key = 'ai_explain_enabled'");
    assert.deepEqual((({ enabled, explain }) => ({ enabled, explain }))((await boss('GET', '/api/admin/settings/ai')).json), { enabled: true, explain: false });
    assert.equal((await p.call('POST', '/api/admin/settings/ai-explain', { enabled: true })).status, 403);
    assert.equal((await boss('POST', '/api/admin/settings/ai-explain', { enabled: true })).json.enabled, true);
    const limits = async () => (await p.call('GET', '/api/pricing/plans')).json.limits;
    assert.deepEqual(Object.values(await limits()).map((l: any) => l.explainPerDay), [0, 5, 20, 40]);
    // Eski yozuvda bu maydon yo'q: admin paneli baribir amaldagi sonni ko'rsatadi va saqlay oladi
    const raw = sql("SELECT entitlements FROM plans WHERE id = 'start'")[0].entitlements;
    try {
      const { ai_explain_daily: _gone, ...older } = JSON.parse(raw);
      sql("UPDATE plans SET entitlements = ? WHERE id = 'start'", JSON.stringify(older));
      const shown = (await boss('GET', '/api/admin/plans')).json.plans.find((x: any) => x.id === 'start');
      assert.equal(shown.entitlements.ai_explain_daily, 5);
      assert.equal((await boss('PUT', '/api/admin/plans/start', { entitlements: { ...shown.entitlements, ai_explain_daily: 7 } })).status, 200);
      assert.equal((await limits()).start.explainPerDay, 7);
    } finally {
      sql("UPDATE plans SET entitlements = ? WHERE id = 'start'", raw);
      await boss('PUT', '/api/admin/plans/start', { entitlements: { ai_explain_daily: 5 } });
      sql("UPDATE plans SET entitlements = ? WHERE id = 'start'", raw);
    }
  });
});
