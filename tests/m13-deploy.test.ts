/**
 * M13 — v5 F3: serverga chiqarish. Zaxira haqiqiy bazada sinaladi, Telegram so'rovlari tutib olinadi.
 * deploy/ skriptlarining o'zi Ubuntu 24.04 da qo'lda sinalgan (DEC-023), bu yerda muhim sozlamalar yo'qolib qolmasligi tekshiriladi.
 */
import './helpers/private-db.ts';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { nightlyBackup } from '../scripts/nightly-backup.ts';
import { mountSpa } from '../src/lib/spa.ts';
import { parseEnv } from '../src/lib/env.ts';

const read = (p: string) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `quizgen-${name}-`));
const DAY = 86_400_000;

describe('F3 — tungi zaxira', () => {
  const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
  const realFetch = globalThis.fetch;
  type Call = { method: string; chat: string; text: string; name?: string; bytes?: Buffer };
  let calls: Call[] = [];
  let reply: (n: number, method: string) => any = () => ({ ok: true });
  let dataDir = '';

  before(() => {
    globalThis.fetch = (async (url: any, init: any) => {
      const method = String(url).split('/').pop()!;
      if (init.body instanceof FormData) {
        const doc = init.body.get('document') as File;
        calls.push({ method, chat: String(init.body.get('chat_id')), text: String(init.body.get('caption')), name: doc.name, bytes: Buffer.from(await doc.arrayBuffer()) });
      } else {
        const b = JSON.parse(init.body);
        calls.push({ method, chat: String(b.chat_id), text: b.text });
      }
      return new Response(JSON.stringify(reply(calls.length, method)));
    }) as any;
  });
  after(() => { globalThis.fetch = realFetch; });
  beforeEach(() => {
    calls = [];
    reply = () => ({ ok: true });
    dataDir = tmp('nightly');
    const db = new DatabaseSync(path.join(dataDir, 'quizgen.db'));
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    const ins = db.prepare('INSERT INTO t (v) VALUES (?)');
    for (let i = 0; i < 300; i++) ins.run(`savol ${i} ${Math.random()}`);
    db.close();
  });
  const opts = (extra = {}) => ({ dataDir, botToken: TOKEN, chatId: '-1001234567890', adminIds: ['777'], retryMs: 0, lowDiskBytes: 0, ...extra });
  const rowsIn = (gz: Buffer) => {
    const file = path.join(dataDir, 'tiklangan.db');
    fs.writeFileSync(file, gunzipSync(gz));
    const db = new DatabaseSync(file, { readOnly: true });
    try { return (db.prepare('SELECT COUNT(*) AS n FROM t').get() as any).n; } finally { db.close(); }
  };
  const backups = () => fs.readdirSync(path.join(dataDir, 'backups')).sort();

  test('nusxa siqiladi, kanalga boradi va undan baza tiklanadi', async () => {
    const r = await nightlyBackup(opts());
    assert.deepEqual([r.ok, r.sent], [true, true], r.message);
    assert.deepEqual(backups(), [path.basename(r.file!)], 'faqat bitta .db.gz qoladi');
    assert.match(r.file!, /quizgen_backup_.+\.db\.gz$/);
    assert.equal(calls.length, 1);
    assert.deepEqual([calls[0].method, calls[0].chat, calls[0].name], ['sendDocument', '-1001234567890', path.basename(r.file!)]);
    assert.equal(rowsIn(calls[0].bytes!), 300);
  });

  test("50 MB dan katta nusxa bo'laklab ketadi, birlashtirilsa butun", async () => {
    const r = await nightlyBackup(opts({ partBytes: 3000 }));
    assert.ok(r.ok && calls.length > 1);
    assert.ok(calls.every((c) => c.bytes!.length <= 3000));
    assert.match(calls[0].name!, /\.db\.gz\.01$/);
    assert.match(calls[0].text, new RegExp(`1/${calls.length}-bo'lak`));
    assert.equal(rowsIn(Buffer.concat(calls.map((c) => c.bytes!))), 300);
  });

  test("14 kundan eski nusxalar o'chadi, yangisi va begona fayl qoladi", async () => {
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir);
    const put = (name: string, days: number) => { const p = path.join(dir, name); fs.writeFileSync(p, 'x'); const t = new Date(Date.now() - days * DAY); fs.utimesSync(p, t, t); };
    put('quizgen_backup_eski.db.gz', 15);
    put('quizgen_backup_yaqin.db.gz', 13);
    put('qolda-saqlangan.db.gz', 90);
    const r = await nightlyBackup(opts());
    assert.deepEqual(backups(), ['qolda-saqlangan.db.gz', path.basename(r.file!), 'quizgen_backup_yaqin.db.gz'].sort());
  });

  test("zaxira olinmasa eskilari o'chmaydi va adminga xabar boradi", async () => {
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir);
    const old = path.join(dir, 'quizgen_backup_eski.db.gz');
    fs.writeFileSync(old, 'x');
    fs.utimesSync(old, new Date(0), new Date(0));
    fs.writeFileSync(path.join(dataDir, 'quizgen.db'), 'bu baza emas');
    const r = await nightlyBackup(opts());
    assert.equal(r.ok, false);
    assert.deepEqual(backups(), ['quizgen_backup_eski.db.gz']);
    assert.deepEqual([calls.length, calls[0].method, calls[0].chat], [1, 'sendMessage', '777']);
    assert.match(calls[0].text, /Zaxira olinmadi/);
  });

  test("kanalga yuborilmasa nusxa serverda qoladi, admin xabar oladi, token chiqmaydi", async () => {
    reply = (_n, method) => (method === 'sendDocument' ? { ok: false, error_code: 403, description: 'bot is not a member of the channel chat' } : { ok: true });
    const r = await nightlyBackup(opts());
    assert.deepEqual([r.ok, r.sent, fs.existsSync(r.file!)], [false, false, true]);
    assert.deepEqual(calls.map((c) => c.method), ['sendDocument', 'sendMessage'], 'huquq xatosida qayta urinilmaydi');
    assert.match(calls[1].text, /kanalga yuborilmadi: 403/);
    assert.ok(!r.message.includes(TOKEN) && !calls[1].text.includes(TOKEN));
  });

  test("vaqtinchalik xatoda qayta uriniladi", async () => {
    reply = (n) => (n < 3 ? { ok: false, error_code: n === 1 ? 429 : 502, description: 'x', parameters: { retry_after: 1 } } : { ok: true });
    const r = await nightlyBackup(opts());
    assert.deepEqual([r.ok, calls.length], [true, 3]);
  });

  test("diskda joy kam bo'lsa admin xabar oladi, zaxira baribir ketadi", async () => {
    const r = await nightlyBackup(opts({ lowDiskBytes: Infinity }));
    assert.deepEqual([r.sent, calls.map((c) => c.method)], [true, ['sendMessage', 'sendDocument']]);
    assert.match(calls[0].text, /joy qoldi/);
  });

  test("--local va kanalsiz rejimda Telegram'ga chiqilmaydi", async () => {
    assert.deepEqual([(await nightlyBackup(opts({ local: true }))).ok, calls.length], [true, 0]);
    const r = await nightlyBackup(opts({ chatId: undefined }));
    assert.deepEqual([r.ok, r.sent, calls.length], [true, false, 0]);
    assert.match(r.message, /faqat shu serverda/);
  });

  // v6/F2, F7.1 — rasm va cheklar haftada bir marta
  const put = (name: string, size: number, minutesAgo = 60) => {
    const file = path.join(dataDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const bytes = randomBytes(size);
    fs.writeFileSync(file, bytes);
    const t = new Date(Date.now() - minutesAgo * 60_000);
    fs.utimesSync(file, t, t);
    return bytes;
  };
  const archives = () => calls.filter((c) => c.name?.endsWith('.tar'));
  /** Kanaldan olingan arxivlar yangi serverda ochiladi: RUNBOOK dagi buyruqning o'zi */
  const restored = (list: Call[]) => {
    const dir = tmp('tiklash');
    for (const c of list) {
      fs.writeFileSync(path.join(dir, c.name!), c.bytes!);
      execFileSync('tar', ['-xf', c.name!], { cwd: dir });
      fs.rmSync(path.join(dir, c.name!));
    }
    const files = Object.fromEntries((fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dir, f)).isFile())
      .map((f) => [f.replaceAll('\\', '/'), fs.readFileSync(path.join(dir, f))]));
    fs.rmSync(dir, { recursive: true, force: true });
    return files;
  };
  const nextWeek = () => { const t = new Date(Date.now() - 7 * DAY); fs.utimesSync(path.join(dataDir, 'backups', 'yuborilgan-fayllar.vaqti'), t, t); calls = []; };

  test('rasm va cheklar haftada bir marta, faqat yangilari ketadi va arxivdan tiklanadi', async () => {
    const files: Record<string, Buffer> = {};
    for (const n of ['media/a1.png', 'media/a2.jpg', 'media/a3.webp', 'proofs/c1.jpg', 'proofs/c2.png']) files[n] = put(n, 9000);
    put('media/new/chala.png', 500);
    put('media/yozilmoqda.png.tmp', 500);
    put('proofs/hozirgina.jpg', 500, 0);
    const r = await nightlyBackup(opts({ partBytes: 31_000 }));
    assert.deepEqual([r.ok, calls[0].name], [true, path.basename(r.file!)], 'avval baza ketadi');
    assert.match(r.message, /5 ta yangi fayl/);
    assert.ok(archives().length > 1 && archives().every((c) => c.bytes!.length <= 31_000), "har arxiv o'zi butun va chegaraga sig'adi");
    assert.deepEqual(restored(archives()), files);
    assert.deepEqual(backups().filter((f) => /\.tar/.test(f)), [], 'arxiv serverda qolmaydi');

    calls = [];
    await nightlyBackup(opts());
    assert.equal(archives().length, 0, 'shu haftada ikkinchi marta emas');

    nextWeek();
    fs.utimesSync(path.join(dataDir, 'proofs/hozirgina.jpg'), new Date(0), new Date(0));
    await nightlyBackup(opts());
    assert.deepEqual(Object.keys(restored(archives())), ['proofs/hozirgina.jpg'], 'oldin yozilayotgan chek endi ketadi');
    nextWeek();
    const late = put('media/b1.gif', 700);
    fs.rmSync(path.join(dataDir, 'media/a1.png'));
    await nightlyBackup(opts());
    assert.deepEqual(restored(archives()), { 'media/b1.gif': late });
    assert.ok(!fs.readFileSync(path.join(dataDir, 'backups', 'yuborilgan-fayllar.txt'), 'utf8').includes('a1.png'));
  });

  test("rasmlar yo'lda uzilsa, ertasi kuni qolgani ketadi", async () => {
    const names = ['media/a1.png', 'media/a2.png', 'media/a3.png'];
    for (const n of names) put(n, 9000);
    let refuse = true;
    reply = (n) => (refuse && n === 3 ? { ok: false, error_code: 400, description: 'chat not found' } : { ok: true });
    const small = { partBytes: 21_000 };
    const r = await nightlyBackup(opts(small));
    assert.deepEqual([r.ok, r.sent], [false, true]);
    assert.deepEqual([calls.at(-1)!.method, calls.at(-1)!.chat], ['sendMessage', '777']);
    assert.match(calls.at(-1)!.text, /Baza zaxirasi kanalga yuborildi .+ rasm va cheklar esa yuborilmadi/);
    const first = Object.keys(restored([archives()[0]]));
    refuse = false;
    calls = [];
    assert.equal((await nightlyBackup(opts(small))).ok, true);
    assert.deepEqual([...first, ...Object.keys(restored(archives()))].sort(), names);
  });

  test("juda ko'p rasm bir necha kechaga bo'linadi", async () => {
    for (let i = 0; i < 5; i++) put(`media/a${i}.png`, 9000);
    const few = { partBytes: 21_000, archivesPerNight: 2 };
    const counts: number[] = [];
    for (let night = 0; night < 4; night++) { calls = []; await nightlyBackup(opts(few)); counts.push(archives().length); }
    assert.deepEqual(counts, [2, 2, 1, 0]);
  });

  test("BACKUP_CHAT_ID: bo'sh yoki raqam bo'ladi", () => {
    assert.equal(parseEnv({ NODE_ENV: 'test', BACKUP_CHAT_ID: '-1001234567890' }).BACKUP_CHAT_ID, '-1001234567890');
    assert.equal(parseEnv({ NODE_ENV: 'test', BACKUP_CHAT_ID: '' }).BACKUP_CHAT_ID, undefined);
    assert.throws(() => parseEnv({ NODE_ENV: 'test', BACKUP_CHAT_ID: 'kanal' }), /BACKUP_CHAT_ID/);
  });
});

