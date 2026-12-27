/**
 * v6/F0 — rasm va formulali savollarning yo'li (saqlash, tekshirish sahifasi, bot) hamda mayda tuzatishlar:
 * AI kuni Toshkent vaqti bilan, muddatsiz promokod, yo'q odamni bloklash, "<1" foiz, AI tekshiruvi, www.
 */
import './helpers/private-db.ts';
import { after, afterEach, before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { buildDocx, p, pRuns, run } from './helpers/docx.ts';
import { adminLogin, api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';
import { createPromoCode, createQuiz, getDatabase, getQuiz, getReviewQuestions, initDatabase, upsertUser, validatePromoCode } from '../src/lib/db.ts';
import { consumeAiQuota, getDailyAiUsage, refundAiQuota } from '../src/lib/entitlements.ts';
import { PLAN_SEEDS, realFeatures } from '../src/lib/plan-defaults.ts';
import { createBot } from '../src/bot/index.ts';
import { quizScreen, readyScreen } from '../src/bot/cards.ts';
import { aiClient, onAiModelMissing, SUGGESTED_MODEL } from '../src/services/ai.service.ts';
import { QuizCreationService } from '../src/services/quiz-creation.service.ts';
import { env } from '../src/lib/env.ts';
import { extractTextByKind } from '../src/lib/file-extract.ts';
import { escapeHtml } from '../src/lib/security.ts';
import { ACCEPT_TEXT, mergeDraft, PDF_IMAGES_NOTE } from '../shared/draft.ts';
import { percentText, underOne } from '../shared/percent.ts';
import { checkAi } from '../scripts/check-ai.ts';

const realFetch = globalThis.fetch;
const PICTURE = '<w:r><w:drawing><wp:inline/></w:drawing></w:r>';
const MATRIX = '<m:oMath><m:m><m:mr><m:e><m:r><m:t>1</m:t></m:r></m:e></m:mr></m:m></m:oMath>';
const answers = (right: string) => p('A) bir') + p('B) ikki') + (right && p(`Javob: ${right}`));
/** 1: tayyor, 2: rasm (javobi B), 3: formula (javobi A), 4: javobi yo'q, 5: rasm (javobi A) */
const mixed = () => buildDocx([
  p('1. Oddiy savol?') + answers('A'),
  pRuns([run('2. Rasmda nima bor?'), PICTURE]) + answers('B'),
  pRuns([run('3. Determinant nechaga teng?'), MATRIX]) + answers('A'),
  p('4. Javobsiz savol?') + answers(''),
  pRuns([run('5. Qaysi shakl?'), PICTURE]) + answers('A'),
].join(''));
const NOTICE = "2 ta savolda rasm bor, ularni tekshiring. 1 ta savolda formula to'liq o'qilmadi, ularni tekshiring.";

/** Matnli PDF: `image` bo'lsa, sahifada bitta 1x1 rasm ham bor */
function pdf(lines: string[], image: boolean): Buffer {
  const text = lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join('\n');
  const content = `BT /F1 12 Tf 14 TL 40 780 Td\n${text}\nET${image ? '\nq 20 0 0 20 400 700 cm /Im1 Do Q' : ''}`;
  const objects = [
    '<</Type /Catalog /Pages 2 0 R>>',
    '<</Type /Pages /Kids [3 0 R] /Count 1>>',
    `<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources <</Font <</F1 4 0 R>>${image ? ' /XObject <</Im1 6 0 R>>' : ''}>>>>`,
    '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>',
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    ...(image ? ['<</Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1>>stream\nA\nendstream'] : []),
  ];
  let out = '%PDF-1.7\n';
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1} /Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
const PDF_LINES = ['1. Birinchi savol?', 'A) bir', 'B) ikki', 'Javob: A', '2. Ikkinchi savol?', 'A) bir', 'B) ikki', 'Javob: B'];

let seq = 0;
const newUser = () => { const id = String(960_000 + ++seq); upsertUser({ id, first_name: 'Aziza' } as any); return id; };
before(() => initDatabase());

describe('Rasm va formulali savol: fayldan testgacha', () => {
  test("javobi ma'lum bo'lsa saqlanadi, noaniq javob esa taxmin qilinmaydi; keshdan ham xuddi shu", async () => {
    const file = await mixed();
    const first = await QuizCreationService.draftFromFile(file, 'a.docx');
    const again = await QuizCreationService.draftFromFile(file, 'boshqa-nom.docx');
    for (const d of [first, again]) {
      assert.equal(d.questions.length, 1);
      assert.deepEqual(d.review.map((q) => [q.position, q.reviewReason, q.correctAnswer]), [[1, 'image', 1], [2, 'formula', 0], [3, 'none', -1], [4, 'image', 0]]);
      assert.equal(d.notice, NOTICE);
    }
  });

  test("belgisiz faylda qo'shimcha qator chiqmaydi", async () => {
    const d = await QuizCreationService.draftFromFile(await buildDocx(p('1. Savol?') + answers('A')), 'a.docx');
    assert.deepEqual([d.success, d.notice], [true, undefined]);
  });

  test("PDF: rasm bor sahifada umumiy ogohlantirish, rasmsizida yo'q", async () => {
    const withImage = await QuizCreationService.draftFromFile(pdf(PDF_LINES, true), 'a.pdf');
    assert.deepEqual([withImage.questions.length, withImage.review.length, withImage.notice], [2, 0, PDF_IMAGES_NOTE]);
    const plain = await QuizCreationService.draftFromFile(pdf(PDF_LINES, false), 'a.pdf');
    assert.deepEqual([plain.questions.length, plain.notice], [2, undefined]);
  });
});

describe("PDF o'quvchi", () => {
  test("C++ modul (canvas) yuklanmaydi: u yuklangan oqim to'xtatilsa, server yiqilishi mumkin", async () => {
    assert.match(await extractTextByKind(pdf(PDF_LINES, true), 'pdf'), /1\. Birinchi savol\?\s+A\) bir\s+B\) ikki/);
    const loaded = Object.keys(createRequire(import.meta.url).cache);
    assert.ok(loaded.some((f) => /pdf-parse/.test(f)));
    assert.deepEqual(loaded.filter((f) => f.endsWith('.node')), []);
  });
});

