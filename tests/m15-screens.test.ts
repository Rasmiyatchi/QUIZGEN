/**
 * M15 — v5 F5: sayt ekranlari ortidagi API (chipta raqami, xatolar daftari, kabinet, kutubxona, tariflar, tekshirish).
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startTestServer, demoLogin, adminLogin, api, type TestServer } from './helpers/server.ts';
import { initDatabase, getDatabase, upsertUser, createQuiz, updateQuiz, getQuiz, getReviewQuestions, deleteQuiz, createAttempt, getAttempt, getUserAttempts, getQuizLeaderboard, getDashboard, currentStreak } from '../src/lib/db.ts';
import { finalizeAttempt } from '../src/routes/attempts.ts';
import { buildOrder } from '../src/lib/question-order.ts';
import { openMistakes, countOpenMistakes, listOpenMistakes, backfillMistakes } from '../src/lib/mistakes.ts';
import { MIGRATIONS } from '../src/lib/migrations.ts';
import { PLAN_ENTITLEMENTS } from '../src/lib/plan-defaults.ts';
import { addDays, tashkentDay } from '../shared/tashkent.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
let seq = 0;
const newUser = (name = 'Talaba') => { const id = `m15_${Date.now()}_${++seq}`; upsertUser({ id, first_name: name, role: 'student' }); return id; };
const qs = (n: number, tag = 'Savol') => Array.from({ length: n }, (_, i) => ({ question: `${tag} ${i + 1}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: i % 4 }));
const mkQuiz = (user_id: string, title: string, n = 4, extra: any = {}) => createQuiz({ user_id, title, visibility: 'public', ...extra } as any, qs(n, title));
/** answers: true — to'g'ri, false — xato, null — javobsiz */
function solve(uid: string, quizId: string, answers: (boolean | null)[], mode: 'exam' | 'study' | 'retry_wrong' = 'exam') {
  const quiz = getQuiz(quizId)!;
  const order = buildOrder(quiz.questions!);
  const a = createAttempt({ user_id: uid, quiz_id: quizId, mode, total: order.length, question_order: order });
  return finalizeAttempt('', a, answers.map((ok, i) => (ok === null ? -1 : ok ? quiz.questions![i].correctAnswer : (quiz.questions![i].correctAnswer + 1) % 4)), 10, 'completed', false)!;
}

