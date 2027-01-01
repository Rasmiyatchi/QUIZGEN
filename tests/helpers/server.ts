/**
 * Test yordamchisi: server.ts ni alohida jarayonda (vaqtinchalik DATA_DIR, tasodifiy port) ishga tushiradi.
 * Haqiqiy HTTP orqali xavfsizlik (IDOR, 402, 403) tekshiruvlari uchun.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

export interface TestServer {
  url: string;
  dataDir: string;
  stop: () => Promise<void>;
}

/** listen(0) Windows'da 1720 yoki 6000 kabi portni ham beradi, fetch esa ularni "bad port" deb rad etadi. Bunday portlar 10080 gacha */
async function freePort(): Promise<number> {
  for (let attempt = 0; ; attempt++) {
    const port = 20_000 + Math.floor(Math.random() * 29_000);
    const free = await new Promise<boolean>((resolve, reject) => {
      const srv = net.createServer();
      srv.on('error', (e) => (attempt < 50 ? resolve(false) : reject(e)));
      srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
    });
    if (free) return port;
  }
}

export async function startTestServer(extraEnv: Record<string, string> = {}): Promise<TestServer> {
  const port = await freePort();
  // run-tests har fayl uchun DATA_DIR beradi: server va test jarayoni bitta bazani ko'radi (adminLogin uchun)
  const sharedDir = process.env.DATA_DIR;
  const dataDir = sharedDir || fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-test-'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    APP_URL: `http://localhost:${port}`,
    DATA_DIR: dataDir,
    ENABLE_DEMO_AUTH: 'true',
    TELEGRAM_BOT_TOKEN: '',
    ADMIN_TELEGRAM_IDS: '999000111',
    ...extraEnv,
  };
  const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout?.on('data', (d) => (log += d));
  child.stderr?.on('data', (d) => (log += d));

  const url = `http://127.0.0.1:${port}`;
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    if (child.exitCode !== null) throw new Error(`Test server to'xtadi:\n${log}`);
    try {
      const r = await fetch(`${url}/api/config`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    url,
    dataDir,
    stop: async () => {
      child.kill();
      await new Promise((r) => setTimeout(r, 200));
      if (!sharedDir) try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

/** Demo kirish orqali foydalanuvchi + Bearer token oladi (faqat test/dev). */
export async function demoLogin(baseUrl: string): Promise<{ uid: string; token: string }> {
  const r = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
  const j: any = await r.json();
  return { uid: j.user.id, token: j.accessToken };
}

export function api(baseUrl: string, token?: string) {
  return async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`${baseUrl}${p}`, {
      method,
      headers: {
        ...(body !== undefined && method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined && method !== 'GET' ? JSON.stringify(body) : undefined,
    });
    let json: any = null;
    try { json = await r.json(); } catch {}
    return { status: r.status, json };
  };
}

export const TEST_ADMIN_ID = '999000111';

/**
 * Admin sessiyasi: haqiqiy brauzer-kirish oqimi (token + secret), "Tasdiqlash" bosilishi test jarayonida
 * bazaga to'g'ridan-to'g'ri yoziladi (bot o'rniga). Server ishga tushgandan KEYIN chaqiring.
 */
export async function adminLogin(baseUrl: string): Promise<{ uid: string; token: string }> {
  const { initDatabase, authorizeAuthToken } = await import('../../src/lib/db.ts');
  const r = await fetch(`${baseUrl}/api/auth/telegram-code`, { method: 'POST' });
  const { token, secret } = (await r.json()) as any;
  initDatabase();
  if (!authorizeAuthToken(token, { id: TEST_ADMIN_ID, first_name: 'Admin' })) throw new Error('authorize failed');
  const p = await fetch(`${baseUrl}/api/auth/check-login-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, secret }),
  });
  const j: any = await p.json();
  if (!j.accessToken) throw new Error('admin login failed: ' + JSON.stringify(j));
  return { uid: TEST_ADMIN_ID, token: j.accessToken };
}
