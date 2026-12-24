/**
 * M10 — v5 F0 regressiya testlari.
 * Haqiqiy serverni alohida vaqtinchalik papkada ishga tushirib, HTTP orqali tekshiradi (repo ichidagi data/ ga tegmaydi).
 * Boshlang'ich holatda (v3) bu testlarning ko'pi YIQILADI. F0 tugagach hammasi o'tishi shart.
 * Testni "o'tishi uchun" o'zgartirmang: shartnoma docs/TZ_V5.md, F0 bo'limida.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import jwt from 'jsonwebtoken';

const ROOT = path.resolve(import.meta.dirname, '..');
const SECRET = 'test_secret_test_secret_test_secret_test_1';
const TSX = pathToFileURL(path.join(ROOT, 'node_modules/tsx/dist/loader.mjs')).href;

type Json = Record<string, any>;
interface Server { base: string; dir: string; proc: ChildProcess; log: () => string }

async function start(env: Record<string, string>, entry = path.join(ROOT, 'server.ts')): Promise<Server> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  const clean: Record<string, string> = {};
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'TEMP']) if (process.env[k]) clean[k] = process.env[k]!;
  const args = entry.endsWith('.ts') ? ['--import', TSX, entry] : [entry];
  const proc = spawn(process.execPath, args, {
    cwd: dir,
    env: { ...clean, PORT: String(port), APP_URL: base, JWT_SECRET: SECRET, JWT_REFRESH_SECRET: SECRET + 'r', DISABLE_HMR: 'true', ...env },
  });
  let out = '';
  proc.stdout!.on('data', (d) => (out += d));
  proc.stderr!.on('data', (d) => (out += d));
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('Server ishga tushmadi:\n' + out);
    try { await fetch(base + '/api/config'); return { base, dir, proc, log: () => out }; } catch { await new Promise((r) => setTimeout(r, 150)); }
  }
  proc.kill('SIGKILL');
  throw new Error('Server 15 soniyada javob bermadi:\n' + out);
}
function stop(s?: Server) {
  if (!s) return;
  s.proc.kill('SIGKILL');
  // Windows o'ldirilgan jarayonning papkasini darhol bo'shatmaydi (EBUSY), rmSync esa buni o'zi qayta urinmaydi
  for (let i = 0; ; i++) {
    try { return fs.rmSync(s.dir, { recursive: true, force: true }); } catch (e) {
      if (i >= 50) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

const token = (uid: string, role = 'student') => jwt.sign({ uid, role, plan: 'free' }, SECRET, { expiresIn: '1h' });
const png = () => {
  const chunk = (t: string, d: Buffer) => {
    const body = Buffer.concat([Buffer.from(t), d]);
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE((zlib as any).crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc(4))), chunk('IEND', Buffer.alloc(0))]);
};

/** n ta savol; i-savolning to'g'ri javobi "togri<i>", o'rni har savolda boshqacha. */
const hemis = (n: number) => Array.from({ length: n }, (_, i) => {
  const opts = Array.from({ length: 4 }, (_, k) => (k === i % 4 ? `#togri${i}` : `xato${i}${'abcd'[k]}`));
  return `Savol raqami ${i}?\n` + opts.map((o) => `====\n${o}`).join('\n');
}).join('\n++++\n');

