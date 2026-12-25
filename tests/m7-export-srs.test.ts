/**
 * M7 — Eksport (txt/docx/xlsx, paywall 402, qayta import), Flashcards oraliq takrorlash, Editor (Pro) saqlash.
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { startTestServer, demoLogin, adminLogin, api, type TestServer } from './helpers/server.ts';
import { parseHemisQuizWithReport } from '../shared/parser/hemis-parser.ts';
import { extractDocxText } from '../shared/parser/docx-extract.ts';
import { toHemisTxt, toDocx, toXlsx, contentDisposition } from '../src/services/export.ts';
import { nextState, BOX_INTERVAL_MS, buildSession } from '../src/services/flashcards.ts';
import { initDatabase, getDatabase, upsertUser } from '../src/lib/db.ts';

const QS = [
  { question: "O'zbekiston poytaxti & <markazi>?", options: ['Toshkent', 'Samarqand', 'Buxoro', 'Xiva'], correctAnswer: 0, explanation: 'Izoh' },
  { question: '2+2 nechchi?', options: ['3', '4', '5', '6'], correctAnswer: 1 },
  { question: "Oltita variant", options: ['a', 'b', 'c', 'd', 'e', 'f'], correctAnswer: 5 },
  { question: 'Ikkita variant', options: ["to'g'ri", "noto'g'ri"], correctAnswer: 0 },
];

describe('M7 — Eksport formatlari', () => {
  test("txt (HEMIS) va docx (qalin=to'g'ri) QAYTA IMPORT qilinganda aynan shu savollar chiqadi", async () => {
    const t = parseHemisQuizWithReport(toHemisTxt(QS));
    assert.equal(t.needsReviewCount, 0);
    assert.deepEqual(t.questions.map((q) => [q.question, q.options, q.correctAnswer]), QS.map((q) => [q.question, q.options, q.correctAnswer]));

    const x = await extractDocxText(await toDocx('Sinov', QS));
    const d = parseHemisQuizWithReport(x.text);
    assert.equal(d.totalFound, 4);
    assert.equal(d.needsReviewCount, 0);
    assert.deepEqual(d.questions.map((q) => q.correctAnswer), [0, 1, 5, 0]);
    assert.deepEqual(d.questions.map((q) => q.question), QS.map((q) => q.question));
  });

  test("xlsx: haqiqiy OOXML zip, sarlavha + har savol uchun qator, to'g'ri javob harfi; maxsus belgilar escape", async () => {
    const buf = await toXlsx('Fizika: 1/2', QS);
    const zip = await JSZip.loadAsync(buf);
    assert.ok(zip.file('xl/workbook.xml') && zip.file('xl/worksheets/sheet1.xml'));
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    assert.equal((sheet.match(/<row /g) || []).length, 5);
    assert.ok(sheet.includes('&amp; &lt;markazi&gt;'));
    assert.ok(!/<[^>]*<markazi>/.test(sheet));
    const wb = await zip.file('xl/workbook.xml')!.async('string');
    assert.ok(!/[\/\\:]/.test(/<sheet name="([^"]*)"/.exec(wb)![1]), 'varaq nomida taqiqlangan belgilar yo\'q');
  });

  test("fayl nomi sarlavhasi: kirill/maxsus belgilar va CRLF in'ektsiyasi xavfsiz", () => {
    const h = contentDisposition('Тест "1"\r\nSet-Cookie: x=1', 'docx');
    assert.ok(!/[\r\n]/.test(h));
    assert.match(h, /filename\*=UTF-8''/);
    assert.ok(!h.includes('"1"'));
  });
});

describe('M7 — Flashcards: oraliq takrorlash', () => {
  before(() => initDatabase());

  test('qutilar: again→0, good→+1, easy→+2, hard→joyida (yarim oraliq); maksimum 5', () => {
    const now = 1_000_000;
    assert.equal(nextState(3, 'again', now).box, 0);
    assert.equal(nextState(3, 'again', now).dueAt, now + BOX_INTERVAL_MS[0]);
    assert.equal(nextState(1, 'good', now).box, 2);
    assert.equal(nextState(1, 'easy', now).box, 3);
    assert.equal(nextState(5, 'easy', now).box, 5);
    assert.equal(nextState(2, 'hard', now).box, 2);
    assert.equal(nextState(2, 'hard', now).dueAt, now + BOX_INTERVAL_MS[2] / 2);
    // oraliq quti oshgani sayin oshadi
    for (let i = 1; i < BOX_INTERVAL_MS.length; i++) assert.ok(BOX_INTERVAL_MS[i] > BOX_INTERVAL_MS[i - 1]);
  });

  test("sessiya: yangi kartalar cheklangan; baholangan karta muddatigacha ko'rinmaydi; muddati kelgach qaytadi; 'again' tezroq", async () => {
    const { review } = await import('../src/services/flashcards.ts');
    upsertUser({ id: 'fc_user', first_name: 'F', role: 'student' });
    getDatabase().prepare("INSERT INTO quizzes (id, user_id, title, source_type, total_questions, visibility, status, is_public) VALUES ('fcq', 'fc_user', 'F', 'manual', 1, 'private', 'published', 0)").run();
    const questions = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, question: `S${i}`, options: ['a', 'b'], correctAnswer: 0 }));
    const t0 = 10_000_000;

    const s1 = buildSession('fc_user', 'fcq', questions, { now: t0 });
    assert.equal(s1.cards.length, 10, 'kuniga 10 ta yangi karta');
    assert.equal(s1.stats.fresh, 25);

    review('fc_user', 'fcq', 'q0', 'easy', t0);   // box 2 → 3 kun
    review('fc_user', 'fcq', 'q1', 'again', t0);  // box 0 → 10 daqiqa
    const s2 = buildSession('fc_user', 'fcq', questions, { now: t0 + 60_000 });
    assert.ok(!s2.cards.some((c) => c.id === 'q0' || c.id === 'q1'), 'muddati kelmagan kartalar ko\'rinmaydi');
    assert.equal(s2.stats.fresh, 23);

    const s3 = buildSession('fc_user', 'fcq', questions, { now: t0 + 11 * 60_000 });
    assert.equal(s3.cards[0].id, 'q1', "muddati kelgan 'again' kartasi birinchi");
    assert.ok(!s3.cards.some((c) => c.id === 'q0'));
    const s4 = buildSession('fc_user', 'fcq', questions, { now: t0 + 4 * 86_400_000 });
    assert.ok(s4.cards.slice(0, 2).map((c) => c.id).sort().join() === 'q0,q1');
    assert.equal(s4.stats.due, 2);
  });
});

describe('M7 — HTTP: eksport paywall (402), egalik, flashcards, Editor', () => {
  let srv: TestServer;
  let free: ReturnType<typeof api>, pro: ReturnType<typeof api>, other: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>;
  let proU: { uid: string; token: string };
  let quizId = '';
  let freeQuizId = '';

  before(async () => {
    srv = await startTestServer();
    const f = await demoLogin(srv.url);
    proU = await demoLogin(srv.url);
    const o = await demoLogin(srv.url);
    free = api(srv.url, f.token);
    pro = api(srv.url, proU.token);
    other = api(srv.url, o.token);
    ADMIN = api(srv.url, (await adminLogin(srv.url)).token);
    await ADMIN('POST', `/api/admin/users/${proU.uid}/subscription`, { plan: 'pro', durationDays: 30, reason: 't', notifyUser: false });
    const q = await pro('POST', '/api/quizzes', { title: 'Eksport testi', questions: QS, visibility: 'public' });
    quizId = q.json.quiz.id;
    freeQuizId = (await free('POST', '/api/quizzes', { title: 'Bepul testi', questions: QS, visibility: 'public' })).json.quiz.id;
  });
  after(async () => {
    await srv?.stop();
  });

  const raw = async (token: string, path: string) => {
    const r = await fetch(srv.url + path, { headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
  };

  test("bepul foydalanuvchi eksportga kirsa 402 (paywall, kerakli tarif ko'rsatiladi)", async () => {
    for (const f of ['txt', 'docx', 'xlsx']) {
      const r = await free('GET', `/api/quizzes/${freeQuizId}/export?format=${f}`);
      assert.equal(r.status, 402, f);
      assert.equal(r.json.paywall, true);
      assert.equal(r.json.requiredPlan, 'pro');
    }
    assert.equal((await free('GET', `/api/quizzes/${freeQuizId}/flashcards/session`)).status, 402);
    assert.equal((await free('PUT', `/api/quizzes/${freeQuizId}`, { title: 'x' })).status, 402);
  });

  test("Pro: txt/docx/xlsx yuklanadi (to'g'ri Content-Type va nom); json faqat Master; noto'g'ri format rad", async () => {
    const txt = await raw(proU.token, `/api/quizzes/${quizId}/export?format=txt`);
    assert.equal(txt.status, 200);
    assert.match(txt.headers.get('content-type')!, /text\/plain/);
    assert.equal(parseHemisQuizWithReport(txt.buf.toString('utf8')).totalFound, 4);

    const docx = await raw(proU.token, `/api/quizzes/${quizId}/export?format=docx`);
    assert.equal(docx.status, 200);
    assert.match(docx.headers.get('content-type')!, /wordprocessingml/);
    assert.match(docx.headers.get('content-disposition')!, /Eksport testi\.docx/);
    assert.equal(parseHemisQuizWithReport((await extractDocxText(docx.buf)).text).needsReviewCount, 0);

    const xlsx = await raw(proU.token, `/api/quizzes/${quizId}/export?format=xlsx`);
    assert.equal(xlsx.status, 200);
    assert.ok((await JSZip.loadAsync(xlsx.buf)).file('xl/worksheets/sheet1.xml'));

    assert.equal((await pro('GET', `/api/quizzes/${quizId}/export?format=json`)).status, 402, 'json — Master');
    assert.equal((await pro('GET', `/api/quizzes/${quizId}/export?format=exe`)).status, 402);
  });

  test("eksport faqat test egasiga: Pro bo'lgan begona 403", async () => {
    const o = await demoLogin(srv.url);
    await ADMIN('POST', `/api/admin/users/${o.uid}/subscription`, { plan: 'pro', durationDays: 5, reason: 't', notifyUser: false });
    const r = await raw(o.token, `/api/quizzes/${quizId}/export?format=txt`);
    assert.equal(r.status, 403);
  });

  test("Flashcards (Pro): sessiya → baholash → karta kutish ro'yxatiga o'tadi; begona savol/noto'g'ri baho rad; boshqa foydalanuvchi progressi alohida", async () => {
    const s1 = await pro('GET', `/api/quizzes/${quizId}/flashcards/session`);
    assert.equal(s1.status, 200);
    assert.equal(s1.json.cards.length, 4);
    assert.ok('correctAnswer' in s1.json.cards[0], "flashcards — o'rganish rejimi: javoblar Pro ga ko'rinadi");
    const id = s1.json.cards[0].id;
    assert.equal((await pro('POST', `/api/quizzes/${quizId}/flashcards/review`, { questionId: id, grade: 'good' })).status, 200);
    assert.equal((await pro('POST', `/api/quizzes/${quizId}/flashcards/review`, { questionId: id, grade: 'ajoyib' })).status, 400);
    assert.equal((await pro('POST', `/api/quizzes/${quizId}/flashcards/review`, { questionId: 'begona', grade: 'good' })).status, 404);
    const s2 = await pro('GET', `/api/quizzes/${quizId}/flashcards/session`);
    assert.ok(!s2.json.cards.some((c: any) => c.id === id));
    assert.equal(s2.json.stats.fresh, 3);

    // Boshqa Pro foydalanuvchida progress yo'q
    const o = await demoLogin(srv.url);
    await ADMIN('POST', `/api/admin/users/${o.uid}/subscription`, { plan: 'pro', durationDays: 5, reason: 't', notifyUser: false });
    assert.equal((await api(srv.url, o.token)('GET', `/api/quizzes/${quizId}/flashcards/session`)).json.cards.length, 4);
  });

  test("Editor (Pro): ketma-ket saqlash (avtosaqlash) ishlaydi, oxirgi holat qoladi; yaroqsiz savol 400; begona 403", async () => {
    for (let i = 1; i <= 3; i++) {
      const r = await pro('PUT', `/api/quizzes/${quizId}`, { title: `Tahrir ${i}`, questions: QS.map((q) => ({ ...q, question: `${q.question} v${i}` })) });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    }
    const got = await pro('GET', `/api/quizzes/${quizId}`);
    assert.equal(got.json.quiz.title, 'Tahrir 3');
    assert.match(got.json.quiz.questions[1].question, /v3$/);
    assert.equal(got.json.quiz.questions.length, 4);
    assert.equal((await pro('PUT', `/api/quizzes/${quizId}`, { questions: [{ question: 'x', options: ['bitta'], correctAnswer: 0 }] })).status, 400);
    assert.equal((await other('PUT', `/api/quizzes/${quizId}`, { title: 'buzish' })).status, 402);
    const o = await demoLogin(srv.url);
    await ADMIN('POST', `/api/admin/users/${o.uid}/subscription`, { plan: 'pro', durationDays: 5, reason: 't', notifyUser: false });
    assert.equal((await api(srv.url, o.token)('PUT', `/api/quizzes/${quizId}`, { title: 'buzish' })).status, 403);
  });
});
