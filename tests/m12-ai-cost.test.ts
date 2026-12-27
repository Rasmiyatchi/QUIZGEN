/**
 * M12 — v5 F2: AI xarajati. Raqamlar TZ_V5 F2 bandlariga mos.
 * Gemini tarmog'iga chiqilmaydi: modul testlarida `fetch` almashtiriladi, HTTP testlarida server soxta Gemini'ga ulanadi.
 */
import './helpers/private-db.ts'; // birinchi: bu testlar jadval tozalaydi, ./data ga tegmasin
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { tashkentDay } from '../shared/tashkent.ts';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startTestServer, demoLogin, adminLogin, api, type TestServer } from './helpers/server.ts';
import { initDatabase, getDatabase, upsertUser } from '../src/lib/db.ts';
import { env, parseEnv } from '../src/lib/env.ts';
import { activateSubscription, consumeAiQuota, getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import {
  aiClient, aiUsageSummary, AiBudgetError, AI_BUDGET_MESSAGE, costMicro, isAiBudgetExhausted, modelInfo, onAiBudgetExhausted, outputLimit, parseItems,
} from '../src/services/ai.service.ts';
import { generateQuestions, limitInput, questionCountFor, truncatedMessage } from '../src/services/ai-generator.ts';
import { enqueueAiJob, getAiJob, publicJobError } from '../src/services/ai-jobs.ts';
import { QuizCreationService } from '../src/services/quiz-creation.service.ts';
import { CACHE_LIMITS, cacheStats, fileHash, getCachedDraft, saveCachedAi } from '../src/lib/file-cache.ts';

const E = env as any;
const DAY = 86_400_000;
const realFetch = globalThis.fetch;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 4000) => { for (const t = Date.now(); !ok() && Date.now() - t < ms; ) await sleep(10); return ok(); };
/** Shu vaqtdagi Toshkent kunining boshi */
const today = () => Math.floor((Date.now() + 5 * 3_600_000) / DAY) * DAY - 5 * 3_600_000;

const question = (n: number) => ({ question: `Soxta savol raqami ${n}?`, options: [`to'g'ri ${n}`, `b ${n}`, `c ${n}`, `d ${n}`], correctAnswer: 0, explanation: 'izoh' });
const questions = (from: number, count: number) => Array.from({ length: count }, (_, i) => question(from + i));
const USAGE = { promptTokenCount: 1000, candidatesTokenCount: 500, totalTokenCount: 1500 };
const answer = (items: unknown, usage: object | null = USAGE, extra: object = {}) => ({
  candidates: [{ content: { role: 'model', parts: [{ text: typeof items === 'string' ? items : JSON.stringify(items) }] }, finishReason: 'STOP' }],
  ...(usage && { usageMetadata: usage }), modelVersion: 'gemini-2.5-flash-lite', ...extra,
});

type Call = { url: string; body: any };
let calls: Call[] = [];
/** Soxta Gemini javobi: [status, body] */
let gemini: (n: number, body: any) => [number, unknown] | Promise<[number, unknown]> = () => [200, answer(questions(1, 5))];

const rows = () => getDatabase().prepare('SELECT * FROM ai_usage ORDER BY rowid').all() as any[];
const spend = (usd: number, at = Date.now(), user: string | null = null) =>
  getDatabase().prepare("INSERT INTO ai_usage (id, user_id, model, input_tokens, output_tokens, cost_usd_micro, file_hash, created_at) VALUES (?, ?, 'gemini-2.5-flash-lite', 10, 20, ?, NULL, ?)")
    .run(`t${Math.random()}`, user, Math.round(usd * 1e6), at);
const longText = (chars: number, word = 'elektr') => { let s = ''; for (let i = 1; s.length < chars; i++) s += `${word} toki haqida ${i}-gap. `; return s; };
const HEMIS = '1. Birinchi savol?\nA) bir\nB) ikki\nJavob: A\n\n2. Ikkinchi savol?\nA) bir\nB) ikki\nJavob: B\n';
const buf = (s: string) => Buffer.from(s, 'utf8');

let user = 0;
let alerts: { spentUsd: number; budgetUsd: number }[] = [];

