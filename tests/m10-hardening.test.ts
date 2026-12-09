/**
 * v4 / F0 — Production blokerlari: SPA berish, /api 404, trust proxy, backup (VACUUM INTO),
 * fail-fast DB, /api/health, upload limiti + worker parse navbati, graceful shutdown.
 */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

import { resolveDistPath, mountSpa } from '../src/lib/spa.ts';
import { parseTrustProxy } from '../src/lib/env.ts';
import { WorkerPool, PoolBusyError, PoolTimeoutError, PoolCrashError } from '../src/lib/worker-pool.ts';
import { extractTextFromFile, FileParseError, closeParsePool } from '../src/lib/file-parse.ts';
import { createShutdown } from '../src/lib/shutdown.ts';
import { createDatabaseBackup } from '../scripts/backup.ts';
import { startTestServer, demoLogin } from './helpers/server.ts';
import { buildDocx, p } from './helpers/docx.ts';

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), `quizgen-f0-${prefix}-`));

function listen(app: express.Express | http.RequestListener): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(app as http.RequestListener);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as any;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

after(() => closeParsePool());

// ------------------------------------------------------------------ F0.1
describe('F0.1 — production frontend (dist/)', () => {
  test('resolveDistPath: bundle ichida (__dirname = dist) va manbadan', () => {
    assert.equal(resolveDistPath(path.join('/app', 'dist')), path.join('/app', 'dist'));
    assert.equal(resolveDistPath('/app'), path.join('/app', 'dist'));
  });

  test("/, /library, /quiz/x HTML qaytaradi; server bundle'lari berilmaydi; yo'q asset 404", async () => {
    const dist = path.join(tmp('spa'), 'dist');
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dist, 'server.js'), 'const JWT = "SERVER_SOURCE";');
    fs.writeFileSync(path.join(dist, 'extract.worker.js'), 'WORKER_SOURCE');

    const app = express();
    app.use('/api', (_req, res) => res.status(404).json({ code: 'NOT_FOUND' }));
    mountSpa(app, resolveDistPath(dist));
    const { server, url } = await listen(app);
    try {
      for (const route of ['/', '/library', '/quiz/x']) {
        const r = await fetch(url + route);
        assert.equal(r.status, 200, route);
        assert.match(r.headers.get('content-type') || '', /text\/html/);
        assert.match(await r.text(), /id="root"/);
      }
      for (const leak of ['/server.js', '/extract.worker.js', '/SERVER.JS']) {
        const body = await (await fetch(url + leak)).text();
        assert.doesNotMatch(body, /SERVER_SOURCE|WORKER_SOURCE/, `${leak} sizib chiqdi`);
      }
      const asset = await fetch(url + '/assets/app-abc123.js');
      assert.equal(asset.status, 200);
      assert.match(asset.headers.get('cache-control') || '', /immutable/);
      assert.equal((await fetch(url + '/assets/yoq.js')).status, 404);
    } finally {
      server.close();
    }
  });
});

// ------------------------------------------------------------------ F0.2, F0.3, F0.6, F0.7 (HTTP)
describe('F0.2/F0.3/F0.6/F0.7 — haqiqiy server orqali', () => {
  test("noma'lum /api/* darhol JSON 404; /api/health; trust proxy; upload limiti", async () => {
    const srv = await startTestServer({ TRUST_PROXY: '1', MAX_UPLOAD_MB: '1' });
    try {
      // F0.2
      for (const method of ['GET', 'POST', 'DELETE']) {
        const t0 = Date.now();
        const r = await fetch(`${srv.url}/api/yoq`, { method, signal: AbortSignal.timeout(3000) });
        assert.equal(r.status, 404, method);
        assert.equal((await r.json()).code, 'NOT_FOUND');
        assert.ok(Date.now() - t0 < 2000);
      }

      // F0.6
      const h = await fetch(`${srv.url}/api/health`);
      assert.equal(h.status, 200);
      const hj: any = await h.json();
      assert.equal(hj.ok, true);
      assert.equal(hj.db, 'ok');
      assert.equal(typeof hj.uptime, 'number');
      assert.match(hj.version, /^\d+\.\d+\.\d+/);
      assert.ok(hj.memoryMB > 0);

      // F0.3 — har bir X-Forwarded-For IP o'z rate-limit hisobiga ega
      const remaining = async (ip: string) =>
        Number((await fetch(`${srv.url}/api/config`, { headers: { 'X-Forwarded-For': ip } })).headers.get('ratelimit-remaining'));
      const a1 = await remaining('203.0.113.1');
      const a2 = await remaining('203.0.113.1');
      const b1 = await remaining('203.0.113.2');
      assert.equal(a2, a1 - 1);
      assert.equal(b1, a1, 'ikkinchi IP alohida hisobga ega bo\'lishi kerak');

      // F0.7 — MAX_UPLOAD_MB dan katta fayl: 413 va o'zbekcha xabar
      const { token } = await demoLogin(srv.url);
      const upload = (buf: Buffer, name: string) => {
        const fd = new FormData();
        fd.append('file', new Blob([buf]), name);
        return fetch(`${srv.url}/api/drafts/file`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      };
      const big = await upload(Buffer.alloc(1.5 * 1024 * 1024, 'a'), 'katta.txt');
      assert.equal(big.status, 413);
      const bj: any = await big.json();
      assert.equal(bj.code, 'FILE_TOO_LARGE');
      assert.match(bj.error, /1 MB/);

      // Kichik fayl worker orqali muvaffaqiyatli tahlil qilinadi
      const ok = await upload(Buffer.from('1. Poytaxt?\nA) Toshkent\nB) Samarqand\nJavob: A\n\n2. 2+2?\nA) 3\nB) 4\nJavob: B\n', 'utf8'), 'test.txt');
      assert.equal(ok.status, 200);
      assert.equal(((await ok.json()) as any).questions.length, 2);
    } finally {
      await srv.stop();
    }
  });

  test("TRUST_PROXY=0: X-Forwarded-For e'tiborga olinmaydi (soxta IP bilan limitni aylanib bo'lmaydi)", async () => {
    const srv = await startTestServer({ TRUST_PROXY: '0' });
    try {
      const remaining = async (ip: string) =>
        Number((await fetch(`${srv.url}/api/config`, { headers: { 'X-Forwarded-For': ip } })).headers.get('ratelimit-remaining'));
      const a = await remaining('203.0.113.1');
      const b = await remaining('203.0.113.2');
      assert.equal(b, a - 1);
    } finally {
      await srv.stop();
    }
  });

  test('parseTrustProxy', () => {
    assert.equal(parseTrustProxy('1'), 1);
    assert.equal(parseTrustProxy('2'), 2);
    assert.equal(parseTrustProxy('true'), true);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('loopback'), 'loopback');
  });
});

