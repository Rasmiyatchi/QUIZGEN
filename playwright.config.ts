/**
 * Brauzerdagi to'liq oqim: production build, alohida vaqtinchalik baza, tashqi xizmatlarsiz. Avval `npm run build`.
 * E2E_DIST — boshqa joydagi build. Brauzer: kompyuterdagi Chrome (CI mashinasida ham bor).
 */
import { defineConfig, devices } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Bu fayl har bir ishchi jarayonda qayta o'qiladi: qiymatlar birinchi marta tanlanadi, qolganlari meros oladi
const env = process.env;
env.E2E_PORT ??= String(4700 + Math.floor(Math.random() * 200));
env.E2E_DATA_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-e2e-'));
env.E2E_JWT_SECRET ??= crypto.randomBytes(32).toString('hex');
const url = `http://localhost:${env.E2E_PORT}`;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'build/e2e-natija',
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  globalTeardown: './e2e/teardown.ts',
  use: { baseURL: url, channel: 'chrome', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'telefon', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
    { name: 'planshet', use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'kompyuter', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `node ${path.join(env.E2E_DIST || 'dist', 'server.js')}`,
    url: `${url}/api/config`,
    // .env dagi haqiqiy kalitlar ishlatilmaydi: bo'sh qiymat .env dagidan ustun turadi
    env: {
      NODE_ENV: 'production', PORT: env.E2E_PORT, APP_URL: url, DATA_DIR: env.E2E_DATA_DIR, ENABLE_DEMO_AUTH: 'false',
      JWT_SECRET: env.E2E_JWT_SECRET, JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
      TELEGRAM_BOT_TOKEN: '', GEMINI_API_KEY: '', ADMIN_TELEGRAM_IDS: '', PAYME_KEY: '', PAYME_SECRET_KEY: '', CLICK_SECRET_KEY: '',
    },
  },
});