before(() => {
  initDatabase();
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).includes('generativelanguage.googleapis.com')) return realFetch(url, init);
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    const [status, json] = await gemini(calls.length, body);
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  }) as any;
  onAiBudgetExhausted((i) => alerts.push(i));
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => {
  calls = []; alerts = [];
  gemini = () => [200, answer(questions(1, 5))];
  E.GEMINI_API_KEY = 'soxta-kalit'; E.GEMINI_MODEL = 'gemini-2.5-flash-lite'; E.AI_MAX_INPUT_CHARS = 40_000; E.AI_DAILY_BUDGET_USD = 3;
  getDatabase().exec("DELETE FROM ai_usage; DELETE FROM file_cache; DELETE FROM app_settings WHERE key = 'ai_budget_alert_day';");
  upsertUser({ id: String(830000 + ++user), first_name: 'Talaba' } as any);
});
const uid = () => String(830000 + user);
const aiToday = (id = uid()) => getEffectiveEntitlements(id).ai_today;

describe('F2.1, F2.2 — bitta modul, model va chiqish chegarasi', () => {
  test('Gemini kutubxonasi faqat ai.service.ts da ulanadi', () => {
    const found: string[] = [];
    const walk = (p: string) => {
      if (fs.statSync(p).isDirectory()) return fs.readdirSync(p).forEach((f) => walk(path.join(p, f)));
      if (/\.(ts|tsx)$/.test(p) && /@google\/genai|generativelanguage/.test(fs.readFileSync(p, 'utf8'))) found.push(p.replace(/\\/g, '/'));
    };
    ['src', 'shared', 'scripts', 'server.ts'].forEach(walk);
    assert.deepEqual(found, ['src/services/ai.service.ts']);
  });

  test("so'rov: model, o'chirilgan fikrlash, cheklangan chiqish, manba ko'rsatmadan alohida", async () => {
    await aiClient.generate('Manba matni', 5, 'hard', { inUzbek: true });
    const { url, body } = calls[0];
    assert.match(url, /models\/gemini-2\.5-flash-lite:generateContent/);
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
    assert.equal(body.generationConfig.maxOutputTokens, outputLimit(5));
    assert.equal(body.contents[0].parts[0].text, 'Manba:\nManba matni');
    const rule = JSON.stringify(body.systemInstruction);
    assert.match(rule, /aynan 5 ta/);
    assert.match(rule, /murakkab/);
    assert.match(rule, /lotin yozuvida/);
  });

  test("3.x modelga thinkingBudget emas, thinkingLevel yuboriladi (aks holda Gemini xato qaytaradi)", async () => {
    E.GEMINI_MODEL = 'gemini-3.5-flash-lite';
    await aiClient.generate('Matn', 5, 'easy');
    assert.match(calls[0].url, /models\/gemini-3\.5-flash-lite:/);
    assert.deepEqual(calls[0].body.generationConfig.thinkingConfig, { thinkingLevel: 'MINIMAL' });
  });

  test("sozlamalar: standart qiymatlar, bo'sh qator ham standart, noto'g'risi rad etiladi", () => {
    const base = { NODE_ENV: 'test' };
    for (const e of [parseEnv(base), parseEnv({ ...base, GEMINI_MODEL: '', AI_MAX_INPUT_CHARS: ' ', AI_DAILY_BUDGET_USD: '' })]) {
      assert.equal(e.GEMINI_MODEL, 'gemini-2.5-flash-lite');
      assert.equal(e.AI_MAX_INPUT_CHARS, 40_000);
      assert.equal(e.AI_DAILY_BUDGET_USD, 3);
    }
    assert.equal(parseEnv({ ...base, AI_DAILY_BUDGET_USD: '0' }).AI_DAILY_BUDGET_USD, 0);
    assert.throws(() => parseEnv({ ...base, AI_DAILY_BUDGET_USD: '-1' }));
    assert.throws(() => parseEnv({ ...base, GEMINI_MODEL: 'a/b?c' }));
  });
});