describe('F3 — server kodi tashqariga chiqmaydi', () => {
  test("dist/ dagi server fayllari kodlangan manzil bilan ham berilmaydi", async () => {
    const dist = path.join(tmp('spa'), 'dist');
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'index.html'), '<html><head><title>x</title></head><body>SAHIFA</body></html>');
    fs.writeFileSync(path.join(dist, 'assets', 'app-1.js'), 'SAYT_KODI');
    for (const f of ['server.js', 'extract.worker.js', 'nightly-backup.js']) fs.writeFileSync(path.join(dist, f), 'SERVER_KODI');
    const app = express();
    mountSpa(app, dist);
    const srv = app.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    // fetch manzilni o'zi soddalashtiradi, shuning uchun http.get: yozilganidek ketadi
    const get = (p: string) => new Promise<{ status: number; body: string }>((ok, no) => http.get({ host: '127.0.0.1', port: (srv.address() as any).port, path: p }, (r) => {
      let body = ''; r.on('data', (d) => (body += d)); r.on('end', () => ok({ status: r.statusCode!, body }));
    }).on('error', no));
    try {
      for (const p of ['/server.js', '/SERVER.JS', '/server%2ejs', '//server.js', '/%73erver.js', '/x/../server.js', '/x/%2e%2e/server.js', '/%5cserver.js', '/%2fserver.js', '/./server.js',
        '/nightly-backup.js', '/extract%2eworker.js', '/assets/../server.js', '/assets/%2e%2e/server.js']) {
        assert.doesNotMatch((await get(p)).body, /SERVER_KODI/, p);
      }
      assert.equal((await get('/assets/app-1.js')).body, 'SAYT_KODI');
      assert.match((await get('/library')).body, /SAHIFA/);
      assert.ok((await get('/%zz.js')).status < 500);
    } finally {
      srv.close();
    }
  });
});