describe('Tekshirish sahifasi (HTTP)', () => {
  let server: TestServer;
  let token: string;
  let owner: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let quizId = '';
  let uploaded: any;
  const review = async () => (await owner('GET', `/api/quizzes/${quizId}/review`)).json;
  const remove = (questionId: string, removed: unknown, who = owner) => who('PATCH', `/api/quizzes/${quizId}/questions/${questionId}/removed`, { removed });

  before(async () => {
    server = await startTestServer();
    ({ token } = await demoLogin(server.url));
    owner = api(server.url, token);
    other = api(server.url, (await demoLogin(server.url)).token);
    const form = new FormData();
    form.append('file', new Blob([await mixed()]), 'aralash.docx');
    uploaded = await (await realFetch(`${server.url}/api/generate-quiz`, { method: 'POST', body: form, headers: { Authorization: `Bearer ${token}` } })).json();
    const saved = await owner('POST', '/api/quizzes', { title: 'Aralash', sourceType: 'hemis', questions: mergeDraft(uploaded.questions, uploaded.review), timeLimitMinutes: 0 });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    quizId = saved.json.quiz.id;
  });
  after(() => server?.stop());

  test("yuklash javobi: rasm va formula alohida qatorda, javobi noaniq savol alohida sanaladi", () => {
    assert.equal(uploaded.notice, NOTICE);
    assert.equal(uploaded.message, "1 ta savol o'qildi. 1 ta savolda javob aniqlanmadi.");
  });

  test("egasi qabul qiladi yoki olib tashlaydi; testga faqat qabul qilingani kiradi", async () => {
    let r = await review();
    assert.deepEqual([r.totalInFile, r.quiz.total_questions, r.questions.length, r.answered.length, r.removed.length], [5, 1, 4, 0, 0]);
    assert.deepEqual(r.questions.map((q: any) => [q.position, q.reviewReason, q.correctAnswer]), [[2, 'image', 1], [3, 'formula', 0], [4, 'none', undefined], [5, 'image', 0]]);
    const [image, formula, unclear, second] = r.questions;

    // "Rasmsiz ham tushunarli": fayldagi javob o'z holicha qabul qilinadi
    const accepted = await owner('PATCH', `/api/quizzes/${quizId}/questions/${image.id}/answer`, { correctAnswer: image.correctAnswer });
    assert.deepEqual([accepted.status, accepted.json.remaining, accepted.json.total_questions], [200, 3, 2]);

    // "Testdan olib tashlash" va qaytarish
    const removed = await remove(second.id, true);
    assert.deepEqual([removed.status, removed.json.remaining, removed.json.total_questions], [200, 2, 2]);
    r = await review();
    assert.deepEqual([r.totalInFile, r.questions.length, r.answered.length, r.removed.map((q: any) => q.id)], [5, 2, 1, [second.id]]);
    assert.equal((await remove(second.id, false)).json.remaining, 3);
    assert.equal((await remove(second.id, true)).json.remaining, 2);
    assert.equal((await remove(formula.id, true)).json.remaining, 1);

    // Olib tashlangan savol imtihonga tushmaydi
    const started = await owner('POST', '/api/attempts', { quizId, mode: 'exam', shuffle: false });
    assert.equal(started.status, 200, JSON.stringify(started.json));
    const shown = JSON.stringify(started.json);
    assert.ok(shown.includes('Oddiy savol?') && shown.includes('Rasmda nima bor?'));
    assert.ok(!shown.includes('Qaysi shakl?') && !shown.includes('Determinant') && !shown.includes('Javobsiz'));
    assert.ok(!shown.includes('correctAnswer'), "imtihon tugamaguncha to'g'ri javob chiqmaydi");

    // Yechilgan testdagi savol natijalarda turibdi: olib tashlanmaydi. Hali testga kirmagani esa olinadi
    const busy = await remove(image.id, true);
    assert.deepEqual([busy.status, busy.json.code], [409, 'IN_USE']);
    assert.equal(getQuiz(quizId)!.total_questions, 2);
    assert.equal((await remove(second.id, false)).status, 200);
    assert.equal((await remove(second.id, true)).status, 200);

    // Bu tugma faqat rasm va formula uchun: javobi noaniq savolda javob belgilanadi
    assert.equal((await remove(unclear.id, true)).status, 404);
  });

  test("begona yoki kirmagan odam o'zgartira olmaydi, noto'g'ri so'rov rad etiladi", async () => {
    const { questions, removed } = await review();
    const id = removed[0].id;
    for (const who of [other, api(server.url)]) assert.ok([401, 403, 404].includes((await remove(id, false, who)).status));
    assert.ok([403, 404].includes((await other('GET', `/api/quizzes/${quizId}/review`)).status));
    assert.equal((await remove('yoq', true)).status, 404);
    assert.equal((await remove(id, 'ha')).status, 400);
    assert.equal((await review()).removed.length, removed.length);
    // Boshqa testning savoli shu test manzili orqali o'zgarmaydi
    const mine = await other('POST', '/api/quizzes', { title: 'Begona', questions: [{ question: 'Savol?', options: ['a', 'b'], correctAnswer: 0 }] });
    assert.equal((await other('PATCH', `/api/quizzes/${mine.json.quiz.id}/questions/${questions[0].id}/removed`, { removed: true })).status, 404);
  });

  test("yo'q foydalanuvchini bloklash 404, borini bloklash va qaytarish ishlaydi", async () => {
    const admin = api(server.url, (await adminLogin(server.url)).token);
    const id = newUser();
    const audits = () => (getDatabase().prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action IN ('ban_user', 'unban_user')").get() as any).c;
    const before = audits();
    for (const action of ['ban', 'unban']) {
      const r = await admin('POST', `/api/admin/users/yoq-odam/${action}`, { reason: 'x' });
      assert.deepEqual([r.status, r.json.error], [404, 'Foydalanuvchi topilmadi.']);
    }
    assert.equal(audits(), before, "bo'lmagan ish jurnalga yozilmaydi");
    for (const action of ['ban', 'unban']) assert.equal((await admin('POST', `/api/admin/users/${id}/${action}`, { reason: 'x' })).json.success, true);
    assert.equal(audits(), before + 2);
  });

  test('muddatsiz promokod (0 kun) ishlatiladi, manfiy muddat rad etiladi', async () => {
    const admin = api(server.url, (await adminLogin(server.url)).token);
    const made = await admin('POST', '/api/admin/promo-codes', { code: 'MUDDATSIZ1', type: 'free_days', value: 3, planId: 'start', maxUses: 5, expiresDays: 0 });
    assert.deepEqual([made.status, made.json.promo.expires_at], [200, 0]);
    assert.equal((await other('POST', '/api/promos/redeem', { code: 'MUDDATSIZ1' })).status, 200);
    assert.equal((await admin('POST', '/api/admin/promo-codes', { code: 'MANFIY1', type: 'free_days', value: 3, planId: 'start', expiresDays: -1 })).status, 400);
    assert.ok(createPromoCode('ODDIYMUDDAT', 'percent', 10).expires_at > Date.now(), "muddat berilmasa avvalgidek 30 kun");
    createPromoCode('CHEGIRMA0', 'percent', 10, undefined, 5, 0);
    assert.equal(validatePromoCode('CHEGIRMA0', 'pro').valid, true);
  });

  test("300 tadan 1 tasi topilsa hisob 0, belgisi bor; hech narsa topilmasa belgisi yo'q", async () => {
    const uid = String(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).uid);
    const make = (id: string) => createQuiz(
      { id, slug: id, user_id: uid, title: id, source_type: 'manual', visibility: 'unlisted', is_public: 0, status: 'published', total_questions: 300, time_limit_minutes: 0 } as any,
      Array.from({ length: 300 }, (_, i) => ({ id: `${id}-${i}`, question: `Savol ${i}?`, options: ['a', 'b'], correctAnswer: 0 })),
    );
    const solve = async (id: string, right: number) => {
      make(id);
      const { json } = await owner('POST', '/api/attempts', { quizId: id, mode: 'exam', shuffle: false });
      const done = await owner('POST', `/api/attempts/${json.attempt.id}/finish`, { answersGiven: Array.from({ length: 300 }, (_, i) => (i < right ? 0 : 1)) });
      return done.json.attempt;
    };
    const one = await solve('m21-bitta', 1);
    const none = await solve('m21-nol', 0);
    assert.deepEqual([one.percentage, one.score, none.percentage, none.score], [0, 1, 0, 0]);
    const rows = (await owner('GET', '/api/me/dashboard')).json.quizzes;
    const row = (id: string) => rows.find((q: any) => q.id === id);
    assert.deepEqual([row('m21-bitta').percentage, row('m21-bitta').underOne], [0, true]);
    assert.deepEqual([row('m21-nol').percentage, 'underOne' in row('m21-nol')], [0, false]);
  });
});