describe("F2.3 — matn chegarasi", () => {
  test("uzun matn kesiladi, Gemini'ga ortig'i ketmaydi, talabaga aytiladi", async () => {
    E.AI_MAX_INPUT_CHARS = 5000;
    const r = enqueueAiJob({ userId: uid(), prompt: longText(9000), count: 5 });
    assert.ok(r.ok);
    const id = (r as any).job.id;
    assert.ok(await until(() => getAiJob(id, uid())!.status === 'done'));
    const sent = calls.map((c) => c.body.contents[0].parts[0].text).join('');
    assert.ok(sent.length <= 5000 + 10, `yuborildi: ${sent.length}`);
    assert.equal(getAiJob(id, uid())!.notice, truncatedMessage());
    assert.match(truncatedMessage(), /5 000 belgisini/);
  });

  test("qisqa matnda ogohlantirish yo'q; kesish so'z o'rtasidan o'tmaydi", async () => {
    assert.deepEqual(limitInput('qisqa matn'), { text: 'qisqa matn', truncated: false });
    const cut = limitInput(longText(3000), 1000);
    assert.ok(cut.truncated && cut.text.length <= 1000 && longText(3000).startsWith(`${cut.text} `));
    assert.equal((await generateQuestions({ prompt: 'Fizika', count: 5 })).truncated, false);
  });

  test("fayldagi savollar soni matn hajmiga qarab, 5 dan 50 gacha", () => {
    assert.equal(questionCountFor(100), 5);
    assert.equal(questionCountFor(16_000), 20);
    assert.equal(questionCountFor(1_000_000), 50);
  });
});

describe('F2.4 — ai_usage', () => {
  test("token va narx usageMetadata'dan, fikrlash tokenlari chiqishga qo'shiladi", async () => {
    gemini = () => [200, answer(questions(1, 5), { ...USAGE, thoughtsTokenCount: 100 })];
    await aiClient.generate('Matn', 5, 'easy', { userId: uid(), fileHash: 'abc' });
    const [r] = rows();
    assert.equal(rows().length, 1);
    assert.deepEqual([r.user_id, r.model, r.input_tokens, r.output_tokens, r.cost_usd_micro, r.file_hash], [uid(), 'gemini-2.5-flash-lite', 1000, 600, 340, 'abc']);
    assert.ok(Math.abs(r.created_at - Date.now()) < 5000);
  });

  test('narx: yaxlitlash yuqoriga, javob bergan model bo\'yicha, noma\'lum model eng qimmat narxda', async () => {
    assert.equal(costMicro('gemini-2.5-flash-lite', 30, 0), 3);
    assert.equal(costMicro('gemini-2.5-flash-lite', 1, 0), 1);
    assert.equal(costMicro('gemini-3.5-flash-lite', 1_000_000, 1_000_000), 2_800_000);
    assert.equal(modelInfo('gemini-99-ultra').output, 7.5);
    gemini = () => [200, answer(questions(1, 5), USAGE, { modelVersion: 'gemini-3.5-flash-lite' })];
    await aiClient.generate('Matn', 5, 'easy');
    assert.deepEqual([rows()[0].model, rows()[0].cost_usd_micro], ['gemini-3.5-flash-lite', 300 + 1250]);
  });

  test("buzuq javob uchun ham pul yoziladi va bir marta qayta so'raladi", async () => {
    gemini = (n) => [200, answer(n === 1 ? 'bu JSON emas' : questions(1, 5))];
    assert.equal((await aiClient.generate('Matn', 5, 'easy')).length, 5);
    assert.equal(rows().length, 2);
  });

  test("chegarada kesilgan javobdan to'liq savollar olinadi", () => {
    const full = JSON.stringify(questions(1, 3));
    assert.equal(parseItems(full).length, 3);
    assert.equal(parseItems(full.slice(0, -30)).length, 2);
    assert.throws(() => parseItems('salom'));
  });

  test("503 da bir marta qayta uriniladi, 404 va 400 da urinilmaydi", async () => {
    const fail = (status: number): [number, unknown] => [status, { error: { code: status, message: 'xato', status: 'X' } }];
    gemini = (n) => (n === 1 ? fail(503) : [200, answer(questions(1, 5))]);
    assert.equal((await aiClient.generate('Matn', 5, 'easy')).length, 5);
    assert.equal(calls.length, 2);
    for (const status of [404, 400, 403]) {
      calls = [];
      gemini = () => fail(status);
      await assert.rejects(aiClient.generate('Matn', 5, 'easy'));
      assert.equal(calls.length, 1, `${status}`);
    }
    assert.equal(rows().length, 1, "xato javob uchun xarajat yozilmaydi");
    assert.match(aiUsageSummary().lastError!.message, /xato/);
  });
});