// ------------------------------------------------------------------ F0.4
describe('F0.4 — backup (VACUUM INTO)', () => {
  test("WAL'dagi commit qilingan ma'lumot nusxaga kiradi, nusxa mustaqil va yaxlit", () => {
    const dir = tmp('backup');
    const dbPath = path.join(dir, 'quizgen.db');
    const live = new DatabaseSync(dbPath);
    try {
      live.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
      live.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
      const ins = live.prepare('INSERT INTO t (v) VALUES (?)');
      for (let i = 0; i < 500; i++) ins.run(`qator-${i}`);
      assert.ok(fs.statSync(`${dbPath}-wal`).size > 0, "ma'lumot hali WAL faylida bo'lishi kerak");

      // Ulanish ochiq (server ishlab turgandek) holatda zaxira
      const res = createDatabaseBackup(dbPath, path.join(dir, 'backups'), 14);
      assert.equal(res.success, true, res.message);
      assert.equal(res.integrityOk, true);
      assert.ok(res.backupFile && fs.existsSync(res.backupFile));
      assert.ok(!fs.existsSync(`${res.backupFile}-wal`), "nusxa uchun -wal kerak emas");

      const copy = new DatabaseSync(res.backupFile!, { readOnly: true });
      try {
        assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM t').get() as any).n, 500);
        assert.equal((copy.prepare('PRAGMA journal_mode').get() as any).journal_mode, 'delete');
      } finally {
        copy.close();
      }
    } finally {
      live.close();
    }
  });

  test("eski zaxiralar retention bo'yicha o'chiriladi; baza yo'q bo'lsa xato", () => {
    const dir = tmp('retention');
    const dbPath = path.join(dir, 'quizgen.db');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE t (x)');
    db.close();
    const bdir = path.join(dir, 'backups');
    fs.mkdirSync(bdir);
    const old = path.join(bdir, 'quizgen_backup_2020-01-01T00-00-00-000Z.db');
    fs.writeFileSync(old, 'x');
    const longAgo = new Date(Date.now() - 30 * 86400_000);
    fs.utimesSync(old, longAgo, longAgo);

    const res = createDatabaseBackup(dbPath, bdir, 14);
    assert.equal(res.success, true, res.message);
    assert.ok(!fs.existsSync(old));
    assert.equal(createDatabaseBackup(path.join(dir, 'yoq.db'), bdir).success, false);
  });
});