describe('F5 — chipta raqami va xatolar daftari (baza)', () => {
  before(() => initDatabase());

  test("chipta raqami har egada 1 dan boshlanadi, o'chirilgan test raqami qayta berilmaydi", () => {
    const a = newUser(), b = newUser();
    const first = mkQuiz(a, 'A1'), second = mkQuiz(a, 'A2'), other = mkQuiz(b, 'B1');
    assert.deepEqual([first, second, other].map((q) => q.ticket_no), [1, 2, 1]);
    assert.equal(deleteQuiz(first.id, a), true);
    assert.equal(mkQuiz(a, 'A3').ticket_no, 3);
  });

  test("muharrir: yangi savolning ID si takrorlanmaydi, xatoda eski savollar joyida qoladi, noaniq savol o'rni saqlanadi", () => {
    const quiz = createQuiz({ user_id: newUser(), title: 'Muharrir', visibility: 'unlisted' } as any, [
      ...qs(2, 'Aniq'), { question: 'Noaniq?', options: ['a', 'b'], correctAnswer: -1, needsReview: true, reviewReason: 'none', sourceText: 'Noaniq?' } as any, ...qs(1, 'Oxirgi'),
    ]);
    const ids = () => getQuiz(quiz.id)!.questions!.map((q) => q.id);
    const [one, two, three] = getQuiz(quiz.id)!.questions!;
    const fresh = qs(1, 'Yangi')[0] as any;

    const added = updateQuiz(quiz.id, {}, [one, two, three, fresh])!;
    assert.deepEqual([added.total_questions, added.questions!.slice(0, 3).map((q) => q.id)], [4, [one.id, two.id, three.id]]);
    assert.equal(getReviewQuestions(quiz.id).find((q) => q.needsReview)!.position, 3);
    // Birinchisi o'chirilib, oxiriga yana bittasi qo'shildi: raqam oldingisi bilan bir xil chiqib qolmasin
    const again = updateQuiz(quiz.id, {}, [two, three, added.questions![3], fresh])!;
    assert.deepEqual([again.questions!.length, new Set(ids()).size], [4, 4]);

    // Boshqa testdagi savol ID si yuborilsa, u yangi savol deb olinadi
    const foreign = mkQuiz(newUser(), 'Begona', 1).questions![0];
    updateQuiz(quiz.id, {}, [two, { ...foreign, question: "O'zlashtirilgan?" }]);
    assert.ok(!ids().includes(foreign.id));
    assert.equal(getQuiz(foreign.quiz_id!)!.questions![0].question, foreign.question);

    const before = ids();
    assert.throws(() => updateQuiz(quiz.id, { title: 'Yarim' }, [two, { question: null } as any]));
    assert.deepEqual([ids(), getQuiz(quiz.id)!.title], [before, 'Muharrir']);
  });

  test('013-migratsiya: eski testlarga yaratilgan tartibda raqam beradi, tugagan urinishlardan xatolarni tiklaydi', () => {
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.filter((m) => m.version < 13)) m.up(db);
    const quiz = db.prepare("INSERT INTO quizzes (id, user_id, title, created_at) VALUES (?, ?, 'T', ?)");
    db.exec("INSERT INTO users (id, first_name) VALUES ('u', 'U'), ('v', 'V')");
    quiz.run('q-yangi', 'u', '2026-03-01 00:00:00');
    quiz.run('q-eski', 'u', '2026-01-01 00:00:00');
    quiz.run('q-v', 'v', '2026-02-01 00:00:00');
    for (const [id, text] of [['s1', 'Bir'], ['s2', 'Ikki'], ['s3', 'Uch'], ['s4', "To'rt"]]) {
      db.prepare("INSERT INTO questions (id, quiz_id, question_text, options, correct_answer) VALUES (?, 'q-eski', ?, '[\"a\",\"b\"]', 0)").run(id, text);
    }
    const done = db.prepare("INSERT INTO attempts (id, user_id, quiz_id, score, total, percentage, answers_given, mode, status, completed_at, wrong_questions, question_order) VALUES (?, 'u', 'q-eski', 0, 4, 0, '[]', ?, 'completed', ?, ?, ?)");
    // Eng eski yozuvda savol ID si yo'q (faqat matn), bittasi javobsiz qolgan, biri keyin o'chirilgan savol
    done.run('a1', 'exam', '2026-01-02 00:00:00', JSON.stringify([{ index: 0, question: 'Bir', userAnswer: 1 }, { index: 1, question: 'Ikki', userAnswer: 1 }, { index: 2, question: 'Uch', userAnswer: -1 }, { index: 9, question: "Yo'q", userAnswer: 1 }]), null);
    done.run('a2', 'exam', '2026-01-03 00:00:00', JSON.stringify([{ index: 0, question_id: 's1', userAnswer: 1 }, { index: 3, question_id: 's4', userAnswer: 1 }]), null);
    done.run('a3', 'retry_wrong', '2026-01-04 00:00:00', JSON.stringify([{ index: 0, question_id: 's1', userAnswer: 1 }]), JSON.stringify([{ id: 's1', perm: [0, 1] }, { id: 's4', perm: [0, 1] }]));

    MIGRATIONS.find((m) => m.version === 13)!.up(db);
    assert.deepEqual(db.prepare('SELECT id, ticket_no FROM quizzes ORDER BY id').all().map((r: any) => [r.id, r.ticket_no]), [['q-eski', 1], ['q-v', 1], ['q-yangi', 2]]);
    const rows = db.prepare('SELECT question_id, wrong_count, last_wrong_at, resolved_at FROM user_mistakes ORDER BY question_id').all().map((r: any) => [r.question_id, r.wrong_count, r.last_wrong_at, r.resolved_at]);
    assert.deepEqual(rows, [
      ['s1', 3, '2026-01-04 00:00:00', null],
      ['s2', 1, '2026-01-02 00:00:00', null],
      ['s4', 1, '2026-01-03 00:00:00', '2026-01-04 00:00:00'],
    ]);
    assert.equal(countOpenMistakes(db, 'u'), 2);
    db.close();
  });

  test("xato javobda ochiladi, javobsizi ochilmaydi; imtihonda to'g'ri topish yopmaydi, xatolar mashqida yopadi, qayta xato qilinsa yana ochiladi", () => {
    const uid = newUser();
    const quiz = mkQuiz(uid, 'Daftar');
    const db = getDatabase();
    const ids = quiz.questions!.map((q) => q.id!);
    const open = () => listOpenMistakes(db, uid).map((m) => ids.indexOf(m.question_id)).sort();
    solve(uid, quiz.id, [false, false, null, true]);
    assert.deepEqual(open(), [0, 1]);
    solve(uid, quiz.id, [true, false, true, true]);
    assert.deepEqual(open(), [0, 1], "imtihonda to'g'ri topilgani daftarni yopmaydi");
    assert.equal(listOpenMistakes(db, uid)[0].question_id, ids[1], "ko'proq xato qilingani oldin");
    solve(uid, quiz.id, [true, false, true, true], 'retry_wrong');
    assert.deepEqual(open(), [1]);
    solve(uid, quiz.id, [false, true, true, true], 'retry_wrong');
    assert.deepEqual(open(), [0]);
  });

  test("sanoqqa faqat hozir yechsa bo'ladigan savollar kiradi", () => {
    const owner = newUser(), uid = newUser();
    const pub = mkQuiz(owner, 'Ochiq'), gone = mkQuiz(owner, 'Yopiladi');
    solve(uid, pub.id, [false, false, true, true]);
    solve(uid, gone.id, [false, true, true, true]);
    const db = getDatabase();
    assert.equal(countOpenMistakes(db, uid), 3);
    db.prepare("UPDATE quizzes SET visibility = 'private', is_public = 0 WHERE id = ?").run(gone.id);
    assert.equal(countOpenMistakes(db, uid), 2, 'muallif testni yopdi');
    db.prepare('DELETE FROM questions WHERE id = ?').run(pub.questions![0].id!);
    assert.equal(countOpenMistakes(db, uid), 1, 'muallif savolni olib tashladi');
  });

  test("bir urinishdagi bir savol ikki marta sanalmaydi (o'rganish rejimi)", () => {
    const uid = newUser();
    const quiz = mkQuiz(uid, 'Sanoq');
    const key = [{ quiz_id: quiz.id, question_id: quiz.questions![0].id! }];
    const count = () => (getDatabase().prepare('SELECT wrong_count AS c FROM user_mistakes WHERE user_id = ?').get(uid) as any).c;
    openMistakes(getDatabase(), uid, key, '2020-01-01 00:00:00');
    openMistakes(getDatabase(), uid, key, '2020-01-01 00:00:00');
    assert.equal(count(), 1);
    openMistakes(getDatabase(), uid, key);
    assert.equal(count(), 2);
  });

  test("qayta tiklash bir xil natija beradi: bo'sh bazada ham xato bermaydi", () => {
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS) m.up(db);
    backfillMistakes(db);
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM user_mistakes').get() as any).c, 0);
    db.close();
  });

  test("yechilgan testni o'chirsa bo'ladi: ro'yxatlardan yo'qoladi, yechganlarning natijasi ochilaveradi", () => {
    const owner = newUser(), uid = newUser();
    const quiz = mkQuiz(owner, "O'chadigan");
    const r = solve(uid, quiz.id, [true, false, true, true]);
    createAttempt({ user_id: uid, quiz_id: quiz.id, total: 4 });
    assert.equal(deleteQuiz(quiz.id, uid), false, "begona o'chira olmaydi");
    assert.equal(deleteQuiz(quiz.id, owner), true);
    assert.equal(getQuiz(quiz.id), null);
    assert.equal(getDashboard(owner).quizCount, 0);
    assert.equal(countOpenMistakes(getDatabase(), uid), 0);
    assert.deepEqual(getUserAttempts(uid).map((a) => [a.quiz_title, a.status]), [["O'chadigan", 'completed']]);
    assert.equal(getAttempt(r.attempt!.id)!.percentage, 75);
    assert.equal(deleteQuiz(quiz.id, owner), false);
    const unused = mkQuiz(owner, 'Yechilmagan');
    assert.equal(deleteQuiz(unused.id, owner), true);
    assert.equal(getDatabase().prepare('SELECT 1 FROM quizzes WHERE id = ?').get(unused.id), undefined);
  });

  test("test reytingida har kim bir marta, xatolar mashqi hisobga kirmaydi", () => {
    const owner = newUser(), a = newUser('Aziza'), b = newUser('Botir');
    const quiz = mkQuiz(owner, 'Reyting');
    solve(a, quiz.id, [true, true, false, false]);
    solve(a, quiz.id, [true, true, true, false]);
    solve(b, quiz.id, [true, false, false, false]);
    solve(b, quiz.id, [true, true, true, true], 'retry_wrong');
    assert.deepEqual(getQuizLeaderboard(quiz.id).map((r) => [r.first_name, r.percentage]), [['Aziza', 75], ['Botir', 25]]);
  });

  test("ketma-ket kunlar uzilgan bo'lsa eski son ko'rsatilmaydi", () => {
    const day = (n: number) => addDays(tashkentDay(), -n); // kun Toshkent bo'yicha (v5/F8.2)
    assert.equal(currentStreak({ streak_days: 5, streak_updated_on: day(0) }), 5);
    assert.equal(currentStreak({ streak_days: 5, streak_updated_on: day(1) }), 5);
    assert.equal(currentStreak({ streak_days: 5, streak_updated_on: day(2) }), 5); // bitta o'tkazilgan kun dam olish kuni bo'ladi (v6/F4.3, DEC-035)
    assert.equal(currentStreak({ streak_days: 5, streak_updated_on: day(3) }), 0);
    assert.equal(currentStreak(null), 0);
  });

  test('kabinet: testlar soni oshsa ham so\'rovlar soni bir xil', () => {
    const count = (uid: string) => {
      const db = getDatabase();
      const real = db.prepare;
      let n = 0;
      db.prepare = (sql: string) => { n++; return real.call(db, sql); };
      try { getDashboard(uid); } finally { delete db.prepare; }
      return n;
    };
    const few = newUser(), many = newUser();
    mkQuiz(few, 'Bitta');
    for (let i = 0; i < 12; i++) solve(many, mkQuiz(many, `Kop ${i}`).id, [false, true, true, true]);
    assert.equal(count(many), count(few));
    assert.equal(getDashboard(many).mistakes, 12);
  });
});