describe('M10 — F0 regressiyalari', () => {
  let s: Server;
  const A = 'u_owner', B = 'u_stranger', ADMIN = 'u_admin';

  async function api(method: string, url: string, opts: { as?: string; role?: string; body?: Json; form?: FormData } = {}) {
    const headers: Record<string, string> = {};
    if (opts.as) headers.Authorization = 'Bearer ' + token(opts.as, opts.role);
    if (opts.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(s.base + url, { method, headers, body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined) });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* JSON emas */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  const makeQuiz = async (n = 8) => (await api('POST', '/api/quizzes/from-text', { as: A, body: { text: hemis(n), title: 'Regressiya' } })).json.quiz.id as string;
  const startAttempt = async (body: Json, as = A) => (await api('POST', '/api/attempts', { as, body })).json;
  const rightAnswers = (questions: any[]) => questions.map((q) => q.options.findIndex((o: string) => o.startsWith('togri')));

  before(async () => {
    s = await start({ NODE_ENV: 'development', MANUAL_PAYMENT_CARD_NUMBER: '8600 1111 2222 3333', MANUAL_PAYMENT_CARD_HOLDER: 'TEST EGASI', PAYME_MERCHANT_ID: 'm1', PAYME_SECRET_KEY: 'haqiqiy_kalit' });
    const db = new DatabaseSync(path.join(s.dir, 'data', 'quizgen.db'));
    for (const id of [A, B, ADMIN]) db.prepare('INSERT OR IGNORE INTO users (id, first_name) VALUES (?, ?)').run(id, id);
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(ADMIN); // rol tokendan emas, bazadan tekshiriladi
    db.close();
  });
  after(() => stop(s));

  test('F0.1 — aralashtirilgan imtihonda hamma javob to\'g\'ri bo\'lsa, ball 100%', async () => {
    const quizId = await makeQuiz(8);
    const plain = await startAttempt({ quizId, mode: 'exam' });
    const mixed = await startAttempt({ quizId, mode: 'exam', shuffle: true });
    const shape = (a: any) => JSON.stringify(a.questions.map((q: any) => [q.question, q.options]));
    assert.notEqual(shape(mixed), shape(plain), 'shuffle: true server tomonida savol yoki variant tartibini o\'zgartirishi kerak');
    const r = await api('POST', `/api/attempts/${mixed.attempt.id}/finish`, { as: A, body: { answersGiven: rightAnswers(mixed.questions) } });
    assert.equal(r.json.attempt.score, 8);
    assert.equal(r.json.attempt.total, 8);
  });

  test('F0.2 — "Xatolarim" rejimi faqat o\'z savollari bo\'yicha baholanadi', async () => {
    const quizId = await makeQuiz(8);
    const first = await startAttempt({ quizId, mode: 'exam' });
    const answers = rightAnswers(first.questions);
    answers[5] = (answers[5] + 1) % 4;
    answers[7] = (answers[7] + 1) % 4;
    await api('POST', `/api/attempts/${first.attempt.id}/finish`, { as: A, body: { answersGiven: answers } });
    const db = new DatabaseSync(path.join(s.dir, 'data', 'quizgen.db'));
    db.prepare(`INSERT INTO subscriptions (id, user_id, plan_id, status, starts_at, expires_at) VALUES ('sub_m10', ?, 'pro', 'active', ?, ?)`).run(A, Date.now() - 1000, Date.now() + 864e5);
    db.close();
    const retry = await startAttempt({ quizId, mode: 'retry_wrong', retryWrongFromAttemptId: first.attempt.id });
    assert.equal(retry.questions.length, 2);
    const r = await api('POST', `/api/attempts/${retry.attempt.id}/finish`, { as: A, body: { answersGiven: rightAnswers(retry.questions) } });
    assert.equal(r.json.attempt.score, 2);
    assert.equal(r.json.attempt.total, 2);
  });

  test('F0.3 — imtihon tugamaguncha to\'g\'ri javob hech kimga berilmaydi', async () => {
    const { attempt } = await startAttempt({ quizId: await makeQuiz(4), mode: 'exam' });
    for (const as of [A, B, undefined]) {
      const r = await api('POST', `/api/attempts/${attempt.id}/answer`, { as, body: { questionIndex: 0, chosenOption: 1 } });
      assert.ok(!/correctAnswer|isCorrect/.test(r.text), `${as ?? 'mehmon'} uchun to'g'ri javob oshkor bo'ldi`);
    }
  });

  test('F0.4 — begona va mehmon birovning urinishini ko\'ra, o\'zgartira va yakunlay olmaydi', async () => {
    const { attempt } = await startAttempt({ quizId: await makeQuiz(4), mode: 'exam' });
    for (const as of [B, undefined]) {
      const calls: [string, string, Json?][] = [
        ['GET', `/api/attempts/${attempt.id}`],
        ['PUT', `/api/attempts/${attempt.id}/answers`, { answersGiven: [0, 0, 0, 0] }],
        ['POST', `/api/attempts/${attempt.id}/finish`, { answersGiven: [0, 0, 0, 0] }],
      ];
      for (const [m, u, body] of calls) {
        const r = await api(m, u, { as, body });
        assert.ok([401, 403, 404].includes(r.status), `${as ?? 'mehmon'}: ${m} ${u} -> ${r.status}`);
      }
    }
  });

  test('F0.5 — urinishni qayta yakunlash XP qo\'shmaydi va ballni o\'zgartirmaydi', async () => {
    const run = await startAttempt({ quizId: await makeQuiz(4), mode: 'exam' });
    const good = rightAnswers(run.questions);
    await api('POST', `/api/attempts/${run.attempt.id}/finish`, { as: A, body: { answersGiven: good } });
    const xp = () => { const db = new DatabaseSync(path.join(s.dir, 'data', 'quizgen.db')); const v = (db.prepare('SELECT xp FROM users WHERE id = ?').get(A) as any).xp; db.close(); return v; };
    const before = xp();
    for (let i = 0; i < 3; i++) await api('POST', `/api/attempts/${run.attempt.id}/finish`, { as: A, body: { answersGiven: [-1, -1, -1, -1] } });
    assert.equal(xp(), before);
    assert.equal((await api('GET', `/api/attempts/${run.attempt.id}`, { as: A })).json.attempt.score, 4);
  });

  test('F0.6 — chek yuklanadi, uni faqat egasi va admin ko\'radi', async () => {
    const order = (await api('POST', '/api/subscriptions/order', { as: A, body: { plan: 'start', paymentMethod: 'manual' } })).json.order;
    const form = new FormData();
    form.append('proof', new Blob([png()], { type: 'image/png' }), 'chek.png');
    const up = await api('POST', `/api/orders/${order.id}/proof`, { as: A, form });
    assert.equal(up.status, 200, up.text);
    const file = fs.readdirSync(path.join(s.dir, 'data', 'proofs'))[0];
    assert.ok(file, 'chek fayli saqlanmadi');
    assert.ok([401, 403, 404].includes((await api('GET', `/api/proofs/${file}`)).status), 'mehmon chekni ko\'ra oldi');
    assert.ok([401, 403, 404].includes((await api('GET', `/api/proofs/${file}`, { as: B })).status), 'begona chekni ko\'ra oldi');
    assert.equal((await api('GET', `/api/proofs/${file}`, { as: ADMIN, role: 'admin' })).status, 200);
  });

  test('F0.7 — admin obunani bekor qila oladi', async () => {
    const r = await api('POST', `/api/admin/users/${B}/cancel-subscription`, { as: ADMIN, role: 'admin', body: { reason: 'test' } });
    assert.equal(r.status, 200, r.text);
  });

  test('F0.8 — karta raqami .env.example dagi nom bilan o\'qiladi', async () => {
    const r = await api('GET', '/api/payments/config');
    assert.equal(r.json.manualConfig.cardNumber, '8600 1111 2222 3333');
  });

  test('F0.13 — Payme kaliti .env.example dagi nom (PAYME_SECRET_KEY) bilan o\'qiladi', async () => {
    assert.equal((await api('GET', '/api/payments/config')).json.payme, true);
    const call = (key: string) => fetch(s.base + '/api/payments/payme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('Paycom:' + key).toString('base64') },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'CheckTransaction', params: { id: 'yoq' } }),
    }).then((r) => r.json() as Promise<Json>);
    assert.equal((await call('payme_test_key')).error?.code, -32504);
    assert.notEqual((await call('haqiqiy_kalit')).error?.code, -32504);
  });

  test('F0.9 — kirishni kutish (polling) limitga urilmaydi', async () => {
    const code = (await api('POST', '/api/auth/telegram-code')).json.token;
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) seen.add((await api('GET', `/api/auth/check-login-code?token=${code}`)).status);
    assert.deepEqual([...seen], [200], '3 daqiqalik kutishda (120 so\'rov) 429 chiqmasligi kerak');
  });
});