describe('F2.5 — kunlik budjet', () => {
  test("budjet tugasa Gemini chaqirilmaydi, limit yechilmaydi, sabab aytiladi", async () => {
    spend(3);
    await assert.rejects(aiClient.generate('Matn', 5, 'easy'), AiBudgetError);
    const job = enqueueAiJob({ userId: uid(), prompt: 'Fizika' });
    assert.deepEqual([job.ok, (job as any).code, (job as any).message], [false, 'AI_BUDGET', AI_BUDGET_MESSAGE]);
    const direct = await QuizCreationService.createFromAi({ userId: uid(), prompt: 'Fizika' });
    assert.equal(direct.budgetExhausted, true);
    assert.equal(calls.length, 0);
    assert.equal(aiToday(), 0);
  });

  test("budjet tugaganda HEMIS fayl o'qiladi", async () => {
    spend(3);
    const d = await QuizCreationService.draftFromFile(buf(HEMIS), 'a.txt', 'text/plain');
    assert.ok(d.success);
    assert.equal(d.questions.length, 2);
  });

  test("adminga kuniga bitta xabar, ertasiga yana bitta", () => {
    spend(3.2);
    for (let i = 0; i < 5; i++) assert.ok(isAiBudgetExhausted());
    assert.equal(alerts.length, 1);
    assert.deepEqual(alerts[0], { spentUsd: 3.2, budgetUsd: 3 });
    getDatabase().prepare("UPDATE app_settings SET value = '2020-01-01' WHERE key = 'ai_budget_alert_day'").run();
    isAiBudgetExhausted();
    assert.equal(alerts.length, 2);
  });

  test("kechagi xarajat bugungi budjetga kirmaydi (kun Toshkent vaqti bilan)", () => {
    spend(50, today() - 1);
    assert.equal(isAiBudgetExhausted(), false);
    spend(50, today());
    assert.equal(isAiBudgetExhausted(), true);
  });

  test("parallel so'rovlar budjetdan oshmaydi", async () => {
    // Bitta chaqiruvning eng katta narxi taxminan 1090 mikro-dollar: budjet faqat ikkitasiga yetadi
    E.AI_DAILY_BUDGET_USD = 0.0025;
    gemini = async () => { await sleep(40); return [200, answer(questions(1, 5), { promptTokenCount: 400, candidatesTokenCount: 2500, totalTokenCount: 2900 })]; };
    const r = await Promise.allSettled(Array.from({ length: 6 }, () => aiClient.generate('Matn', 5, 'easy')));
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
    assert.equal(calls.length, 2);
    assert.ok(aiUsageSummary().today.costUsd <= 0.0025);
    assert.equal(alerts.length, 1);
  });

  test("band qilingan summa xatodan keyin qaytadi", async () => {
    E.AI_DAILY_BUDGET_USD = 0.0012;
    gemini = () => [400, { error: { code: 400, message: 'x' } }];
    for (let i = 0; i < 3; i++) await assert.rejects(aiClient.generate('Matn', 5, 'easy'), (e) => !(e instanceof AiBudgetError));
    gemini = () => [200, answer(questions(1, 5))];
    assert.equal((await aiClient.generate('Matn', 5, 'easy')).length, 5);
  });

  test("budjet yarmida tugasa tayyor savollar beriladi; hech narsa chiqmasa limit qaytadi", async () => {
    const text = longText(30_000);
    E.AI_DAILY_BUDGET_USD = 0.02;
    gemini = () => [200, answer(questions(1, 5), { promptTokenCount: 1000, candidatesTokenCount: 48_000, totalTokenCount: 49_000 })];
    const part = await generateQuestions({ prompt: text, count: 15 });
    assert.equal(calls.length, 1);
    assert.deepEqual([part.questions.length, part.complete], [5, false]);

    getDatabase().exec('DELETE FROM ai_usage');
    const r = enqueueAiJob({ userId: uid(), prompt: 'Fizika' }) as any;
    assert.ok(r.ok);
    spend(3);
    assert.ok(await until(() => getAiJob(r.job.id, uid())!.status === 'failed'));
    assert.equal(publicJobError(getAiJob(r.job.id, uid())!), AI_BUDGET_MESSAGE);
    assert.equal(aiToday(), 0);
  });

  test("budjet 0: AI o'chiq, adminga xabar yo'q", async () => {
    E.AI_DAILY_BUDGET_USD = 0;
    assert.ok(isAiBudgetExhausted());
    await assert.rejects(aiClient.generate('Matn', 5, 'easy'), AiBudgetError);
    assert.equal(alerts.length, 0);
  });
});