describe('F5 — HTTP', () => {
  let srv: TestServer;
  let A: ReturnType<typeof api>, B: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>, GUEST: ReturnType<typeof api>;
  let aU: { uid: string; token: string }, bU: { uid: string; token: string };
  const make = async (as: ReturnType<typeof api>, title: string, extra: any = {}, n = 4) => {
    const r = await as('POST', '/api/quizzes', { title, questions: qs(n, title), ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.quiz;
  };
  before(async () => {
    srv = await startTestServer();
    [aU, bU] = [await demoLogin(srv.url), await demoLogin(srv.url)];
    A = api(srv.url, aU.token);
    B = api(srv.url, bU.token);
    ADMIN = api(srv.url, (await adminLogin(srv.url)).token);
    GUEST = api(srv.url);
  });
  after(async () => { await srv?.stop(); });

  test("kabinet: bo'sh holat, testlar, davom etayotgan urinish, oxirgi foiz, xatolar", async () => {
    assert.equal((await GUEST('GET', '/api/me/dashboard')).status, 401);
    const empty = (await A('GET', '/api/me/dashboard')).json;
    assert.deepEqual([empty.active, empty.quizzes, empty.quizCount, empty.mistakes, empty.streak], [null, [], 0, 0, 0]);

    const one = await make(A, 'Birinchi');
    const two = await make(A, 'Ikkinchi');
    const run = (await A('POST', '/api/attempts', { quizId: one.id, mode: 'exam' })).json.attempt;
    assert.equal((await A('GET', '/api/me/dashboard')).json.active, null, 'hali javob berilmagan');
    await A('PUT', `/api/attempts/${run.id}/answers`, { answersGiven: [0, null, 1, -1] });
    const mid = (await A('GET', '/api/me/dashboard')).json;
    assert.deepEqual(mid.active, { attemptId: run.id, quizId: one.id, title: 'Birinchi', mode: 'exam', ticket: 1, done: 2, total: 4, next: 2 });
    assert.deepEqual(mid.quizzes.map((q: any) => [q.title, q.ticket, q.total, q.percentage, q.mistakes]), [['Ikkinchi', 2, 4, null, 0], ['Birinchi', 1, 4, null, 0]]);
    assert.equal(two.ticket_no, 2);

    await A('POST', `/api/attempts/${run.id}/finish`, { answersGiven: [0, 0, 0, 3] });
    const done = (await A('GET', '/api/me/dashboard')).json;
    assert.equal(done.active, null);
    assert.deepEqual([done.quizzes[1].percentage, done.quizzes[1].mistakes, done.mistakes], [50, 2, 2]);
    assert.equal((await B('GET', '/api/me/dashboard')).json.quizCount, 0, 'begonaning testi chiqmaydi');
  });

  test('barcha testlardagi xatolar birga yechiladi: bepul tarifda 402, tugagach yopiladi', async () => {
    const one = await make(B, 'Kimyo', { visibility: 'private' });
    const two = await make(B, 'Fizika', { visibility: 'private' });
    for (const quiz of [one, two]) {
      const run = (await B('POST', '/api/attempts', { quizId: quiz.id })).json.attempt;
      await B('POST', `/api/attempts/${run.id}/finish`, { answersGiven: [0, 0, 2, 3] }); // 2-savol xato
    }
    const free = await B('POST', '/api/attempts', { scope: 'mistakes', mode: 'retry_wrong' });
    assert.equal(free.status, 402);
    assert.equal((await B('POST', '/api/attempts', { mode: 'exam' })).status, 400, 'testsiz oddiy urinish ochilmaydi');
    await ADMIN('POST', `/api/admin/users/${bU.uid}/subscription`, { plan: 'start', durationDays: 7, reason: 'test', notifyUser: false });

    const start = await B('POST', '/api/attempts', { scope: 'mistakes', mode: 'retry_wrong' });
    assert.equal(start.status, 200, JSON.stringify(start.json));
    const { attempt, questions } = start.json;
    assert.equal(attempt.quiz_title, 'Xatolarim');
    assert.deepEqual(questions.map((q: any) => q.question).sort(), ['Fizika 2?', 'Kimyo 2?']);
    assert.doesNotMatch(JSON.stringify(start.json), /correctAnswer|perm/);
    assert.equal((await A('GET', `/api/attempts/${attempt.id}`)).status, 403);

    // Shu testlarning o'z urinishiga aralashmaydi, alohida davom ettiriladi
    assert.equal((await B('GET', `/api/attempts/active/${attempt.quiz_id}`)).json.hasActive, false);
    const pick = (ok: boolean[]) => questions.map((q: any, i: number) => q.options.indexOf(ok[i] ? 'b' : 'a'));
    await B('PUT', `/api/attempts/${attempt.id}/answers`, { answersGiven: [pick([true, false])[0], -1] });
    const active = (await B('GET', '/api/attempts/active/mistakes')).json;
    assert.deepEqual([active.hasActive, active.attempt.id, active.questions.length], [true, attempt.id, 2]);
    const dash = (await B('GET', '/api/me/dashboard')).json;
    assert.deepEqual([dash.active.title, dash.active.quizId, dash.active.ticket, dash.mistakes], ['Xatolarim', null, null, 2]);

    const fin = await B('POST', `/api/attempts/${attempt.id}/finish`, { answersGiven: pick([true, false]) });
    assert.deepEqual([fin.json.attempt.score, fin.json.attempt.total, fin.json.wrong_questions.length], [1, 2, 1]);
    assert.equal((await B('GET', '/api/me/dashboard')).json.mistakes, 1);
    const result = (await B('GET', `/api/attempts/${attempt.id}`)).json;
    assert.deepEqual([result.quiz.title, result.quiz.questions.length], ['Xatolarim', 2]);
    assert.equal((await B('GET', '/api/me/dashboard')).json.quizzes[0].percentage, 75, 'aralash mashq testning foizini almashtirmaydi');

    // Bitta test bo'yicha: urinish ko'rsatilmasa daftardagi ochiq xatolar olinadi
    const left = questions[1].question.startsWith('Kimyo') ? one : two;
    const single = await B('POST', '/api/attempts', { quizId: left.id, mode: 'retry_wrong' });
    assert.deepEqual(single.json.questions.map((q: any) => q.question), [questions[1].question]);
    await B('POST', `/api/attempts/${single.json.attempt.id}/finish`, { answersGiven: [1] });
    const none = await B('POST', '/api/attempts', { scope: 'mistakes', mode: 'retry_wrong' });
    assert.deepEqual([none.status, none.json.code], [400, 'NO_WRONG_QUESTIONS']);
  });

  test("taymer: qolgan vaqtni server aytadi (yangi va davom ettirilgan urinishda), chegarasiz testda yo'q", async () => {
    const quiz = await make(A, 'Vaqtli', { timeLimitMinutes: 10 });
    const near = (v: unknown) => assert.ok(typeof v === 'number' && v > 590 && v <= 600, String(v));
    const made = (await A('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' })).json.attempt;
    near(made.time_left_seconds);
    near((await A('GET', `/api/attempts/active/${quiz.id}`)).json.attempt.time_left_seconds);
    const free = await make(A, 'Vaqtsiz');
    assert.equal((await A('POST', '/api/attempts', { quizId: free.id, mode: 'exam' })).json.attempt.time_left_seconds, null);
  });

  test("o'rganish rejimida xato javob shu zahoti daftarga tushadi", async () => {
    const quiz = await make(A, 'Organish');
    const base = (await A('GET', '/api/me/dashboard')).json.mistakes;
    const run = (await A('POST', '/api/attempts', { quizId: quiz.id, mode: 'study' })).json.attempt;
    await A('POST', `/api/attempts/${run.id}/answer`, { questionIndex: 0, chosenOption: 2 });
    assert.equal((await A('GET', '/api/me/dashboard')).json.mistakes, base + 1);
    await A('POST', `/api/attempts/${run.id}/finish`, {});
    assert.equal((await A('GET', '/api/me/dashboard')).json.mistakes, base + 1);
  });

  test("tarix: sahifalab, faqat o'ziniki, javoblarsiz; tugallanmaganida javob berilganlar soni; statistikaga faqat tugaganlar kiradi", async () => {
    const C = api(srv.url, (await demoLogin(srv.url)).token);
    const quiz = await make(A, 'f5tarix', { visibility: 'public' });
    const solveBy = async (answers: number[]) => { const a = (await C('POST', '/api/attempts', { quizId: quiz.id })).json.attempt; await C('POST', `/api/attempts/${a.id}/finish`, { answersGiven: answers }); return a.id; };
    const first = await solveBy([0, 1, 2, 3]);
    await solveBy([-1, -1, -1, -1]);
    const live = (await C('POST', '/api/attempts', { quizId: quiz.id })).json.attempt;
    await C('PUT', `/api/attempts/${live.id}/answers`, { answersGiven: [1, -1, 0, -1] });

    const page = (await C('GET', '/api/attempts?limit=2')).json;
    assert.deepEqual([page.total, page.attempts.length], [3, 2]);
    const rest = (await C('GET', '/api/attempts?limit=2&offset=2')).json.attempts;
    const all = [...page.attempts, ...rest];
    assert.equal(new Set(all.map((a: any) => a.id)).size, 3);
    const byId = (id: string) => all.find((a: any) => a.id === id);
    assert.deepEqual([byId(live.id).status, byId(live.id).answered, byId(first).answered, byId(first).quiz_title], ['in_progress', 2, null, 'f5tarix']);
    assert.ok(!/answers_given|wrong_questions|question_order|correct/.test(JSON.stringify(all)));
    assert.ok(!(await B('GET', '/api/attempts?limit=100')).json.attempts.some((a: any) => a.id === first));
    assert.equal((await C('GET', '/api/attempts?limit=-1&offset=x')).status, 200);

    const stats = (await C('GET', '/api/users/me/stats')).json.stats;
    const done = all.filter((a: any) => a.status !== 'in_progress').map((a: any) => a.percentage);
    assert.deepEqual([stats.total_attempts, stats.best_score, stats.avg_percentage], [2, Math.max(...done), Math.round((done[0] + done[1]) / 2)]);
  });

  test("kutubxona: yechilgan soniga tugallanmagan urinish kirmaydi, qidiruvda o', oʻ va o‘ bir xil", async () => {
    const title = "f5belgi Soʻz o‘yini, qo'shma";
    const quiz = await make(A, title, { visibility: 'public', category: 'Tibbiyot' });
    const find = async (q: string) => (await GUEST('GET', `/api/library/public?q=${encodeURIComponent(q)}`)).json.quizzes.filter((x: any) => x.id === quiz.id);
    for (const q of ["f5belgi so'z", 'f5belgi soʻz', 'f5belgi so‘z', "o'yini, qo’shma", 'qo`shma']) assert.equal((await find(q)).length, 1, q);
    assert.equal((await find("f5belgi soz")).length, 0);

    const run = (await B('POST', '/api/attempts', { quizId: quiz.id })).json.attempt;
    assert.equal((await find('f5belgi'))[0].attempts_count, 0);
    await B('POST', `/api/attempts/${run.id}/finish`, { answersGiven: [0, 1, 2, 3] });
    assert.equal((await find('f5belgi'))[0].attempts_count, 1);
  });

  test("kutubxona: fanlar soni, sahifalar, alifbo tartibi, saqlangan belgisi; muallif ID si chiqmaydi", async () => {
    const names = ['Zoologiya', 'Anatomiya', 'Botanika'];
    for (const n of names) await make(A, `f5kut ${n}`, { visibility: 'public', category: n === 'Botanika' ? 'Pedagogika' : 'Tibbiyot' });
    await make(A, 'f5kut yopiq', { visibility: 'private', category: 'Tibbiyot' });
    const all = (await GUEST('GET', '/api/library/public?q=f5kut&sort=title')).json;
    assert.deepEqual(all.quizzes.map((q: any) => q.title), ['f5kut Anatomiya', 'f5kut Botanika', 'f5kut Zoologiya']);
    assert.deepEqual([all.counts, all.total, all.page, all.pages], [{ Tibbiyot: 2, Pedagogika: 1 }, 3, 1, 1]);
    const med = (await GUEST('GET', '/api/library/public?q=f5kut&category=Tibbiyot&limit=1&page=2&sort=title')).json;
    assert.deepEqual([med.quizzes.map((q: any) => q.title), med.total, med.pages, med.counts.Pedagogika], [['f5kut Zoologiya'], 2, 2, 1]);
    assert.equal((await GUEST('GET', '/api/library/public?limit=-5&page=0&sort=;drop')).status, 200);

    const id = all.quizzes[0].id;
    await B('POST', `/api/library/saved/${id}`);
    const flags = async (as: ReturnType<typeof api>) => { const q = (await as('GET', '/api/library/public?q=f5kut%20Ana')).json.quizzes[0]; return [q.isOwn, q.isSaved]; };
    assert.deepEqual([await flags(A), await flags(B), await flags(GUEST)], [[true, false], [false, true], [false, false]]);
    for (const url of ['/api/library/public', '/api/library/featured', '/api/quizzes', `/api/quizzes/${id}`, `/api/quizzes/slug/${all.quizzes[0].slug}`]) {
      assert.ok(!JSON.stringify((await GUEST('GET', url)).json).includes(aU.uid), url);
    }
    const run = (await A('POST', '/api/attempts', { quizId: id })).json.attempt;
    await A('POST', `/api/attempts/${run.id}/finish`, { answersGiven: [0, 1, 2, 3] });
    const board = (await GUEST('GET', `/api/quizzes/${id}/leaderboard`)).json.leaderboard;
    assert.deepEqual([board.length, board[0].isMe, 'user_id' in board[0]], [1, false, false]);
    assert.equal((await A('GET', `/api/quizzes/${id}/leaderboard`)).json.leaderboard[0].isMe, true);
  });

  test("tariflar: narx, muddat va serverda tekshiriladigan haqiqiy limitlar", async () => {
    const { plans, limits } = (await GUEST('GET', '/api/pricing/plans')).json;
    assert.deepEqual(Object.keys(limits).sort(), ['free', 'master', 'pro', 'start']);
    for (const [id, l] of Object.entries<any>(limits)) {
      const e = PLAN_ENTITLEMENTS[id];
      assert.deepEqual([l.aiPerDay, l.wrongOnly, l.flashcards, l.editor, l.exportFormats], [e.ai_daily_limit, e.wrong_only, e.flashcards, e.editor, e.export_formats]);
      if (id !== 'free') assert.ok(plans[id].price > 0 && plans[id].durationDays > 0);
    }
  });

  test("tekshirish: savolning fayldagi o'rni va belgilab bo'lingan savollar", async () => {
    const ok = (n: number) => ({ question: `Aniq ${n}?`, options: ['a', 'b'], correctAnswer: 0 });
    const unsure = (n: number) => ({ question: `Noaniq ${n}?`, options: ['a', 'b'], correctAnswer: -1, needsReview: true, reviewReason: 'none', sourceText: `Noaniq ${n}?\na\nb` });
    const quiz = await make(A, 'Tekshirish', { questions: [ok(1), unsure(2), ok(3), unsure(4)] });
    const first = (await A('GET', `/api/quizzes/${quiz.id}/review`)).json;
    assert.deepEqual([first.totalInFile, first.questions.map((q: any) => q.position), first.answered], [4, [2, 4], []]);
    await A('PATCH', `/api/quizzes/${quiz.id}/questions/${first.questions[0].id}/answer`, { correctAnswer: 1 });
    const next = (await A('GET', `/api/quizzes/${quiz.id}/review`)).json;
    assert.deepEqual([next.totalInFile, next.questions.map((q: any) => q.position), next.answered.map((q: any) => [q.position, q.correctAnswer])], [4, [4], [[2, 1]]]);
  });

  test("natijasi bor testni egasi o'chira oladi", async () => {
    const quiz = await make(A, 'Ochiriladi', { visibility: 'public' });
    const run = (await B('POST', '/api/attempts', { quizId: quiz.id })).json.attempt;
    await B('POST', `/api/attempts/${run.id}/finish`, { answersGiven: [0, 0, 0, 0] });
    assert.equal((await A('DELETE', `/api/quizzes/${quiz.id}`)).status, 200);
    assert.equal((await A('GET', `/api/quizzes/${quiz.id}`)).status, 404);
    assert.equal((await B('GET', `/api/quizzes/slug/${quiz.slug}`)).status, 404);
    assert.equal((await B('GET', `/api/attempts/${run.id}`)).json.quiz.questions.length, 4);
    assert.equal((await B('POST', '/api/attempts', { quizId: quiz.id })).status, 404);
  });
});
