/** v6/F7.5 qabuli: saytda token brauzer xotirasiga yozilmaydi, sessiya cookie bilan tiklanadi va chiqishda yo'qoladi. */
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { marker, sessionCookies, type Who } from './kirish.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

function person(name: string): Who {
  const uid = String(Date.now()) + Math.floor(Math.random() * 100_000);
  const db = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('INSERT INTO users (id, first_name) VALUES (?, ?)').run(uid, name);
  db.close();
  return { uid, name };
}
/** Sahifa skripti ko'ra oladigan hamma narsa: xotira va cookie */
const visible = (page: Page) => page.evaluate(() => ({ keys: Object.keys(localStorage), all: JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie }));
const cookies = async (page: Page) => (await page.context().cookies(`http://localhost:${process.env.E2E_PORT}/api/auth`)).map((c) => c.name).sort();
/** Sahifa yuborgan so'rovlar: yo'li va imzosi bor-yo'qligi */
function watch(page: Page) {
  const seen: { path: string; signed: boolean }[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) seen.push({ path: u.pathname, signed: Boolean(r.headers().authorization) }); });
  return seen;
}
const refreshes = (seen: { path: string }[]) => seen.filter((r) => r.path === '/api/auth/refresh').length;

test.beforeEach(({ page }) => page.route((u) => u.hostname !== 'localhost', (r) => r.abort()));

test("eski token o'chadi, sessiya cookie bilan davom etadi, chiqqach qaytib ochilmaydi", async ({ page }) => {
  const who = person('Aziza Karimova');
  await sessionCookies(page.context(), who);
  await page.goto('/');
  // Oldingi versiyada kirgan odam: token localStorage'da turibdi
  await page.evaluate((user) => { localStorage.setItem('quizgen_access_token', 'eyJeski.token.imzo'); localStorage.setItem('quizgen_user', user); }, marker(who));

  const seen = watch(page);
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Aziza Karimova' })).toBeVisible();
  let now = await visible(page);
  expect(now.keys).not.toContain('quizgen_access_token');
  expect(now.all).not.toMatch(/eyJ/);
  expect(refreshes(seen)).toBe(1);
  // Sahifa ochilishidagi so'rovlar sessiya tiklanishini kutadi: hech biri "mehmon" bo'lib ketmaydi
  expect(seen.filter((r) => r.path.startsWith('/api/me/') && !r.signed)).toEqual([]);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Aziza Karimova' })).toBeVisible();

  await page.getByRole('button', { name: 'Chiqish' }).last().click();
  await expect(page).toHaveURL(/\/(login.*)?$/);
  await expect.poll(() => cookies(page)).toEqual([]);
  now = await visible(page);
  expect(now.keys).not.toContain('quizgen_user');
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login/);
});

test('mehmon uchun sessiya so\'ralmaydi; eskirgan cookie bir marta tekshiriladi', async ({ page }) => {
  const seen = watch(page);
  await page.goto('/library');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(refreshes(seen)).toBe(0);

  await page.evaluate((user) => localStorage.setItem('quizgen_user', user), marker({ uid: '1' }));
  await page.goto('/library');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(async () => (await visible(page)).keys.includes('quizgen_user')).toBe(false);
  expect(refreshes(seen)).toBe(1);
});

test("server vaqtincha javob bermasa, kirgan odam chiqarib yuborilmaydi", async ({ page }) => {
  const who = person('Bekzod');
  await sessionCookies(page.context(), who);
  await page.goto('/');
  await page.evaluate((user) => localStorage.setItem('quizgen_user', user), marker(who));
  await page.route('**/api/auth/refresh', (r) => r.fulfill({ status: 502, body: 'qayta yonyapti' }));
  await page.goto('/library');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect((await visible(page)).keys).toContain('quizgen_user');
  await page.unroute('**/api/auth/refresh');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Bekzod' })).toBeVisible();
});

test("boshqa oynada boshqa hisobga kirilsa, eskirgan oyna o'sha hisobni ko'rsatadi", async ({ page }) => {
  const first = person('Birinchi'), second = person('Ikkinchi');
  await sessionCookies(page.context(), first);
  await page.goto('/');
  await page.evaluate((user) => localStorage.setItem('quizgen_user', user), marker(first));
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Birinchi' })).toBeVisible();
  await sessionCookies(page.context(), second);
  // Token eskirgandagi 401: yangilanish endi ikkinchi hisobniki
  let refused = false;
  await page.route('**/api/**', (r) => { if (refused || r.request().url().includes('/auth/')) return r.fallback(); refused = true; return r.fulfill({ status: 401, json: { error: 'eskirgan' } }); });
  await page.getByRole('link', { name: 'Kutubxona' }).first().click();
  await page.getByRole('link', { name: 'Profil' }).first().click();
  await expect(page.getByRole('heading', { name: 'Ikkinchi' })).toBeVisible();
});
