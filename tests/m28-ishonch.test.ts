/**
 * M28 — v6 F7: xato haqida xabar, haftalik hisobot, fayl keshini tozalash, cookie bilan sessiya.
 *
 * CI'da hamma test fayllari bitta bazada yuradi: hisobot 2021-yil haftalarida tekshiriladi, u yerda boshqa hech kimning yozuvi yo'q.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express, { Router } from 'express';
import { GrammyError, HttpError } from 'grammy';
import { startTestServer, type TestServer } from './helpers/server.ts';
import { authorizeAuthToken, banUser, getDatabase, initDatabase } from '../src/lib/db.ts';
import { createErrorReports, flushErrors, reportError, routeOf, serverError, sourceOf, startErrorReports } from '../src/lib/error-report.ts';
import { CACHE_LIMITS, cacheStats, sweepCache } from '../src/lib/file-cache.ts';
import { getSetting, setSetting } from '../src/lib/settings.ts';
import { buildWeeklyReport, sendWeeklyReport, weekNumbers } from '../src/services/weekly-report.ts';
import { reportBotError } from '../src/bot/index.ts';
import { env } from '../src/lib/env.ts';
import { dayStart } from '../shared/tashkent.ts';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SECRET = 'maxfiy-gap 123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef </b> C:\\fayl.docx';
const run = (q: string, ...a: any[]) => getDatabase().prepare(q).run(...a);
const count = (q: string) => Number((getDatabase().prepare(q).get() as any).n);

let dir = '';
/** Har test o'z fayli bilan: `file` bir xil bo'lsa, bu server qayta yongani */
const file = (name: string) => path.join(dir, `${name}.json`);
const realError = console.error, realWarn = console.warn;
let logged = '';
let warned = '';