describe('Botdagi matn', () => {
  const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: false };
  afterEach(() => { globalThis.fetch = realFetch; });

  async function send(buffer: Buffer, name: string) {
    const uid = Number(newUser());
    const texts: string[] = [];
    let id = 1;
    const bot = createBot({ token: '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef', appUrl: 'https://app.test', botInfo });
    bot.api.config.use(async (_prev, method, payload: any) => {
      if (payload?.text) texts.push(payload.text);
      if (method === 'getFile') return { ok: true, result: { file_id: 'f', file_path: `docs/${name}` } } as any;
      return { ok: true, result: { message_id: ++id, date: 0, chat: { id: uid, type: 'private' }, text: payload?.text } } as any;
    });
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url).includes('/file/bot')) return new Response(buffer);
      if (String(url).includes('api.telegram.org')) return new Response(JSON.stringify({ ok: true, result: { message_id: ++id } }));
      return realFetch(url, init);
    }) as any;
    await bot.handleUpdate({
      update_id: ++seq,
      message: { message_id: 1, date: 0, chat: { id: uid, type: 'private' }, from: { id: uid, is_bot: false, first_name: 'Aziza' }, document: { file_id: 'f', file_unique_id: 'u', file_name: name, file_size: buffer.length } },
    } as any);
    return texts.at(-1)!;
  }

  test('fayl yuborilganda har sabab bitta qatorda', async () => {
    const text = await send(await mixed(), 'aralash.docx');
    assert.match(text, /Test tayyor/);
    assert.match(text, /\n1 ta savolda to'g'ri javob belgilanmagan\. /);
    assert.match(text, /\n2 ta savolda rasm bor, ularni tekshiring\.\n1 ta savolda formula to'liq o'qilmadi, ularni tekshiring\./);
    assert.doesNotMatch(text, /4 ta savolda to'g'ri javob belgilanmagan/);
  });

  test("hamma savolida rasm bo'lsa, javob belgilanmagan deyilmaydi", async () => {
    const all = await buildDocx([1, 2].map((n) => pRuns([run(`${n}. Rasmda nima bor?`), PICTURE]) + answers('A')).join(''));
    const text = await send(all, 'rasmlar.docx');
    assert.match(text, /Savollarni tekshiring/);
    assert.match(text, /2 ta savolda rasm bor, ularni tekshiring\./);
    assert.doesNotMatch(text, /javob belgilanmagan/);
  });

  test('PDF rasmi haqida ogohlantirish', async () => {
    assert.ok((await send(pdf(PDF_LINES, true), 'a.pdf')).endsWith(escapeHtml(PDF_IMAGES_NOTE)));
    assert.ok(!(await send(pdf(PDF_LINES, false), 'b.pdf')).includes('rasm bor'));
  });

  test('begona odam test kartasida tekshirish qatorlarini ko\'rmaydi', () => {
    const uid = newUser();
    const quiz = createQuiz({ id: 'm21-karta', slug: 'm21-karta', user_id: uid, title: 'Karta', source_type: 'hemis', visibility: 'unlisted', is_public: 0, status: 'published', time_limit_minutes: 0 } as any, [
      { id: 'm21-karta-0', question: 'Tayyor?', options: ['a', 'b'], correctAnswer: 0 },
      { id: 'm21-karta-1', question: 'Rasm? [rasm]', options: ['a', 'b'], correctAnswer: 1, needsReview: true, reviewReason: 'image' },
    ] as any);
    const full = getQuiz(quiz.id)!;
    assert.match(quizScreen(full, { uid, appUrl: 'https://app.test' }).text, /1 ta savolda rasm bor/);
    assert.doesNotMatch(quizScreen(full, { uid: newUser(), appUrl: 'https://app.test' }).text, /rasm bor/);
    assert.match(readyScreen(full, { uid, appUrl: 'https://app.test' }).text, /1 ta savolda rasm bor/);
    assert.equal(getReviewQuestions(quiz.id)[0].correctAnswer, 1);
  });
});