// ------------------------------------------------------------------ F0.5
describe('F0.5 — baza ochilmasa fail-fast', () => {
  test("DATA_DIR ishlatib bo'lmaydigan yo'l bo'lsa server darhol xato kodi bilan chiqadi", async () => {
    const dir = tmp('failfast');
    const notADir = path.join(dir, 'fayl');
    fs.writeFileSync(notADir, 'bu papka emas');
    const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      env: { ...process.env, NODE_ENV: 'test', PORT: '39871', DATA_DIR: notADir, TELEGRAM_BOT_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const code = await new Promise<number | null>((resolve) => {
      const t = setTimeout(() => { child.kill(); resolve(null); }, 30_000);
      child.on('exit', (c) => { clearTimeout(t); resolve(c); });
    });
    assert.notEqual(code, null, 'server osilib qoldi (fail-fast emas)');
    assert.notEqual(code, 0);
    assert.match(out, /Server ishga tushmadi/);
    assert.doesNotMatch(out, /Server running/);
  });
});

// ------------------------------------------------------------------ F0.7 (worker pool)
const ECHO_WORKER = `
const { parentPort } = require('node:worker_threads');
parentPort.on('message', async ({ id, payload }) => {
  if (payload.op === 'sleep') await new Promise((r) => setTimeout(r, payload.ms));
  if (payload.op === 'spin') { for (;;) {} }
  if (payload.op === 'crash') process.exit(3);
  if (payload.op === 'throw') return parentPort.postMessage({ id, error: 'boom' });
  parentPort.postMessage({ id, result: payload.value });
});`;

describe("F0.7 — worker navbati, timeout, fayl parse'i", () => {
  test("bir vaqtda `size` tadan ko'p emas, navbat to'lsa PoolBusyError", async () => {
    const pool = new WorkerPool({ script: ECHO_WORKER, eval: true, size: 1, maxQueue: 1, timeoutMs: 5000 });
    try {
      const first = pool.run({ op: 'sleep', ms: 300, value: 1 });
      const second = pool.run({ value: 2 });
      assert.deepEqual(pool.stats(), { busy: 1, queued: 1, workers: 1 });
      await assert.rejects(pool.run({ value: 3 }), PoolBusyError);
      assert.deepEqual(await Promise.all([first, second]), [1, 2]);
      await assert.rejects(pool.run({ op: 'throw' }), /boom/);
    } finally {
      await pool.close();
    }
  });

  test("timeout: band worker o'ldiriladi, keyingi vazifa yangi worker'da ishlaydi; crash ham tutiladi", async () => {
    const pool = new WorkerPool({ script: ECHO_WORKER, eval: true, size: 1, maxQueue: 2, timeoutMs: 300 });
    try {
      const t0 = Date.now();
      const spin = pool.run({ op: 'spin' });
      const after = pool.run({ value: 'keyingi' });
      await assert.rejects(spin, PoolTimeoutError);
      assert.ok(Date.now() - t0 < 2000);
      assert.equal(await after, 'keyingi');
      await assert.rejects(pool.run({ op: 'crash' }), PoolCrashError);
      assert.equal(await pool.run({ value: 'tirik' }), 'tirik');
    } finally {
      await pool.close();
    }
  });

  test('extractTextFromFile: txt va docx worker ichida; yaroqsiz fayl 400', async () => {
    assert.equal(await extractTextFromFile(Buffer.from('  Salom dunyo  ', 'utf8'), 'a.txt'), 'Salom dunyo');
    const docx = await buildDocx(p('Birinchi savol matni?') + p('A) javob bir') + p('B) javob ikki'));
    assert.match(await extractTextFromFile(docx, 'b.docx'), /Birinchi savol matni\?/);
    await assert.rejects(extractTextFromFile(Buffer.from('not a pdf'), 'c.pdf'), (e: any) => e instanceof FileParseError && e.status === 400);
    await assert.rejects(extractTextFromFile(Buffer.from('x'), 'd.exe'), (e: any) => e instanceof FileParseError && e.status === 400);
  });
});

// ------------------------------------------------------------------ F0.8
describe('F0.8 — graceful shutdown', () => {
  test("jarayondagi so'rov tugaydi, bosqichlar tartib bilan, exit(0)", async () => {
    const order: string[] = [];
    const { server, url } = await listen((req, res) => {
      setTimeout(() => res.end('tayyor'), 300);
    });
    const exitCodes: number[] = [];
    const shutdown = createShutdown({
      server,
      timeoutMs: 5000,
      before: [{ name: 'bot', run: () => { order.push('bot'); } }],
      after: [
        { name: 'pool', run: async () => { order.push('pool'); throw new Error("xato bo'lsa ham davom etadi"); } },
        { name: 'db', run: () => { order.push('db'); } },
      ],
      exit: (c) => exitCodes.push(c),
      log: () => {},
    });

    const inflight = fetch(url + '/sekin');
    await new Promise((r) => setTimeout(r, 50));
    const done = shutdown('SIGTERM');
    assert.equal(shutdown('SIGTERM'), done, 'qayta chaqiruv bir xil jarayon');
    const r = await inflight;
    assert.equal(await r.text(), 'tayyor');
    await done;
    assert.deepEqual(order, ['bot', 'pool', 'db']);
    assert.deepEqual(exitCodes, [0]);
    await assert.rejects(fetch(url + '/yangi'), 'yopilgan server yangi ulanish qabul qilmaydi');
  });

  test("timeout ichida tugamasa exit(1)", async () => {
    const exitCodes: number[] = [];
    const shutdown = createShutdown({
      server: null,
      timeoutMs: 100,
      before: [{ name: 'osilgan', run: () => new Promise((r) => setTimeout(r, 400)) }],
      exit: (c) => exitCodes.push(c),
      log: () => {},
    });
    await shutdown('SIGTERM');
    assert.equal(exitCodes[0], 1);
  });
});
