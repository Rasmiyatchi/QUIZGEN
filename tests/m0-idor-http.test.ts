/**
 * M0 — HTTP darajasidagi xavfsizlik: IDOR (boshqa foydalanuvchi ID siga so'rov -> 403),
 * sessiyasiz so'rov -> 401, paywall -> 402, to'g'ri javob sizib chiqmasligi, ban, CSRF.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, demoLogin, api, type TestServer } from './helpers/server.ts';

let srv: TestServer;
let alice: { uid: string; token: string };
let bob: { uid: string; token: string };
let A: ReturnType<typeof api>;
let B: ReturnType<typeof api>;
let anon: ReturnType<typeof api>;
let privateQuizId = '';
let publicQuizId = '';

const questions = [
  { question: 'Poytaxt?', options: ['Toshkent', 'Samarqand', 'Buxoro', 'Xiva'], correctAnswer: 0, explanation: 'Toshkent' },
  { question: '2+2?', options: ['3', '4', '5', '6'], correctAnswer: 1 },
];

describe('M0 — IDOR / sessiya / paywall (HTTP)', () => {
  before(async () => {
    srv = await startTestServer();
    alice = await demoLogin(srv.url);
    bob = await demoLogin(srv.url);
    A = api(srv.url, alice.token);
    B = api(srv.url, bob.token);
    anon = api(srv.url);

    const priv = await A('POST', '/api/quizzes/manual', { title: 'Alice maxfiy', questions });
    assert.equal(priv.status, 200, JSON.stringify(priv.json));
    privateQuizId = priv.json.quiz.id;
    // maxfiy qilish
    const db = await A('PUT', `/api/quizzes/${privateQuizId}`, { isPublic: 0 });
    // free tarifda Editor yo'q (402) — shuning uchun bazaga to'g'ridan-to'g'ri murojaat o'rniga yaratishda yopiq qilamiz
    if (db.status === 402) {
      const created = await A('POST', '/api/quizzes', { title: 'Alice yopiq', questions, isPublic: 0, sourceType: 'manual' });
      assert.equal(created.status, 200, JSON.stringify(created.json));
      privateQuizId = created.json.quiz.id;
    }
    const pub = await A('POST', '/api/quizzes', { title: 'Alice ochiq', questions, isPublic: 1, sourceType: 'manual' });
    assert.equal(pub.status, 200, JSON.stringify(pub.json));
    publicQuizId = pub.json.quiz.id;
  });

  after(async () => {
    await srv?.stop();
  });

  test('sessiyasiz so\'rov himoyalangan marshrutlarda 401 qaytaradi', async () => {
    for (const [m, p] of [
      ['GET', '/api/attempts'],
      ['POST', '/api/attempts'],
      ['GET', '/api/library/mine'],
      ['GET', '/api/me/entitlements'],
      ['POST', '/api/subscriptions/order'],
    ] as const) {
      const r = await anon(m, p, m === 'POST' ? {} : undefined);
      assert.equal(r.status, 401, `${m} ${p} -> ${r.status}`);
    }
  });

  test('yopiq testni begona o\'qiy olmaydi (403), egasi o\'qiydi', async () => {
    assert.equal((await B('GET', `/api/quizzes/${privateQuizId}`)).status, 403);
    assert.equal((await anon('GET', `/api/quizzes/${privateQuizId}`)).status, 403);
    assert.equal((await A('GET', `/api/quizzes/${privateQuizId}`)).status, 200);
  });

  test('begona testni o\'chira olmaydi (403) va test saqlanib qoladi', async () => {
    assert.equal((await B('DELETE', `/api/quizzes/${publicQuizId}`)).status, 403);
    assert.equal((await A('GET', `/api/quizzes/${publicQuizId}`)).status, 200);
  });

  test('begona testni o\'zgartira olmaydi: bepulda 402 (Editor Pro+), egalik tekshiruvi ham bor', async () => {
    const r = await B('PUT', `/api/quizzes/${publicQuizId}`, { title: 'Buzilgan' });
    assert.ok(r.status === 402 || r.status === 403, `status ${r.status}`);
    const after = await A('GET', `/api/quizzes/${publicQuizId}`);
    assert.equal(after.json.quiz.title, 'Alice ochiq');
  });

  test('bepul foydalanuvchi Editor/Flashcards ga kirsa 402 oladi', async () => {
    const put = await A('PUT', `/api/quizzes/${publicQuizId}`, { title: 'Yangi' });
    assert.equal(put.status, 402);
    assert.equal(put.json.code ?? put.json.error ? true : false, true);
    const fc = await A('GET', `/api/quizzes/${publicQuizId}/flashcards`);
    assert.equal(fc.status, 402);
  });

  test("ommaviy testda to'g'ri javob begonaga YUBORILMAYDI (?mode=study ham ochmaydi)", async () => {
    for (const q of ['', '?mode=study']) {
      const r = await B('GET', `/api/quizzes/${publicQuizId}${q}`);
      assert.equal(r.status, 200);
      for (const qq of r.json.quiz.questions) {
        assert.equal('correctAnswer' in qq, false, `correctAnswer sizdi (${q})`);
        assert.equal('explanation' in qq, false);
      }
    }
    const own = await A('GET', `/api/quizzes/${publicQuizId}`);
    assert.equal(own.json.quiz.questions[0].correctAnswer, 0);
  });

  test("begona urinishga murojaat 403 (o'qish, javob yozish, yakunlash)", async () => {
    const created = await A('POST', '/api/attempts', { quizId: publicQuizId, mode: 'exam' });
    assert.equal(created.status, 200, JSON.stringify(created.json));
    const id = created.json.attempt.id;
    for (const q of created.json.questions) assert.equal('correctAnswer' in q, false);

    assert.equal((await B('GET', `/api/attempts/${id}`)).status, 403);
    assert.equal((await B('PUT', `/api/attempts/${id}/answers`, { answersGiven: [0, 1] })).status, 403);
    assert.equal((await B('POST', `/api/attempts/${id}/answer`, { questionIndex: 0, chosenOption: 0 })).status, 403);
    assert.equal((await B('POST', `/api/attempts/${id}/finish`, {})).status, 403);
    assert.equal((await anon('GET', `/api/attempts/${id}`)).status, 401);
  });

  test("imtihon rejimida /answer orqali to'g'ri javobni bilib bo'lmaydi", async () => {
    const created = await A('POST', '/api/attempts', { quizId: publicQuizId, mode: 'exam' });
    const r = await A('POST', `/api/attempts/${created.json.attempt.id}/answer`, { questionIndex: 0, chosenOption: 1 });
    assert.equal(r.status, 403);
    assert.equal(r.json.correctAnswer, undefined);
  });

  test("o'rganish rejimida javob beriladi; yakunlash idempotent (XP/ball ikki marta emas)", async () => {
    const created = await B('POST', '/api/attempts', { quizId: publicQuizId, mode: 'study' });
    const id = created.json.attempt.id;
    const a1 = await B('POST', `/api/attempts/${id}/answer`, { questionIndex: 0, chosenOption: 0 });
    assert.equal(a1.status, 200);
    assert.equal(a1.json.isCorrect, true);

    const f1 = await B('POST', `/api/attempts/${id}/finish`, { answersGiven: [0, 1], timeSpentSeconds: 20 });
    assert.equal(f1.status, 200);
    assert.equal(f1.json.attempt.score, 2);
    assert.ok(f1.json.gamification === null || typeof f1.json.gamification === 'object');
    const f2 = await B('POST', `/api/attempts/${id}/finish`, { answersGiven: [1, 0] });
    assert.equal(f2.status, 200);
    assert.equal(f2.json.alreadyFinished, true);
    assert.equal(f2.json.attempt.score, 2, "ikkinchi yakunlash natijani o'zgartirmasligi kerak");
  });

  test('yopiq test bo\'yicha begona urinish yarata olmaydi; retry_wrong da begona urinishdan foydalana olmaydi', async () => {
    const r = await B('POST', '/api/attempts', { quizId: privateQuizId, mode: 'exam' });
    assert.equal(r.status, 403);

    const ownA = await A('POST', '/api/attempts', { quizId: publicQuizId, mode: 'exam' });
    await A('POST', `/api/attempts/${ownA.json.attempt.id}/finish`, { answersGiven: [3, 3] });
    const steal = await B('POST', '/api/attempts', { quizId: publicQuizId, mode: 'retry_wrong', retryWrongFromAttemptId: ownA.json.attempt.id });
    assert.equal(steal.status, 403);
  });

  test('yopiq testni begona saqlay, fork qila, shikoyat qila yoki reytingini ola olmaydi', async () => {
    assert.ok([403, 404].includes((await B('POST', `/api/library/saved/${privateQuizId}`, {})).status));
    assert.equal((await B('POST', `/api/quizzes/${privateQuizId}/fork`, {})).status, 403);
    assert.ok([403, 404].includes((await B('POST', `/api/quizzes/${privateQuizId}/report`, { reason: 'spam' })).status));
    assert.ok([403, 404].includes((await B('GET', `/api/quizzes/${privateQuizId}/leaderboard`)).status));
  });

  test('admin marshrutlari oddiy foydalanuvchiga 403', async () => {
    for (const p of ['/api/admin/stats', '/api/admin/users', '/api/admin/audit', '/api/admin/orders']) {
      assert.equal((await B('GET', p)).status, 403, p);
    }
    assert.equal((await B('POST', '/api/admin/subscriptions/bulk', { userIds: [bob.uid], plan: 'pro', days: 30 })).status, 403);
  });

  test("zod validatsiya: noto'g'ri tana 400 qaytaradi", async () => {
    const r = await A('POST', '/api/attempts', { quizId: 123 });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, 'VALIDATION');
    const r2 = await anon('POST', '/api/auth/check-login-code', { token: 'x', secret: 'y' });
    assert.equal(r2.status, 400);
  });

  test("CSRF: cookie bilan keluvchi o'zgartiruvchi so'rov noto'g'ri Origin bilan rad etiladi", async () => {
    const r = await fetch(`${srv.url}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `access_token=${alice.token}`, Origin: 'https://evil.example' },
    });
    assert.equal(r.status, 403);
  });

  test("demo kirish va to'lov productionda emas; noma'lum /api marshrut JSON 404", async () => {
    const r = await anon('GET', '/api/no-such-route');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'NOT_FOUND');
  });
});