describe('F0.5 mayda tuzatishlar', () => {
  test("AI kunlik limiti Toshkent yarim tunida yangilanadi", () => {
    const uid = newUser();
    try {
      mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-10T18:59:00Z') }); // Toshkentda 23:59
      const day = consumeAiQuota(uid, 1);
      assert.equal(day, '2027-01-10');
      assert.equal(consumeAiQuota(uid, 1), null);
      mock.timers.setTime(Date.parse('2027-01-10T19:01:00Z')); // Toshkentda 00:01, UTC bo'yicha hali o'sha kun
      assert.equal(getDailyAiUsage(uid), 0);
      assert.equal(consumeAiQuota(uid, 1), '2027-01-11');
      mock.timers.setTime(Date.parse('2027-01-11T01:00:00Z')); // UTC kuni almashdi, Toshkentda hali o'sha kun
      assert.equal(getDailyAiUsage(uid), 1);
      refundAiQuota(uid, '2027-01-11');
      assert.equal(getDailyAiUsage(uid), 0);
    } finally {
      mock.timers.reset();
    }
  });

  test("foiz: 0 ga yaxlitlangan natija <1, qolgani o'zgarmaydi", () => {
    assert.deepEqual([percentText(0, 1), percentText(0, 0), percentText(1, 3), percentText(100, 5)], ['<1', '0', '1', '100']);
    assert.deepEqual([underOne(0, 1), underOne(0, 0), underOne(1, 1), underOne(null, 0)], [{ underOne: true }, {}, {}, {}]);
  });

  test("tarif matnida bajarilmaydigan va'da yo'q, bazada qolgani ham ko'rsatilmaydi", () => {
    for (const plan of PLAN_SEEDS) assert.doesNotMatch(plan.features.join('\n'), /ustuvor|tezlig/i, plan.id);
    assert.deepEqual(realFeatures('["Pro ning barcha imkoniyatlari","Ustuvor server tezligi"]'), ['Pro ning barcha imkoniyatlari']);
    assert.deepEqual(realFeatures(null), []);
    assert.match(fs.readFileSync('src/components/admin/PlansPanel.tsx', 'utf8'), /Ustuvor tezlik: ishlatilmaydi/);
    assert.match(fs.readFileSync('src/components/admin/PromosPanel.tsx', 'utf8'), /0: muddatsiz/);
  });

  test("tekshirish tugmalari yozuvi TZ'dagidek", () => {
    assert.equal(ACCEPT_TEXT.image, 'Rasmsiz ham tushunarli');
    assert.match(fs.readFileSync('src/pages/Review.tsx', 'utf8'), /Testdan olib tashlash/);
  });
});

