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

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startTestServer(extraEnv: Record<string, string> = {}): Promise<TestServer> {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-test-'));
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
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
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
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let json: any = null;
    try { json = await r.json(); } catch {}
    return { status: r.status, json };
  };
}