describe('F2.6 — fayl keshi (modul)', () => {
  const file = (n: number) => buf(longText(6000, `mavzu${n}`));

  test("bir xil HEMIS fayl ikkinchi marta o'qilmaydi, natija bir xil", async () => {
    const mixed = `${HEMIS}\n3. Belgisiz savol?\nA) bir\nB) ikki\n\n4. Ikki belgili savol?\n#A) bir\n#B) ikki\n`;
    const a = await QuizCreationService.draftFromFile(buf(mixed), 'birinchi.txt', 'text/plain');
    assert.deepEqual([a.questions.length, a.review.length], [2, 2]);
    const orig = QuizCreationService.extractTextFromFile;
    QuizCreationService.extractTextFromFile = async () => { throw new Error("qayta o'qildi"); };
    try {
      const b = await QuizCreationService.draftFromFile(buf(mixed), 'boshqa-nom.txt', 'text/plain');
      const plain = (d: typeof a) => JSON.parse(JSON.stringify([d.questions, d.review, d.report]));
      assert.deepEqual(plain(b), plain(a));
      await assert.rejects(QuizCreationService.draftFromFile(buf(`${mixed} `), 'a.txt', 'text/plain'), /qayta o'qildi/);
    } finally {
      QuizCreationService.extractTextFromFile = orig;
    }
  });

  test("parser versiyasi boshqa bo'lsa eski natija ishlatilmaydi", async () => {
    await QuizCreationService.draftFromFile(buf(HEMIS), 'a.txt', 'text/plain');
    const hash = fileHash(buf(HEMIS));
    assert.ok(getCachedDraft(hash));
    getDatabase().exec("UPDATE file_cache SET version = 'p0'");
    assert.equal(getCachedDraft(hash), null);
  });

  test("keshdagi fayl turi baribir tekshiriladi", async () => {
    await QuizCreationService.draftFromFile(buf(HEMIS), 'a.txt', 'text/plain');
    await assert.rejects(QuizCreationService.draftFromFile(buf(HEMIS), 'a.docx'));
  });

  test("keshdagi AI savollari budjet tugaganda ham beriladi, talaba limiti sanaladi", async () => {
    const text = file(1).toString();
    const hash = fileHash(file(1));
    const first = await QuizCreationService.draftFromFileWithAi({ userId: uid(), hash, text });
    assert.ok(first.success);
    assert.equal(rows()[0].file_hash, hash);
    const n = calls.length;
    spend(3);
    const other = String(830000 + ++user);
    upsertUser({ id: other, first_name: 'Ikkinchi' } as any);
    const d = await QuizCreationService.draftFromFile(file(1), 'b.txt', 'text/plain', { forAi: true });
    assert.ok(d.aiCached);
    const second = await QuizCreationService.draftFromFileWithAi({ userId: other, hash, cached: d.aiCached });
    assert.deepEqual((second as any).questions, (first as any).questions);
    assert.equal(calls.length, n);
    assert.equal(aiToday(other), 1);
    // limit tugagan bo'lsa kesh ham limitni aylanib o'tmaydi
    while (consumeAiQuota(other, getEffectiveEntitlements(other).entitlements.ai_daily_limit));
    assert.equal(((await QuizCreationService.draftFromFileWithAi({ userId: other, hash, cached: d.aiCached })) as any).code, 'QUOTA_EXCEEDED');
  });

  test("yarmida qolgan yoki bo'sh AI natijasi keshlanmaydi, bo'shida limit qaytadi", async () => {
    gemini = (n) => (n === 1 ? [200, answer(questions(1, 5))] : [400, { error: { code: 400, message: 'x' } }]);
    const long = longText(20_000);
    const r = await QuizCreationService.draftFromFileWithAi({ userId: uid(), hash: 'h1', text: long });
    assert.ok(r.success);
    assert.equal(cacheStats().files, 0);
    gemini = () => [200, answer([])];
    const empty = await QuizCreationService.draftFromFileWithAi({ userId: uid(), hash: 'h2', text: 'qisqa' });
    assert.equal((empty as any).code, 'AI_FAILED');
    assert.equal(cacheStats().files, 0);
    assert.equal(aiToday(), 1);
  });

  test("kesh jadvali ishlamasa ham fayl o'qiladi", async () => {
    getDatabase().exec('ALTER TABLE file_cache RENAME TO file_cache_off');
    try {
      const d = await QuizCreationService.draftFromFile(buf(HEMIS), 'a.txt', 'text/plain');
      assert.deepEqual([d.success, d.questions.length], [true, 2]);
    } finally {
      getDatabase().exec('ALTER TABLE file_cache_off RENAME TO file_cache');
    }
  });

  test("kesh hajmi cheklangan: to'lsa yangi fayl yozilmaydi, eskisi qoladi", () => {
    const big = { questions: questions(1, 1).map((q) => ({ ...q, explanation: 'x'.repeat(CACHE_LIMITS.itemBytes) })), truncated: false };
    saveCachedAi('katta', big);
    assert.equal(cacheStats().files, 0);
    saveCachedAi('a', { questions: questions(1, 2), truncated: false });
    const total = CACHE_LIMITS.totalBytes;
    try {
      CACHE_LIMITS.totalBytes = cacheStats().bytes + 10;
      saveCachedAi('b', { questions: questions(1, 2), truncated: false });
      assert.equal(cacheStats().files, 1);
    } finally {
      CACHE_LIMITS.totalBytes = total;
    }
  });
});

describe('F2 — HTTP orqali', () => {
  let srv: TestServer;
  let mock: http.Server;
  let geminiCalls = 0;
  let geminiStatus = 200;
  let db: DatabaseSync;
  let A: { uid: string; token: string };
  let B: { uid: string; token: string };

  const upload = async (token: string | null, content: string, name: string) => {
    const form = new FormData();
    form.append('file', new Blob([content], { type: 'text/plain' }), name);
    const r = await realFetch(`${srv.url}/api/generate-quiz`, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: r.status, json: (await r.json()) as any };
  };
  const cacheRows = () => db.prepare('SELECT * FROM file_cache ORDER BY created_at').all() as any[];

  before(async () => {
    mock = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        geminiCalls++;
        res.writeHead(geminiStatus, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(geminiStatus === 200 ? answer(questions(geminiCalls * 100, 8)) : { error: { code: geminiStatus, message: 'maxfiy texnik matn' } }));
      });
    });
    await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
    srv = await startTestServer({ GEMINI_API_KEY: 'soxta', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(mock.address() as any).port}`, AI_MAX_INPUT_CHARS: '5000', AI_DAILY_BUDGET_USD: '1' });
    db = new DatabaseSync(path.join(srv.dataDir, 'quizgen.db'));
    A = await demoLogin(srv.url);
    B = await demoLogin(srv.url);
    assert.notEqual(A.uid, B.uid);
    activateSubscription(A.uid, 'pro'); // savol tahrirlash pullik tarifda
  });
  after(async () => { db?.close(); await srv?.stop(); mock?.close(); });
  beforeEach(() => { geminiCalls = 0; geminiStatus = 200; db.exec('DELETE FROM ai_usage; DELETE FROM file_cache; DELETE FROM usage_counters;'); });

  test("ikkinchi talabaga savollar nusxalanadi: Gemini qayta chaqirilmaydi, birinchisining ismi va tuzatishi ko'rinmaydi", async () => {
    const text = longText(4000, 'optika');
    const a = await upload(A.token, text, 'Aliyev shaxsiy konspekt.txt');
    assert.equal(a.status, 200);
    assert.equal(a.json.source, 'gemini');
    const saved = await api(srv.url, A.token)('POST', '/api/quizzes', { title: 'Aliyev testi', sourceType: 'gemini', questions: a.json.questions });
    const quizA = saved.json.quiz.id;
    const edited = a.json.questions.map((q: any, i: number) => (i ? q : { ...q, question: 'ALIYEV TUZATGAN SAVOL?' }));
    assert.equal((await api(srv.url, A.token)('PUT', `/api/quizzes/${quizA}`, { questions: edited })).status, 200);

    const n = geminiCalls;
    assert.ok(n > 0);
    const b = await upload(B.token, text, 'optika.txt');
    assert.equal(b.status, 200);
    assert.equal(geminiCalls, n, "Gemini qayta chaqirildi");
    assert.deepEqual(b.json.questions, a.json.questions);
    assert.equal(b.json.title, 'optika');
    const leak = JSON.stringify(b.json) + JSON.stringify(cacheRows());
    for (const secret of ['Aliyev', 'ALIYEV', A.uid, quizA]) assert.ok(!leak.includes(secret), secret);
    // Kesh belgisi ham chiqmaydi: boshqa birov shu faylni yuklaganini bilib bo'lmaydi
    assert.deepEqual(Object.keys(b.json).sort(), Object.keys(a.json).sort());

    const mine = await api(srv.url, B.token)('POST', '/api/quizzes', { title: 'B testi', sourceType: 'gemini', questions: b.json.questions });
    assert.notEqual(mine.json.quiz.id, quizA);
    const used = db.prepare('SELECT user_id, COUNT(*) AS c FROM ai_usage GROUP BY user_id').all() as any[];
    assert.deepEqual(used.map((u) => [u.user_id, u.c]), [[A.uid, n]]);
  });

  test("mehmon: HEMIS fayl o'qiladi, lekin keshga yozilmaydi; tayyor keshdan foydalanadi; AI uchun kirish so'raladi", async () => {
    assert.equal((await upload(null, HEMIS, 'a.txt')).json.total, 2);
    assert.equal(cacheRows().length, 0);
    assert.equal((await upload(A.token, HEMIS, 'a.txt')).status, 200);
    assert.equal(cacheRows().length, 1);
    assert.equal((await upload(null, HEMIS, 'a.txt')).json.total, 2);
    assert.equal(cacheRows()[0].hits, 1);
    const ai = await upload(null, longText(3000), 'b.txt');
    assert.deepEqual([ai.status, ai.json.code, geminiCalls], [401, 'UNAUTHORIZED', 0]);
  });

  test("matn kesilsa javobda aytiladi, keshdan ham", async () => {
    const text = longText(12_000, 'tarix');
    const a = await upload(A.token, text, 'a.txt');
    assert.match(a.json.notice, /5 000 belgisini/);
    assert.equal((await upload(B.token, text, 'a.txt')).json.notice, a.json.notice);
    const job = await api(srv.url, A.token)('POST', '/api/ai/jobs', { prompt: text, count: 5 });
    assert.equal(job.status, 202);
    let j: any;
    for (let i = 0; i < 60; i++) { j = (await api(srv.url, A.token)('GET', `/api/ai/jobs/${job.json.job.id}`)).json.job; if (j.status !== 'queued' && j.status !== 'running') break; await sleep(50); }
    assert.equal(j.status, 'done');
    assert.equal(j.notice, a.json.notice);
  });

  test("budjet tugasa hamma AI yo'li 503 beradi, HEMIS ishlaydi, limit yechilmaydi", async () => {
    db.prepare("INSERT INTO ai_usage (id, user_id, model, input_tokens, output_tokens, cost_usd_micro, created_at) VALUES ('x', NULL, 'm', 1, 1, 1000000, ?)").run(Date.now());
    const call = api(srv.url, A.token);
    const results = [
      await upload(A.token, longText(3000, 'kimyo'), 'k.txt'),
      await call('POST', '/api/ai/jobs', { prompt: 'Kimyo' }),
      await call('POST', '/api/quizzes/from-ai', { prompt: 'Kimyo' }),
    ];
    for (const r of results) {
      assert.deepEqual([r.status, r.json.code], [503, 'AI_BUDGET']);
      assert.match(r.json.error, /HEMIS fayl o'qish ishlayapti/);
    }
    assert.equal(geminiCalls, 0);
    assert.equal((db.prepare('SELECT COALESCE(SUM(count), 0) AS c FROM usage_counters').get() as any).c, 0);
    assert.equal((await upload(A.token, HEMIS, 'h.txt')).json.total, 2);
  });

  test("AI xatosi: texnik matn chiqmaydi, limit qaytadi", async () => {
    geminiStatus = 404;
    const r = await upload(A.token, longText(3000, 'fizika'), 'f.txt');
    assert.deepEqual([r.status, r.json.code], [500, 'AI_FAILED']);
    assert.doesNotMatch(JSON.stringify(r.json), /maxfiy|404|gemini/i);
    assert.equal((db.prepare('SELECT COALESCE(SUM(count), 0) AS c FROM usage_counters').get() as any).c, 0);
  });

  test("limit tugasa 402 va tarif oynasi belgisi", async () => {
    const day = tashkentDay();
    db.prepare("INSERT INTO usage_counters (id, user_id, feature, day, count) VALUES ('u', ?, 'ai_generation', ?, 9999)").run(A.uid, day);
    const r = await upload(A.token, longText(3000, 'biologiya'), 'f.txt');
    assert.deepEqual([r.status, r.json.code, r.json.paywall, r.json.isLimitReached], [402, 'QUOTA_EXCEEDED', true, true]);
    assert.equal(geminiCalls, 0);
  });

  test("F2.7 — admin: bugun, 7 va 30 kun, eng ko'p sarflagan 10 kishi; boshqalarga yopiq", async () => {
    const t = today();
    const ins = db.prepare("INSERT INTO ai_usage (id, user_id, model, input_tokens, output_tokens, cost_usd_micro, created_at) VALUES (?, ?, 'm', 10, 20, ?, ?)");
    const put = (id: string | null, micro: number, at: number) => ins.run(`${id}-${at}-${micro}`, id, micro, at);
    put(A.uid, 100_000, t);                 // bugun
    put(A.uid, 200_000, t - 1);             // kecha
    put(B.uid, 400_000, t - 6 * DAY);       // 7 kunlikning birinchi kuni
    put(B.uid, 50_000, t - 6 * DAY - 1);    // 7 kundan tashqarida
    put(A.uid, 9_000_000, t - 29 * DAY - 1); // 30 kundan tashqarida
    put(null, 1_000, t);
    for (let i = 0; i < 12; i++) put(`ghost${i}`, 100 + i, t - 10 * DAY);

    assert.equal((await api(srv.url)('GET', '/api/admin/ai-usage')).status, 401);
    assert.equal((await api(srv.url, A.token)('GET', '/api/admin/ai-usage')).status, 403);
    const admin = await adminLogin(srv.url);
    const { usage } = (await api(srv.url, admin.token)('GET', '/api/admin/ai-usage')).json;
    assert.equal(usage.today.costUsd, 0.101);
    assert.equal(usage.today.calls, 2);
    assert.equal(usage.week.costUsd, 0.701);
    assert.ok(Math.abs(usage.month.costUsd - (0.751 + (1200 + 66) / 1e6)) < 1e-9);
    assert.equal(usage.top.length, 10);
    assert.deepEqual(usage.top.slice(0, 2).map((x: any) => [x.userId, x.costUsd]), [[B.uid, 0.45], [A.uid, 0.3]]);
    assert.ok(usage.top[0].firstName);
    assert.ok(Math.abs(usage.leftUsd - 0.899) < 1e-9);
    assert.deepEqual([usage.budgetUsd, usage.model, usage.hasKey, usage.cache.files], [1, 'gemini-2.5-flash-lite', true, 0]);
  });
});