before(() => {
  initDatabase();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-m28-'));
  console.error = (...a: any[]) => { logged += `${a.join(' ')}\n`; };
  console.warn = (...a: any[]) => { warned += `${a.join(' ')}\n`; };
});
beforeEach(() => { logged = ''; warned = ''; });
after(() => {
  Object.assign(console, { error: realError, warn: realWarn });
  startErrorReports({ file: file('oxiri'), send: async () => true });
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('F7.2 — xato haqida xabar', () => {
  /** Soxta soat va soxta Telegram bilan umumiy hisobot */
  function start(name: string) {
    const s = { t: Date.parse('2026-12-28T06:00:00Z'), ok: true, sent: [] as string[] };
    startErrorReports({ file: file(name), now: () => s.t, send: async (text) => { s.sent.push(text); return s.ok; } });
    return s;
  }
  const broken = () => new Error(SECRET);

  test("bir xil xato bir soatda bir marta yoziladi, orada nechta chiqqani keyingi xabarda", async () => {
    const s = start('guruh');
    for (let i = 0; i < 3; i++) reportError('GET /api/quizzes/:id', broken());
    assert.equal(await flushErrors(), 1);
    assert.match(s.sent[0], /Serverda kutilmagan xato/);
    assert.match(s.sent[0], /3 marta, oxirgisi 28-dekabr, 11:00/);

    for (let m = 1; m < 60; m++) { s.t += MIN; reportError('GET /api/quizzes/:id', broken()); await flushErrors(); }
    assert.equal(s.sent.length, 1, 'bir soat ichida ikkinchi xabar ketmaydi');
    s.t += MIN;
    assert.equal(await flushErrors(), 1);
    assert.match(s.sent[1], /59 marta/);

    s.t += 2 * HOUR;
    assert.equal(await flushErrors(), 0, 'xato takrorlanmasa, xabar ham yo\'q');
    assert.equal(s.sent.length, 2);
  });

  test("har xil xatolar bitta xabarda, ko'pi birinchi; boshqa joydagi yangi xato bir soat kutmaydi", async () => {
    const s = start('har-xil');
    reportError('POST /api/a', broken());
    for (let i = 0; i < 2; i++) reportError('POST /api/b', new TypeError('x'));
    assert.equal(await flushErrors(), 2);
    assert.equal(s.sent.length, 1);
    assert.match(s.sent[0], /2 xil kutilmagan xato/);
    assert.ok(s.sent[0].indexOf('/api/b') < s.sent[0].indexOf('/api/a'));
    s.t += MIN;
    reportError('POST /api/c', broken());
    assert.equal(await flushErrors(), 1);
    assert.match(s.sent[1], /\/api\/c/);
    assert.doesNotMatch(s.sent[1], /\/api\/a/);
  });

  test("xabarda xato matni, token va yo'l yo'q: faqat turi, kodi, joyi va jurnaldagi belgisi", async () => {
    const s = start('matnsiz');
    class Odd extends Error { code = `gap bilan ${SECRET}`; }
    reportError('Fon ishi: sinov', broken());
    reportError('Fon ishi: sinov', new Odd(SECRET));
    reportError('Fon ishi: sinov', SECRET); // xato emas, oddiy matn tashlangan
    reportError('Fon ishi: sinov', undefined);
    try { getDatabase().prepare('SELECT "maxfiy ustun" FROM yoq_jadval'); } catch (e) { reportError('Fon ishi: baza', e); }
    await flushErrors();
    const text = s.sent[0];
    for (const part of ['maxfiy', '123456789', 'AAEh', 'fayl.docx', 'yoq_jadval', dir, process.cwd()]) assert.ok(!text.includes(part), `xabarda bor: ${part}`);
    assert.match(text, /ERR_SQLITE_ERROR, SQL logic error/);
    assert.match(text, /Joyi: broken, tests\/m28-ishonch\.test\.ts:\d+/);
    const id = /<code>([0-9a-f]{6})<\/code>/.exec(text)![1];
    assert.ok(logged.includes(`[Xato ${id}]`), "belgi bilan jurnaldan topiladi");
    assert.ok(logged.includes('maxfiy-gap'), "to'liq matn serverning o'z jurnalida qoladi");
  });

  test("xato matniga yozilgan soxta stack qatori joy deb olinmaydi", async () => {
    const s = start('soxta');
    reportError('Fon ishi: sinov', new Error('gap\n    at maxfiySoz (file:///uy/maxfiy.ts:1:1)'));
    const changed = broken();
    changed.message = 'almashtirilgan';
    reportError('Fon ishi: boshqa', changed);
    await flushErrors();
    assert.doesNotMatch(s.sent[0], /maxfiy/i);
  });

  test("Telegram javob bermasa, xabar besh daqiqadan keyin qayta ketadi va son yo'qolmaydi", async () => {
    const s = start('uzildi');
    s.ok = false;
    reportError('GET /api/x', broken());
    assert.equal(await flushErrors(), 0);
    reportError('GET /api/x', broken());
    s.ok = true;
    s.t += MIN;
    assert.equal(await flushErrors(), 0, 'darrov qayta urinilmaydi');
    s.t += 4 * MIN;
    assert.equal(await flushErrors(), 1);
    assert.match(s.sent.at(-1)!, /2 marta/);
  });

  test("server yiqilib qayta yonsa, xabar yo'qolmaydi va bir soatlik chegara ham saqlanadi", async () => {
    const first = start('yiqildi');
    reportError('Server yiqildi va qayta yoqildi', broken());
    assert.equal(first.sent.length, 0);
    const second = start('yiqildi');
    assert.equal(await flushErrors(), 1);
    assert.match(second.sent[0], /Server yiqildi va qayta yoqildi/);
    const third = start('yiqildi');
    third.t += 10 * MIN;
    reportError('Server yiqildi va qayta yoqildi', broken());
    assert.equal(await flushErrors(), 0);
  });

  test("tutilmagan xato: jarayon avvalgidek yiqiladi, xato esa faylda qoladi", async () => {
    const at = file('jarayon');
    const code = `
      import { startErrorReports, reportError } from ${JSON.stringify(new URL('../src/lib/error-report.ts', import.meta.url).href)};
      startErrorReports({ file: ${JSON.stringify(at)}, send: async () => true });
      process.on('uncaughtExceptionMonitor', (e) => reportError('Server yiqildi va qayta yoqildi', e));
      setTimeout(() => { throw new RangeError(${JSON.stringify(SECRET)}); }, 0);`;
    const script = path.join(dir, 'yiqiladi.mjs');
    fs.writeFileSync(script, code);
    const exit = await new Promise((r) => spawn(process.execPath, ['--import', 'tsx', script], { stdio: 'ignore', cwd: process.cwd() }).on('exit', r));
    assert.equal(exit, 1);
    const [saved] = JSON.parse(fs.readFileSync(at, 'utf8'));
    assert.equal(saved.count, 1);
    assert.equal(saved.what, 'RangeError');
    assert.ok(!JSON.stringify(saved).includes('maxfiy'));
  });

  test("xato yog'ilib ketsa: ro'yxat chegarali, diskka har safar yozilmaydi, xabar Telegram chegarasiga sig'adi", async () => {
    const s = start('kop');
    const save = fs.renameSync;
    let writes = 0;
    fs.renameSync = ((a: any, b: any) => { writes++; return save(a, b); }) as any;
    try {
      for (let i = 0; i < 500; i++) reportError('GET /api/bitta', new RangeError('x'));
      assert.equal(writes, 1);
      for (let i = 0; i < 80; i++) reportError(`Fon ishi: ${i} ${'uzun nom '.repeat(8)}`, broken());
      assert.ok(writes <= 52, String(writes));
    } finally { fs.renameSync = save; }
    await flushErrors();
    assert.equal(s.sent.length, 1);
    assert.ok(s.sent[0].length < 4096);
    assert.match(s.sent[0], /500 marta/);
    assert.match(s.sent[0], /Boshqa xatolar/);
    assert.match(s.sent[0], /Yana 43 xil xato/);
  });

  test("bir kundan beri chiqmagan xato ro'yxatdan tushadi; buzilgan fayl serverni to'xtatmaydi", async () => {
    let t = 1e12;
    const r = createErrorReports({ file: file('eski'), send: async () => true, now: () => t });
    r.add('aaaaaa', 'Fon ishi: sinov', broken());
    await r.flush();
    t += 25 * HOUR;
    r.add('bbbbbb', 'Fon ishi: sinov', broken());
    await r.flush();
    assert.deepEqual(JSON.parse(fs.readFileSync(file('eski'), 'utf8')).map((e: any) => e.id), ['bbbbbb']);
    fs.writeFileSync(file('eski'), '{chala');
    assert.equal(await createErrorReports({ file: file('eski'), send: async () => true }).flush(), 0);
  });

  test("bitta faylga yig'ilgan server kodidagi qator asl fayli nomi bilan yoziladi", () => {
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    const bundle = path.join(dir, 'dist', 'server.js');
    fs.writeFileSync(bundle, '// server.ts\nimport x;\n// src/lib/db.ts\nfunction a() {\n  // oddiy izoh\n  throw 1;\n}\n// shared/card.ts\nb();\n');
    assert.equal(sourceOf(bundle, 6), 'src/lib/db.ts');
    assert.equal(sourceOf(bundle, 9), 'shared/card.ts');
    assert.equal(sourceOf(bundle, 2), 'server.ts');
    assert.equal(sourceOf(path.join(dir, 'boshqa.js'), 3), 'boshqa.js:3');
  });

  describe('HTTP', () => {
    let server: Server, url = '';
    let s: ReturnType<typeof start>;
    const seen: string[] = [];
    before(async () => {
      const app = express();
      const router = Router();
      router.get('/:id/full', (req, res) => { serverError(res, broken()); });
      router.get('/', (req, res) => { serverError(res, broken(), 'Oddiy gap.'); });
      router.get('/:id/yiqildi', () => { throw broken(); });
      app.use('/api/things', router);
      app.get('/api/me', (_req, res) => { serverError(res, new Error()); });
      app.use((_err: any, req: any, res: any, _next: any) => { seen.push(routeOf(req)); res.status(500).json({ error: 'Ichki server xatoligi.' }); });
      server = app.listen(0);
      await new Promise((r) => server.once('listening', r));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    beforeEach(() => { s = start(`http-${Math.random()}`); });
    after(() => { server.close(); });

    test("odamga boradigan javob avvalgidek, adminga manzilning andozasi boradi", async () => {
      const r = await fetch(`${url}/api/things/maxfiy-id-77/full?q=maxfiy`);
      assert.equal(r.status, 500);
      assert.deepEqual(await r.json(), { error: SECRET });
      assert.deepEqual(await (await fetch(`${url}/api/things?token=abc`)).json(), { error: 'Oddiy gap.' });
      assert.deepEqual(await (await fetch(`${url}/api/me`)).json(), { error: '' });
      await flushErrors();
      assert.match(s.sent[0], /GET \/api\/things\/:id\/full/);
      assert.match(s.sent[0], /GET \/api\/things</);
      assert.match(s.sent[0], /GET \/api\/me</);
      assert.doesNotMatch(s.sent[0], /maxfiy|77|abc/);
    });

    test("umumiy xato ishlovchisida ham manzil andozasi: ID chiqmaydi", async () => {
      await fetch(`${url}/api/things/maxfiy-id-77/yiqildi`);
      assert.deepEqual(seen, ['GET /api/things/:id/yiqildi']);
    });
  });

  test("bot: Telegramning kundalik rad javobi adminga bormaydi, qolgani boradi", async () => {
    const s = start('bot');
    const refused = (error_code: number, description: string) => new GrammyError(`Call to 'sendMessage' failed! (${error_code}: ${description})`, { ok: false, error_code, description }, 'sendMessage', {});
    for (const e of [refused(403, 'Forbidden: bot was blocked by the user'), refused(429, 'Too Many Requests: retry after 5'), refused(400, 'Bad Request: message is not modified'),
      refused(400, 'Bad Request: query is too old and response timeout expired'), new HttpError('tarmoq', new Error('uzildi'))]) reportBotError('Bot: xabarga javob', e);
    assert.equal(await flushErrors(), 0);
    reportBotError('Bot: xabarga javob', refused(400, `Bad Request: can't parse entities ${SECRET}`));
    reportBotError('Bot: xabarga javob', new TypeError(SECRET));
    assert.equal(await flushErrors(), 2);
    assert.match(s.sent[0], /GrammyError, 400, sendMessage/);
    assert.match(s.sent[0], /TypeError/);
    assert.doesNotMatch(s.sent[0], /maxfiy|parse entities/);
  });
});

describe('F7.3 — haftalik hisobot', () => {
  // 2021-06-14 va 2021-06-21 — dushanba
  const WEEK = '2021-06-14', NEXT = '2021-06-21';
  const at = (day: string, time: string) => new Date(dayStart(day) + Date.parse(`1970-01-01T${time}Z`)).getTime();
  const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  let last: string | null;

  before(() => {
    last = getSetting('weekly_report_on');
    const user = (id: number, ms: number) => run('INSERT INTO users (id, first_name, created_at) VALUES (?, ?, ?)', `88000${id}`, 'Maxfiy Ism', stamp(ms));
    user(1, at('2021-06-13', '23:59:59')); // Toshkentda yakshanba, bir hafta oldin
    user(2, at(WEEK, '00:00:00'));
    user(3, at('2021-06-20', '23:59:59'));
    user(4, at(NEXT, '00:00:00'));
    const event = (name: string, id: number, ms: number) => run('INSERT INTO events (name, user_id, created_at) VALUES (?, ?, ?)', name, `88000${id}`, stamp(ms));
    event('file_upload', 1, at('2021-06-15', '10:00:00'));
    event('quiz_start', 1, at('2021-06-16', '10:00:00')); // bitta odam ikki marta: bitta qaytgan
    event('file_upload', 2, at('2021-06-20', '23:59:59')); // shu haftada kelgan: yangi, "qaytgan" emas
    event('file_upload', 2, at(NEXT, '00:00:00'));
    const order = (id: string, status: string, method: string, amount: number, stars: number | null, ms: number) => run(
      "INSERT INTO orders (id, user_id, plan, amount, status, payment_method, stars_amount, completed_at) VALUES (?, '880001', 'start', ?, ?, ?, ?, ?)", id, amount, status, method, stars, stamp(ms));
    order('m28-1', 'completed', 'manual', 1_250_000, null, at(WEEK, '00:00:00'));
    order('m28-2', 'completed', 'stars', 29_000, 250, at('2021-06-18', '12:00:00'));
    order('m28-3', 'refunded', 'manual', 99_000, null, at('2021-06-18', '12:00:00'));
    order('m28-4', 'completed', 'manual', 77_000, null, at('2021-06-10', '12:00:00'));
    for (const [ms, micro] of [[at(WEEK, '00:00:00'), 400_000], [at('2021-06-20', '23:59:59'), 20_000], [at(NEXT, '00:00:00'), 9_000_000]]) {
      run("INSERT INTO ai_usage (model, input_tokens, output_tokens, cost_usd_micro, created_at) VALUES ('m28', 1, 1, ?, ?)", micro, ms);
    }
  });
  after(() => {
    run("DELETE FROM events WHERE user_id LIKE '88000_'");
    run("DELETE FROM orders WHERE id LIKE 'm28-_'");
    run("DELETE FROM users WHERE id LIKE '88000_'");
    run("DELETE FROM ai_usage WHERE model = 'm28'");
    setSetting('weekly_report_on', last ?? '');
  });
  beforeEach(() => setSetting('weekly_report_on', ''));

  test("hafta Toshkent vaqti bilan dushanbadan yakshanbagacha sanaladi", () => {
    assert.deepEqual(weekNumbers(WEEK), { newUsers: 2, returned: 1, files: 2, payments: 2, som: 1_250_000, stars: 250, aiUsd: 0.42 });
    assert.deepEqual(weekNumbers('2021-06-07'), { newUsers: 1, returned: 0, files: 0, payments: 1, som: 77_000, stars: 0, aiUsd: 0 });
  });

  test("xabarda o'tgan hafta, undan oldingisi va disk; ism yo'q", () => {
    const text = buildWeeklyReport(at(NEXT, '09:00:00'));
    assert.match(text, /14-iyun – 20-iyun/);
    assert.match(text, /Yangi odam: <b>2<\/b> \(1\)/);
    assert.match(text, /Qaytganlar: <b>1<\/b> \(0\)/);
    assert.match(text, /Yuklangan fayl: <b>2<\/b> \(0\)/);
    assert.match(text, /To'lov: <b>2 ta, 1 250 000 so'm va 250 Stars<\/b> \(1 ta, 77 000 so'm\)/);
    assert.match(text, /AI xarajati: <b>\$0\.42<\/b> \(\$0\.00\)/);
    assert.match(text, /Diskda <b>[\d,]+ (GB|MB)<\/b> bo'sh, jami [\d,]+ GB/);
    assert.doesNotMatch(text, /Maxfiy|88000/);
  });

  test("dushanba 09:00 da bir marta; oldin ham, seshanbada ham ketmaydi", async () => {
    const sent: string[] = [];
    const send = async (t: string) => { sent.push(t); return true; };
    assert.equal(await sendWeeklyReport(at(NEXT, '08:59:00'), send), false);
    assert.equal(await sendWeeklyReport(at(NEXT, '09:00:00'), send), true);
    assert.equal(await sendWeeklyReport(at(NEXT, '09:01:00'), send), false);
    assert.equal(await sendWeeklyReport(at('2021-06-22', '09:00:00'), send), false);
    assert.equal(sent.length, 1);
    assert.equal(await sendWeeklyReport(at('2021-06-28', '09:00:00'), send), true, 'keyingi dushanbada yana');
  });

  test("09:00 da server o'chib turgan bo'lsa, shu kuni keyinroq ketadi", async () => {
    assert.equal(await sendWeeklyReport(at(NEXT, '15:20:00'), async () => true), true);
  });

  test("Telegram javob bermasa, o'n daqiqadan keyin qayta uriniladi va oltinchisidan keyin to'xtaydi", async () => {
    let calls = 0;
    const down = async () => { calls++; return false; };
    for (let m = 0; m < 10; m++) await sendWeeklyReport(at(NEXT, '09:00:00') + m * MIN, down);
    assert.equal(calls, 1);
    assert.equal(await sendWeeklyReport(at(NEXT, '09:10:00'), async () => true), true);
    setSetting('weekly_report_on', '');
    calls = 0;
    for (let m = 11; m < 300; m++) await sendWeeklyReport(at(NEXT, '09:00:00') + m * MIN, down);
    assert.equal(calls, 6);
  });
});

describe('F7.4 — fayl keshini tozalash', () => {
  const limits = { ...CACHE_LIMITS };
  const now = Date.now();
  const put = (hash: string, unusedDays: number, kb = 100) => run(
    "INSERT INTO file_cache (file_hash, kind, version, bytes, hits, created_at, last_used_at, result) VALUES (?, 'hemis', 'm28', ?, 0, 0, ?, ?)", `m28-${hash}`, kb * 1024, now - unusedDays * DAY, 'x'.repeat(kb * 1024));
  const left = () => (getDatabase().prepare("SELECT file_hash AS h FROM file_cache WHERE file_hash LIKE 'm28-%' ORDER BY file_hash").all() as any[]).map((r) => r.h.slice(4));

  beforeEach(() => {
    run("DELETE FROM file_cache WHERE file_hash LIKE 'm28-%'");
    put('a-eski', 61); put('b-chegarada', 59); put('c-yangi', 0);
  });
  after(() => {
    Object.assign(CACHE_LIMITS, limits);
    run("DELETE FROM file_cache WHERE file_hash LIKE 'm28-%'");
  });

  test("shart: 200 MB va 60 kun", () => {
    assert.deepEqual(limits, { itemBytes: 512 * 1024, totalBytes: 200 * 1024 * 1024, unusedDays: 60 });
  });

  test("to'lmagan keshda eski yozuvga ham tegilmaydi", async () => {
    Object.assign(CACHE_LIMITS, limits);
    assert.deepEqual(await sweepCache(now), { files: 0, bytes: 0 });
    assert.deepEqual(left(), ['a-eski', 'b-chegarada', 'c-yangi']);
  });

  test("to'lganda faqat 60 kun ishlatilmagani o'chadi; test, savol va rasmlar joyida", async () => {
    const tables = ['quizzes', 'questions', 'attempts', 'media_files', 'ai_usage'];
    run("INSERT INTO users (id, first_name) VALUES ('880009', 'Egasi')");
    run("INSERT INTO quizzes (id, user_id, title) VALUES ('m28-test', '880009', 'Eski test')");
    run("INSERT INTO questions (id, quiz_id, question_text, options, correct_answer) VALUES ('m28-savol', 'm28-test', 'Savol?', '[\"a\",\"b\"]', 0)");
    try {
      const before = tables.map((t) => count(`SELECT COUNT(*) AS n FROM ${t}`));
      Object.assign(CACHE_LIMITS, { itemBytes: 1024, totalBytes: cacheStats().bytes });
      assert.deepEqual(await sweepCache(now), { files: 1, bytes: 100 * 1024 });
      assert.deepEqual(left(), ['b-chegarada', 'c-yangi']);
      assert.deepEqual(tables.map((t) => count(`SELECT COUNT(*) AS n FROM ${t}`)), before);
      assert.deepEqual(await sweepCache(now), { files: 0, bytes: 0 }, 'takrorlansa, hech narsa qolmagan');
    } finally {
      run("DELETE FROM questions WHERE id = 'm28-savol'");
      run("DELETE FROM quizzes WHERE id = 'm28-test'");
      run("DELETE FROM users WHERE id = '880009'");
    }
  });

  test("ko'p yozuv bo'laklab o'chadi: orada boshqa ishlar navbat oladi, orada ishlatilgan yozuv qoladi", async () => {
    for (let i = 0; i < 45; i++) put(`z${String(i).padStart(2, '0')}`, 90, 1);
    Object.assign(CACHE_LIMITS, { itemBytes: 1024, totalBytes: cacheStats().bytes });
    let turns = 0;
    const other = setImmediate(function tick() { if (++turns === 1) run("UPDATE file_cache SET last_used_at = ? WHERE file_hash = 'm28-z44'", now); });
    const gone = await sweepCache(now, 10);
    clearImmediate(other);
    assert.equal(turns, 1);
    assert.equal(gone.files, 45); // 44 tasi va a-eski
    assert.deepEqual(left(), ['b-chegarada', 'c-yangi', 'z44']);
  });
});

describe('F7.5 — sessiya faqat cookie bilan', () => {
  const UID = '880100';
  let srv: TestServer;
  let jar: Record<string, string> = {};
  let flags: string[] = [];
  const keep = (r: Response) => {
    flags = r.headers.getSetCookie();
    for (const c of flags) { const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!; if (value) jar[name] = value; else delete jar[name]; }
    return r;
  };
  /** Brauzerdagidek: cookie'ni o'zi qo'shadi, token sarlavhasi yo'q */
  const call = async (method: string, url: string, o: { origin?: string; body?: object; cookies?: string[] } = {}) => keep(await fetch(srv.url + url, {
    method,
    headers: {
      Cookie: Object.entries(jar).filter(([k]) => !o.cookies || o.cookies.includes(k)).map(([k, v]) => `${k}=${v}`).join('; '),
      ...(method !== 'GET' && { Origin: o.origin ?? srv.url, 'Content-Type': 'application/json' }),
    },
    body: o.body && JSON.stringify(o.body),
  }));

  before(async () => {
    srv = await startTestServer({ JWT_SECRET: env.JWT_SECRET, JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET });
    srv.url = srv.url.replace('127.0.0.1', 'localhost');
    const { token, secret } = await (await fetch(`${srv.url}/api/auth/telegram-code`, { method: 'POST' })).json() as any;
    assert.ok(authorizeAuthToken(token, { id: UID, first_name: 'Aziza', last_name: 'Karimova', username: 'aziza' }));
    const r = await call('POST', '/api/auth/check-login-code', { body: { token, secret } });
    assert.equal((await r.json() as any).authorized, true);
  });
  after(async () => { await srv.stop(); run('DELETE FROM users WHERE id = ?', UID); });

  test("kirish ikkala cookie'ni httpOnly va SameSite=Strict qilib beradi", () => {
    assert.deepEqual(Object.keys(jar).sort(), ['access_token', 'refresh_token']);
    for (const c of flags) { assert.match(c, /HttpOnly/i); assert.match(c, /SameSite=Strict/i); }
    assert.match(flags.find((c) => c.startsWith('refresh_token'))!, /Path=\/api\/auth/);
  });

  test("yangi ochilgan sahifa: refresh javobida token ham, kim kirgani ham bor va /me bilan bir xil", async () => {
    const r = await call('POST', '/api/auth/refresh', { cookies: ['refresh_token'] });
    assert.equal(r.status, 200);
    const data = await r.json() as any;
    assert.ok(data.accessToken);
    assert.equal(data.role, 'student');
    assert.ok(data.subscription);
    const me = await (await call('GET', '/api/auth/me', { cookies: ['access_token'] })).json() as any;
    assert.deepEqual(data.user, me.user);
    assert.equal(data.user.uid, UID);
    assert.equal(data.user.displayName, 'Aziza Karimova');
  });

  test("tokensiz, faqat cookie bilan so'rov o'tadi; begona saytdan yuborilgani o'tmaydi", async () => {
    assert.equal((await call('GET', '/api/me/dashboard')).status, 200);
    assert.equal((await call('POST', '/api/events/paywall')).status, 200);
    for (const origin of ['https://evil.example', 'null']) {
      assert.equal((await call('POST', '/api/events/paywall', { origin })).status, 403);
      assert.equal((await call('POST', '/api/auth/refresh', { origin })).status, 403);
    }
  });

  test("bloklangan odamga refresh sessiya bermaydi, chiqish cookie'larni o'chiradi", async () => {
    const saved = { ...jar };
    banUser(UID, 'sinov', '1');
    assert.equal((await call('POST', '/api/auth/refresh')).status, 403);
    assert.deepEqual(jar, {});
    run('UPDATE users SET is_banned = 0, ban_reason = NULL WHERE id = ?', UID);
    jar = saved;
    assert.equal((await call('POST', '/api/auth/refresh')).status, 200);
    await call('POST', '/api/auth/logout');
    assert.deepEqual(jar, {});
    assert.equal((await call('POST', '/api/auth/refresh')).status, 401);
    assert.equal((await call('GET', '/api/me/dashboard')).status, 401);
  });
});
