/**
 * M6 — Kutubxona (mening/saqlangan/ommaviy: qidiruv, kategoriya, saralash), papkalar, fork, shikoyat, ulashish (slug),
 * yechish serverda (rejimlar, aralashtirish, taymer), tarif limitlari.
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, demoLogin, adminLogin, api, type TestServer } from './helpers/server.ts';
import { initDatabase, getDatabase } from '../src/lib/db.ts';

let srv: TestServer;
let A: ReturnType<typeof api>, B: ReturnType<typeof api>, anon: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>;
let aU: { uid: string; token: string }, bU: { uid: string; token: string };

const qs = (n: number) => Array.from({ length: n }, (_, i) => ({
  question: `Savol ${i + 1}?`, options: ['bir', 'ikki', 'uch', "to'rt"], correctAnswer: i % 4, explanation: `Izoh ${i + 1}`,
}));

async function mk(client: ReturnType<typeof api>, title: string, o: Record<string, any> = {}) {
  const r = await client('POST', '/api/quizzes', { title, questions: qs(o.n ?? 4), ...o });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.quiz;
}

describe('M6 — Kutubxona va yechish (HTTP)', () => {
  before(async () => {
    srv = await startTestServer();
    aU = await demoLogin(srv.url);
    bU = await demoLogin(srv.url);
    A = api(srv.url, aU.token);
    B = api(srv.url, bU.token);
    anon = api(srv.url);
    ADMIN = api(srv.url, (await adminLogin(srv.url)).token);
    initDatabase();
    // A ko'p test yaratadi — bepul limit (20) ga urilmasligi uchun Pro
    await ADMIN('POST', `/api/admin/users/${aU.uid}/subscription`, { plan: 'pro', durationDays: 30, reason: 'test', notifyUser: false });
  });
  after(async () => {
    await srv?.stop();
  });

  test("web yaratish: standart HAVOLA ORQALI (DEC-021, E1); visibility/kategoriya/vaqt saqlanadi; yaroqsiz savol 400; /settings faqat egasi, bepul", async () => {
    const def = await mk(A, 'Standart');
    assert.equal(def.visibility, 'unlisted');
    assert.equal(def.is_public, 0);
    const pub = await mk(A, 'Ochiq fizika', { visibility: 'public', category: 'Aniq fanlar', timeLimitMinutes: 15 });
    assert.equal(pub.visibility, 'public');
    assert.equal(pub.category, 'Aniq fanlar');
    assert.equal(pub.time_limit_minutes, 15);
    assert.equal((await A('POST', '/api/quizzes', { title: 'x', questions: [{ question: 'a', options: ['1'], correctAnswer: 0 }] })).status, 400);
    assert.equal((await A('POST', '/api/quizzes', { title: 'x', questions: [{ question: 'a', options: ['1', '2'], correctAnswer: 5 }] })).status, 400);

    assert.equal((await B('PATCH', `/api/quizzes/${def.id}/settings`, { visibility: 'public' })).status, 403);
    const up = await A('PATCH', `/api/quizzes/${def.id}/settings`, { visibility: 'unlisted', title: 'Yangi nom' });
    assert.equal(up.status, 200);
    assert.equal(up.json.quiz.visibility, 'unlisted');
    assert.equal(up.json.quiz.is_public, 0);
  });

  test("ommaviy qidiruv: faqat PUBLIC (yopiq va havola testlari ko'rinmaydi); kategoriya, qidiruv, saralash; LIKE belgilari xavfsiz", async () => {
    await mk(A, 'Matematika algebra', { visibility: 'public', category: 'Aniq fanlar', n: 8 });
    await mk(A, 'Tibbiyot anatomiya', { visibility: 'public', category: 'Tibbiyot', n: 12 });
    await mk(A, 'Maxfiy test', { visibility: 'private' });
    await mk(A, 'Havola testi', { visibility: 'unlisted' });
    const all = await anon('GET', '/api/library/public');
    const titles = all.json.quizzes.map((q: any) => q.title);
    assert.ok(titles.includes('Matematika algebra') && titles.includes('Tibbiyot anatomiya'));
    assert.ok(!titles.includes('Maxfiy test') && !titles.includes('Havola testi'));

    const cat = await anon('GET', '/api/library/public?category=' + encodeURIComponent('Tibbiyot'));
    assert.ok(cat.json.quizzes.every((q: any) => q.category === 'Tibbiyot'));
    const search = await anon('GET', '/api/library/public?q=algebra');
    assert.deepEqual(search.json.quizzes.map((q: any) => q.title), ['Matematika algebra']);
    const sorted = await anon('GET', '/api/library/public?sort=questions');
    const counts = sorted.json.quizzes.map((q: any) => q.total_questions);
    assert.deepEqual(counts, [...counts].sort((a: number, b: number) => b - a));
    const wild = await anon('GET', '/api/library/public?q=' + encodeURIComponent('%'));
    assert.equal(wild.json.quizzes.length, 0, "'%' hamma narsaga mos kelmasligi kerak");
  });

  test("yopiq test: faqat egasi (slug orqali ham); havola testi — slug bilan ochiladi; ulashish havolasi javoblarsiz", async () => {
    const priv = await mk(A, 'Faqat menga', { visibility: 'private' });
    const link = await mk(A, 'Havola bilan', { visibility: 'unlisted' });
    assert.equal((await B('GET', `/api/quizzes/slug/${priv.slug}`)).status, 403);
    assert.equal((await anon('GET', `/api/quizzes/slug/${priv.slug}`)).status, 403);
    assert.equal((await A('GET', `/api/quizzes/slug/${priv.slug}`)).status, 200);
    const viaSlug = await B('GET', `/api/quizzes/slug/${link.slug}`);
    assert.equal(viaSlug.status, 200);
    assert.equal('correctAnswer' in viaSlug.json.quiz.questions[0], false);
    assert.equal((await B('POST', `/api/library/saved/${priv.id}`, {})).status, 404);
    assert.equal((await B('POST', `/api/library/saved/${link.id}`, {})).status, 200);
  });

  test("saqlangan testlar + papkalar: begona papkaga saqlab bo'lmaydi, begona papkani o'chirib bo'lmaydi va ichidagilar ko'chmaydi", async () => {
    const q = await mk(A, 'Saqlash uchun', { visibility: 'public' });
    const folder = await B('POST', '/api/library/folders', { name: 'Mening papkam' });
    assert.equal(folder.status, 200);
    const fid = folder.json.folder.id;
    // A begona (B) papkaga saqlamoqchi
    assert.equal((await A('POST', `/api/library/saved/${q.id}`, { folderId: fid })).status, 404);
    // B o'z papkasiga saqlaydi
    assert.equal((await B('POST', `/api/library/saved/${q.id}`, { folderId: fid })).status, 200);
    const saved = await B('GET', '/api/library/saved');
    assert.equal(saved.json.saved.find((x: any) => x.id === q.id).folder_name, 'Mening papkam');
    assert.equal((await B('GET', `/api/library/saved/${q.id}/status`)).json.isSaved, true);

    // A, B ning papkasini o'chirishga urinadi → 404 va B ning elementi papkada qoladi
    assert.equal((await A('DELETE', `/api/library/folders/${fid}`)).status, 404);
    const still = await B('GET', '/api/library/saved');
    assert.equal(still.json.saved.find((x: any) => x.id === q.id).folder_id, fid);
    // B o'zi o'chiradi
    assert.equal((await B('DELETE', `/api/library/folders/${fid}`)).status, 200);
    assert.equal((await B('GET', '/api/library/saved')).json.saved.find((x: any) => x.id === q.id).folder_id, null);
    assert.equal((await B('DELETE', `/api/library/saved/${q.id}`)).status, 200);
    assert.equal((await B('GET', `/api/library/saved/${q.id}/status`)).json.isSaved, false);
  });

  test("fork: ko'rish huquqi bor testdan shaxsiy yopiq nusxa; yopiq testdan taqiqlangan; forked_from yoziladi", async () => {
    const orig = await mk(A, 'Asl test', { visibility: 'public', n: 5 });
    const priv = await mk(A, 'Yopiq asl', { visibility: 'private' });
    assert.equal((await B('POST', `/api/quizzes/${priv.id}/fork`, {})).status, 403);
    const f = await B('POST', `/api/quizzes/${orig.id}/fork`, {});
    assert.equal(f.status, 200);
    assert.equal(f.json.quiz.user_id, bU.uid);
    assert.equal(f.json.quiz.visibility, 'private');
    assert.equal(f.json.quiz.forked_from, orig.id);
    assert.equal(f.json.quiz.total_questions, 5);
    assert.equal((await B('GET', '/api/library/mine')).json.quizzes.some((x: any) => x.id === f.json.quiz.id), true);
  });

  test("shikoyat: kirish shart; bitta foydalanuvchi bir marta; egasi o'ziga qila olmaydi; 3 ta TURLI foydalanuvchi → kutubxonadan chiqadi", async () => {
    const q = await mk(A, 'Shikoyatli', { visibility: 'public' });
    assert.equal((await anon('POST', `/api/quizzes/${q.id}/report`, { reason: 'spam' })).status, 401);
    assert.equal((await A('POST', `/api/quizzes/${q.id}/report`, { reason: "o'zimga" })).status, 400);
    for (let i = 0; i < 6; i++) {
      const r = await B('POST', `/api/quizzes/${q.id}/report`, { reason: 'xato javoblar' });
      assert.equal(r.status, 200);
      if (i > 0) assert.equal(r.json.duplicate, true);
    }
    const still = await anon('GET', '/api/library/public?q=Shikoyatli');
    assert.equal(still.json.quizzes.length, 1, 'bitta foydalanuvchi 6 marta shikoyat qilib testni yashira olmaydi');

    for (let i = 0; i < 2; i++) {
      const u = await demoLogin(srv.url);
      await api(srv.url, u.token)('POST', `/api/quizzes/${q.id}/report`, { reason: 'haqorat' });
    }
    const hidden = await anon('GET', '/api/library/public?q=Shikoyatli');
    assert.equal(hidden.json.quizzes.length, 0, "3 turli foydalanuvchidan keyin kutubxonadan yo'qoladi");
    assert.equal((await B('GET', `/api/quizzes/${q.id}`)).status, 200, "admin ko'rguncha havola ishlaydi (DEC-028)");
    const reports = await ADMIN('GET', '/api/admin/reports');
    assert.equal(reports.status, 200);
    const report = reports.json.reports.find((r: any) => r.quiz_id === q.id);
    assert.equal((await ADMIN('POST', `/api/admin/reports/${report.report_id}/resolve`, { action: 'hide' })).status, 200);
    assert.equal((await B('GET', `/api/quizzes/${q.id}`)).status, 403, "admin yashirgan test begonaga ochiq emas");
    assert.equal((await A('GET', `/api/quizzes/${q.id}`)).status, 200, 'egasi ko\'ra oladi');
  });

  test("tarif limitlari: bepul tarifda test soni (max_quizzes) va kutubxona (library_saves) chegarasi 402", async () => {
    const u = await demoLogin(srv.url);
    const U = api(srv.url, u.token);
    const db = getDatabase();
    // 20 ta (bepul limit) testni to'g'ridan-to'g'ri bazaga qo'shamiz
    const ins = db.prepare("INSERT INTO quizzes (id, user_id, title, source_type, total_questions, visibility, status, is_public) VALUES (?, ?, 'x', 'manual', 1, 'private', 'published', 0)");
    for (let i = 0; i < 20; i++) ins.run(`lim_${u.uid}_${i}`, u.uid);
    const r = await U('POST', '/api/quizzes', { title: 'Yigirma birinchi', questions: qs(1) });
    assert.equal(r.status, 402);
    assert.equal(r.json.code, 'QUIZ_LIMIT_EXCEEDED');
    assert.equal((await U('POST', '/api/quizzes/from-text', { text: '1. Q?\nA) a\nB) b\nJavob: A' })).status, 402);

    const pubQuiz = await mk(A, 'Limit uchun', { visibility: 'public' });
    const insLib = db.prepare("INSERT INTO library (id, user_id, quiz_id) VALUES (?, ?, ?)");
    const dummy = db.prepare("INSERT INTO quizzes (id, user_id, title, source_type, total_questions, visibility, status, is_public) VALUES (?, '" + aU.uid + "', 'd', 'manual', 1, 'public', 'published', 1)");
    for (let i = 0; i < 20; i++) { dummy.run(`dq_${u.uid}_${i}`); insLib.run(`lib_${u.uid}_${i}`, u.uid, `dq_${u.uid}_${i}`); }
    const s = await U('POST', `/api/library/saved/${pubQuiz.id}`, {});
    assert.equal(s.status, 402);
    assert.equal(s.json.code, 'LIBRARY_LIMIT_EXCEEDED');
  });

  test("YECHISH SERVERDA: javoblar klientga yuborilmaydi; aralashtirish serverda va ball to'g'ri; eski urinish o'chadi", async () => {
    const quiz = await mk(A, 'Aralashtirish', { visibility: 'public', n: 12 });
    const first = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
    assert.equal(first.status, 200);
    assert.ok(first.json.questions.every((q: any) => !('correctAnswer' in q) && !('explanation' in q)));
    const sh = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam', shuffle: true });
    assert.equal(sh.status, 200);
    assert.equal((await B('GET', `/api/attempts/${first.json.attempt.id}`)).status, 404, 'eski tugallanmagan urinish bekor qilindi');
    const order = sh.json.questions.map((q: any) => q.question);
    assert.equal(new Set(order).size, 12);
    assert.notDeepEqual(order, qs(12).map((q) => q.question), 'tartib aralashgan bo\'lishi kerak (12! dan 1 ehtimol)');

    // To'g'ri javoblarni savol matniga qarab beramiz → 100%
    // (variantlar ham aralashadi — DEC-020 — shuning uchun javob o'rni variant matni bo'yicha topiladi)
    const truth = new Map(qs(12).map((q) => [q.question, q.options[q.correctAnswer]]));
    const answers = sh.json.questions.map((q: any) => q.options.indexOf(truth.get(q.question)));
    const fin = await B('POST', `/api/attempts/${sh.json.attempt.id}/finish`, { answersGiven: answers, timeSpentSeconds: 30 });
    assert.equal(fin.status, 200);
    assert.equal(fin.json.attempt.score, 12);
    assert.equal(fin.json.attempt.percentage, 100);
    // natija sahifasi savollarni urinish tartibida qaytaradi
    const res = await B('GET', `/api/attempts/${sh.json.attempt.id}`);
    assert.deepEqual(res.json.quiz.questions.map((q: any) => q.question), order);
  });

  test("REJIMLAR: o'rganish (darhol javob), imtihon (taqiq), xatolar ustida ishlash (faqat xato savollar)", async () => {
    const quiz = await mk(A, 'Rejimlar', { visibility: 'public', n: 6 });
    const study = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'study' });
    const fb = await B('POST', `/api/attempts/${study.json.attempt.id}/answer`, { questionIndex: 1, chosenOption: 3 });
    assert.equal(fb.json.isCorrect, false);
    assert.equal(fb.json.correctAnswer, 1);
    assert.ok(fb.json.explanation);

    const exam = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
    assert.equal((await B('POST', `/api/attempts/${exam.json.attempt.id}/answer`, { questionIndex: 0, chosenOption: 0 })).status, 403);
    // 0,1,2-savolga to'g'ri, qolgan 3 tasiga xato javob
    const correct = qs(6).map((q) => q.correctAnswer);
    const given = correct.map((c, i) => (i < 3 ? c : (c + 1) % 4));
    const done = await B('POST', `/api/attempts/${exam.json.attempt.id}/finish`, { answersGiven: given });
    assert.equal(done.json.attempt.score, 3);

    // "Xatolarim" pullik (wrong_only — DEC-020): bepul tarifda 402, Pro'da ochiq
    const free = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'retry_wrong', retryWrongFromAttemptId: exam.json.attempt.id });
    assert.equal(free.status, 402);
    await ADMIN('POST', `/api/admin/users/${bU.uid}/subscription`, { plan: 'pro', durationDays: 30, reason: 'test', notifyUser: false });
    const retry = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'retry_wrong', retryWrongFromAttemptId: exam.json.attempt.id });
    assert.equal(retry.json.questions.length, 3);
    assert.deepEqual(retry.json.questions.map((q: any) => q.question), ['Savol 4?', 'Savol 5?', 'Savol 6?']);
    const rfin = await B('POST', `/api/attempts/${retry.json.attempt.id}/finish`, { answersGiven: [3 % 4, 4 % 4, 5 % 4].map((_, i) => correct[i + 3]) });
    assert.equal(rfin.json.attempt.score, 3, 'xatolar rejimida ball asl savollarga nisbatan hisoblanadi');
    assert.equal(rfin.json.attempt.total, 3);
  });

  test("TAYMER: vaqt tugab, grace o'tgach ham serverda saqlangan javoblar YO'QOLMAYDI (expired + ball); resume javoblarni qaytaradi", async () => {
    const quiz = await mk(A, 'Taymerli', { visibility: 'public', n: 4, timeLimitMinutes: 5 });
    const at = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
    assert.ok(at.json.attempt.deadline_at);
    const id = at.json.attempt.id;
    const correct = qs(4).map((q) => q.correctAnswer);
    assert.equal((await B('PUT', `/api/attempts/${id}/answers`, { answersGiven: [correct[0], correct[1], -1, -1], timeSpentSeconds: 40 })).status, 200);

    // Boshqa qurilmadan davom ettirish
    const active = await B('GET', `/api/attempts/active/${quiz.id}`);
    assert.equal(active.json.hasActive, true);
    assert.deepEqual(active.json.attempt.answers_given.slice(0, 2), [correct[0], correct[1]]);
    assert.ok(active.json.questions.every((q: any) => !('correctAnswer' in q)));

    // Muddat + grace o'tdi (soatni bazada surib qo'yamiz)
    getDatabase().prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(new Date(Date.now() - 120_000).toISOString(), id);
    assert.equal((await B('PUT', `/api/attempts/${id}/answers`, { answersGiven: [0, 0, 0, 0] })).status, 409);
    const fin = await B('POST', `/api/attempts/${id}/finish`, { answersGiven: correct }); // kech yuborilgan javoblar qabul qilinmaydi
    assert.equal(fin.status, 200);
    assert.equal(fin.json.attempt.status, 'expired');
    assert.equal(fin.json.attempt.score, 2, 'oldin saqlangan 2 ta to\'g\'ri javob hisobga olinadi, kech yuborilganlar emas');
  });

  test("grace davrida (muddat tugagan, <30s) oxirgi javoblar qabul qilinadi — taymer tugaganda yo'qolmaydi", async () => {
    const quiz = await mk(A, 'Grace', { visibility: 'public', n: 3, timeLimitMinutes: 5 });
    const at = await B('POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
    const id = at.json.attempt.id;
    getDatabase().prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(new Date(Date.now() - 5_000).toISOString(), id);
    const correct = qs(3).map((q) => q.correctAnswer);
    const fin = await B('POST', `/api/attempts/${id}/finish`, { answersGiven: correct });
    assert.equal(fin.json.attempt.status, 'completed');
    assert.equal(fin.json.attempt.score, 3);
  });

  test("kategoriyalar ro'yxati ochiq", async () => {
    const r = await anon('GET', '/api/categories');
    assert.ok(r.json.categories.includes('Tibbiyot') && r.json.categories.length >= 8);
  });
});