describe('F3 — deploy fayllari', () => {
  test('quizgen.service: alohida foydalanuvchi, qayta yonish, xotira chegarasi', () => {
    const s = read('deploy/quizgen.service');
    for (const line of ['User=quizgen', 'Restart=always', 'MemoryMax=600M', 'Environment=NODE_OPTIONS=--max-old-space-size=384', 'NoNewPrivileges=true', 'ProtectSystem=strict']) assert.ok(s.includes(`\n${line}\n`), line);
  });

  test('nginx: HTTPS, HTTP/2, gzip, kesh, hajm chegarasi, haqiqiy IP', () => {
    const s = read('deploy/nginx.conf');
    for (const re of [/listen 443 ssl http2;/, /return 301 https:/, /gzip on;/, /max-age=31536000, immutable/, /client_max_body_size __BODY_MB__m;/, /proxy_set_header X-Forwarded-For \$remote_addr;/]) assert.match(s, re);
    assert.match(read('deploy/setup.sh'), /__BODY_MB__\/\$\(\(MAX_MB \+ 1\)\)/, 'MAX_UPLOAD_MB + 1');
    // O'z error_page'i bor blok yuqoridagisini meros qilmaydi: 413 shu blokda yozilmasa, HTML javob ketadi
    const proxy = s.match(/ {4}location \/ \{\n {8}proxy_pass[^}]*\}/)?.[0] ?? '';
    for (const line of ['error_page 502 504 = $quizgen_updating;', 'error_page 413 @too_large;']) assert.ok(proxy.includes(line), line);
  });

  test("setup.sh: Node 22, ufw portlari, fail2ban, 2 GB swap; bor .env ustidan yozilmaydi", () => {
    const s = read('deploy/setup.sh');
    for (const re of [/node_22\.x/, /certbot/, /for p in .*ufw allow/, /ufw allow 80\/tcp/, /ufw allow 443\/tcp/, /fallocate -l 2G/, /logrotate/, /if \[ ! -f "\$ENV_FILE" \]/]) assert.match(s, re);
  });

  test("timer har kecha ishlaydi va qurilgan zaxira skriptini chaqiradi", () => {
    assert.match(read('deploy/quizgen-backup.timer'), /OnCalendar=\*-\*-\* 03:30:00 Asia\/Tashkent/);
    assert.match(read('deploy/quizgen-backup.service'), /node dist\/nightly-backup\.js/);
    assert.match(JSON.parse(read('package.json')).scripts.build, /scripts\/nightly-backup\.ts/);
  });

  test("CI: lint, build, hajm, testlar; chiqarish faqat ulardan keyin", () => {
    const ci = read('.github/workflows/ci.yml');
    const order = ['npm run lint', 'npm run build', 'npm run size', 'tests/*.test.ts'].map((x) => ci.indexOf(x));
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), String(order));
    const d = read('.github/workflows/deploy.yml');
    assert.match(d, /needs: check/);
    assert.match(d, /StrictHostKeyChecking=yes/);
    assert.doesNotMatch(d, /^ {2}(pull_request|schedule):/m);
  });

  test("quizgen-release: zaxira, tekshiruv, o'zi qaytish; log va .env chiqarilmaydi", () => {
    const s = read('deploy/quizgen-release.sh');
    const order = ['npm ci --omit=dev --ignore-scripts', 'nightly-backup.js --local', 'if switch_to "$name"', 'point current "$old"'].map((x) => s.indexOf(x));
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), String(order));
    // systemctl restart NRestarts'ni nolga tushirmaydi: farqi olinmasa, qaytarilgan sog'lom versiya ham "yiqilgan" bo'lib chiqadi
    assert.ok(s.includes('$(($(restarts) - before)) -lt 3'));
    for (const line of s.split('\n')) if (/^\s*(journalctl|cat)\b/.test(line)) assert.fail(line);
  });

  test("productionga qurish vositalari o'rnatilmaydi", () => {
    const { dependencies } = JSON.parse(read('package.json'));
    assert.deepEqual(Object.keys(dependencies).filter((n) => /vite|esbuild|typescript|tsx|playwright/.test(n)), []);
    assert.doesNotMatch(read('server.ts'), /^import .* from 'vite'/m);
    const lock = JSON.parse(read('package-lock.json')).packages;
    assert.ok(lock['node_modules/vite'].dev, 'vite faqat dev');
    // .env dagi NODE_ENV=development build'ga o'tmasin (bundle 156 KB o'rniga 231 KB bo'lgan edi)
    assert.match(read('vite.config.ts'), /^ {2}envDir: false,/m);
  });

  test("serverga boradigan fayllar LF bilan saqlanadi (CRLF bash'ni buzadi)", () => {
    assert.match(read('.gitattributes'), /\/deploy\/\*\* text eol=lf/);
    for (const f of fs.readdirSync('deploy')) assert.ok(!fs.readFileSync(path.join('deploy', f)).includes('\r\n'), f);
  });
});
