/**
 * Brauzerdagi to'liq oqim: production build, alohida vaqtinchalik baza, tashqi xizmatlarsiz. Avval `npm run build`.
 * E2E_DIST — boshqa joydagi build. Brauzer: kompyuterdagi Chrome (CI mashinasida ham bor).
 *
 * mini-app: ?tma=mock faqat dev serverda bor, shuning uchun u alohida server va alohida bazada yuradi.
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
env.E2E_JWT_REFRESH_SECRET ??= crypto.randomBytes(32).toString('hex');
const url = `http://localhost:${env.E2E_PORT}`;
const tmaPort = String(Number(env.E2E_PORT) + 200);
const tmaUrl = `http://localhost:${tmaPort}`;
env.E2E_BOT_TOKEN ??= `1234567890:${crypto.randomBytes(18).toString('hex')}`;

// .env dagi haqiqiy kalitlar ishlatilmaydi: bo'sh qiymat .env dagidan ustun turadi
const server = {
  ENABLE_DEMO_AUTH: 'false', JWT_SECRET: env.E2E_JWT_SECRET, JWT_REFRESH_SECRET: env.E2E_JWT_REFRESH_SECRET,
  TELEGRAM_BOT_TOKEN: '', GEMINI_API_KEY: '', ADMIN_TELEGRAM_IDS: '', PAYME_KEY: '', PAYME_SECRET_KEY: '', CLICK_SECRET_KEY: '',
};
const phone = { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } };

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'build/e2e-natija',
  timeout: 60_000,
  // Sovuq server (CI) birinchi so'rovga 4 soniyadan ko'proq javob berishi mumkin, 5 soniyalik odatiy kutish yetmaydi
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 2,
  // CI'da yiqilgan testning sababi GitHub sahifasining o'zida ko'rinsin
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  globalTeardown: './e2e/teardown.ts',
  use: { baseURL: url, channel: 'chrome', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'telefon', testIgnore: /mini-app/, use: phone },
    { name: 'planshet', testIgnore: /mini-app/, use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'kompyuter', testIgnore: /mini-app/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mini-app', testMatch: /mini-app/, use: { ...phone, baseURL: tmaUrl } },
  ],
  webServer: [
    {
      command: `node ${path.join(env.E2E_DIST || 'dist', 'server.js')}`,
      url: `${url}/api/config`,
      env: { ...server, NODE_ENV: 'production', PORT: env.E2E_PORT, APP_URL: url, DATA_DIR: env.E2E_DATA_DIR },
    },
    {
      command: 'node --import tsx --import ./e2e/telegramsiz.mjs server.ts',
      url: `${tmaUrl}/api/config`,
      env: {
        ...server, NODE_ENV: 'development', DISABLE_HMR: 'true', PORT: tmaPort, APP_URL: tmaUrl, DATA_DIR: path.join(env.E2E_DATA_DIR, 'mini-app'),
        TELEGRAM_BOT_TOKEN: env.E2E_BOT_TOKEN, TELEGRAM_MODE: 'webhook', TELEGRAM_WEBHOOK_SECRET: crypto.randomBytes(16).toString('hex'),
        CLICK_SERVICE_ID: '1', CLICK_MERCHANT_ID: '1', CLICK_SECRET_KEY: crypto.randomBytes(16).toString('hex'),
      },
    },
  ],
});