describe('M10 — F0: saytdan Telegram orqali kirish', () => {
  test('F0.14 — ?start=login_… parametri Telegram chegarasiga (64 belgi) sig\'adi', async () => {
    const s = await start({ NODE_ENV: 'development' });
    try {
      const { botUrl } = (await (await fetch(s.base + '/api/auth/telegram-code', { method: 'POST' })).json()) as Json;
      const param = new URL(botUrl).searchParams.get('start') ?? '';
      assert.match(param, /^login_[A-Za-z0-9_-]+$/);
      assert.ok(param.length <= 64, `parametr ${param.length} belgi`);
      assert.ok(param.length >= 6 + 22, 'kamida 128 bit tasodifiylik kerak');
    } finally { stop(s); }
  });
});

describe('M10 — F0: sozlanmagan muhit', () => {
  test('F0.13 — kalit sozlanmagan bo\'lsa, to\'lov webhook\'i hech kimga obuna ochmaydi', async () => {
    const s = await start({ NODE_ENV: 'development' });
    try {
      const uid = 'u_free';
      const db = new DatabaseSync(path.join(s.dir, 'data', 'quizgen.db'));
      db.prepare('INSERT OR IGNORE INTO users (id, first_name) VALUES (?, ?)').run(uid, uid);
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token(uid) };
      const { order } = (await (await fetch(s.base + '/api/subscriptions/order', { method: 'POST', headers, body: JSON.stringify({ plan: 'master', paymentMethod: 'payme' }) })).json()) as Json;
      const rpc = (method: string, params: Json) => fetch(s.base + '/api/payments/payme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('Paycom:payme_test_key').toString('base64') },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      await rpc('CreateTransaction', { id: 'tx_m10', time: Date.now(), amount: order.amount * 100, account: { order_id: order.id } });
      await rpc('PerformTransaction', { id: 'tx_m10' });
      const row = db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id) as any;
      db.close();
      assert.notEqual(row.status, 'completed', 'kodda yozilgan standart kalit bilan obuna ochildi');
    } finally { stop(s); }
  });

  test('F0.8 — karta sozlanmagan bo\'lsa, qo\'lda to\'lov o\'chiq va soxta karta ko\'rinmaydi', async () => {
    const s = await start({ NODE_ENV: 'development' });
    try {
      const j = (await (await fetch(s.base + '/api/payments/config')).json()) as Json;
      assert.equal(j.manual, false);
      assert.ok(!/\d{4} \d{4} \d{4} \d{4}/.test(JSON.stringify(j)));
    } finally { stop(s); }
  });
});