describe('F0.6 AI tekshiruvi', () => {
  const KEY = 'soxta-kalit-0123456789';
  const BOT = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
  let gemini: () => [number, unknown];
  let asked: string[] = [];
  let told: any[] = [];
  const fail = (status: number, message: string) => (): [number, unknown] => [status, { error: { code: status, message, status: 'X' } }];
  before(() => {
    globalThis.fetch = (async (url: any, init: any) => {
      const u = String(url);
      if (u.includes('api.telegram.org')) { told.push(JSON.parse(init.body)); return new Response('{"ok":true}'); }
      if (!u.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      asked.push(u);
      const [status, json] = gemini();
      return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
    }) as any;
  });
  after(() => { globalThis.fetch = realFetch; });
  const check = (o: object = {}) => { asked = []; told = []; return checkAi({ apiKey: KEY, model: 'gemini-2.5-flash-lite', botToken: BOT, adminIds: ['1', '2'], ...o }); };

  test("kalit to'g'ri: bitta so'rov, javob va narx ko'rsatiladi", async () => {
    gemini = () => [200, { candidates: [{ content: { parts: [{ text: 'ishlayapti' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 }, modelVersion: 'gemini-2.5-flash-lite' }];
    const r = await check();
    assert.equal(r.ok, true);
    assert.match(r.message, /AI ishlayapti\. Model: gemini-2\.5-flash-lite\.\nJavob: "ishlayapti"\. Bu so'rov narxi: \$0\.0000\d\d\./);
    assert.deepEqual([asked.length, told.length], [1, 0]);
  });

  test('404: adminlarga qaysi sozlamani o\'zgartirish yoziladi', async () => {
    gemini = fail(404, 'models/x is not found');
    const r = await check();
    assert.equal(r.ok, false);
    assert.deepEqual(told.map((t) => t.chat_id), ['1', '2']);
    for (const text of [r.message, told[0].text]) {
      assert.ok(text.includes(`GEMINI_MODEL=${SUGGESTED_MODEL}`) && text.includes('/etc/quizgen/.env') && text.includes('systemctl restart quizgen'), text);
    }
    assert.doesNotMatch(r.message, /<[a-z]/);
  });

  test("kalit hech qachon chiqarilmaydi; kalitsiz so'rov yuborilmaydi", async () => {
    for (const status of [400, 403, 429, 500]) {
      gemini = fail(status, `API key ${KEY} not valid`);
      const r = await check();
      assert.equal(r.ok, false);
      assert.ok(!r.message.includes(KEY) && r.message.includes(String(status)), r.message);
      assert.equal(told.length, 0);
    }
    const none = await check({ apiKey: undefined });
    assert.deepEqual([none.ok, asked.length], [false, 0]);
    assert.match(none.message, /GEMINI_API_KEY bo'sh/);
  });

  test('ishlayotgan serverda 404: adminga kuniga bitta xabar', async () => {
    const E = env as any;
    const old = { key: E.GEMINI_API_KEY, model: E.GEMINI_MODEL };
    const alerts: string[] = [];
    getDatabase().exec("DELETE FROM app_settings WHERE key = 'ai_model_alert_day'");
    onAiModelMissing((t) => alerts.push(t));
    Object.assign(E, { GEMINI_API_KEY: KEY, GEMINI_MODEL: 'gemini-2.5-flash-lite' });
    try {
      gemini = fail(404, 'not found');
      for (let i = 0; i < 3; i++) await assert.rejects(aiClient.generate('Matn', 5, 'easy'));
      assert.equal(alerts.length, 1);
      assert.match(alerts[0], /gemini-2\.5-flash-lite modelini topmadi/);
      getDatabase().exec("UPDATE app_settings SET value = '2020-01-01' WHERE key = 'ai_model_alert_day'");
      await assert.rejects(aiClient.generate('Matn', 5, 'easy'));
      assert.equal(alerts.length, 2);
      gemini = fail(400, 'bad');
      getDatabase().exec("DELETE FROM app_settings WHERE key = 'ai_model_alert_day'");
      await assert.rejects(aiClient.generate('Matn', 5, 'easy'));
      assert.equal(alerts.length, 2);
    } finally {
      Object.assign(E, { GEMINI_API_KEY: old.key, GEMINI_MODEL: old.model });
      onAiModelMissing(() => {});
    }
  });
});

describe('F0.4 www', () => {
  const read = (f: string) => fs.readFileSync(f, 'utf8');
  test("www asosiy manzilga 301 bilan o'tadi, HTTP qismi ikkalasini ham oladi", () => {
    const s = read('deploy/nginx.conf');
    assert.match(s, /listen 443 ssl http2;[^}]*server_name www\.__DOMAIN__;[^}]*return 301 https:\/\/__DOMAIN__\$request_uri;/);
    for (const f of ['deploy/nginx.conf', 'deploy/nginx-http.conf']) assert.match(read(f), /listen 80;[^}]*server_name __DOMAIN__ www\.__DOMAIN__;/, f);
  });

  test("sertifikat avval asosiy nomga olinadi, www keyin va xatosi skriptni to'xtatmaydi", () => {
    const s = read('deploy/setup.sh');
    const order = ['get_cert -d "$DOMAIN" ||', 'nginx_apply nginx.conf', 'reaches_here "$WWW"', '--cert-name "$DOMAIN" --expand -d "$DOMAIN" -d "$WWW"'].map((x) => s.indexOf(x));
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), String(order));
    assert.match(read('docs/RUNBOOK.md'), /www/);
  });
});