const BUNDLE = path.join(ROOT, 'dist', 'server.js');
describe('M10 — F0: production (avval `npm run build`)', { skip: !fs.existsSync(BUNDLE) }, () => {
  let s: Server;
  before(async () => { s = await start({ NODE_ENV: 'production' }, BUNDLE); });
  after(() => stop(s));

  test('F0.10 — sahifalar 200, noma\'lum API darhol JSON 404', async () => {
    for (const p of ['/', '/library', '/pricing', '/q/abc']) {
      const r = await fetch(s.base + p);
      assert.equal(r.status, 200, p);
      assert.match(await r.text(), /<div id="root">/);
    }
    const r = await fetch(s.base + '/api/yoq', { signal: AbortSignal.timeout(3000) });
    assert.equal(r.status, 404);
    assert.match(r.headers.get('content-type') ?? '', /json/);
  });

  test('F0.11 — Telegram Web Mini App\'ni iframe ichida ocha oladi', async () => {
    const r = await fetch(s.base + '/api/config');
    assert.equal(r.headers.get('x-frame-options'), null);
    assert.match(r.headers.get('content-security-policy') ?? '', /frame-ancestors[^;]*https:\/\/web\.telegram\.org/);
  });

  test('F0.12 — productionda JWT kaliti bo\'lmasa server ishga tushmaydi', async () => {
    await assert.rejects(async () => { const x = await start({ NODE_ENV: 'production', JWT_SECRET: '' }, BUNDLE); stop(x); });
  });
});
