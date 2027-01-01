/**
 * v6/F9.3 qabuli: obuna so'ralganda yuborilgan fayl qayta so'ralmaydi, admin kanalni tekshirib saqlaydi.
 * Bu serverda bot yo'q, shuning uchun a'zolik javobi brauzerda almashtiriladi. Server qarori tests/m32-obuna.test.ts da.
 */
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { openSession } from './kirish.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
async function signIn(page: Page, role = 'student') {
  const u = { uid: `9${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 1000)}`, name: 'Malika', role };
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { d.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(u.uid, u.name, role); } finally { d.close(); }
  await openSession(page.context(), u);
  await page.route((url) => url.hostname !== 'localhost', (r) => r.abort());
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const NEWS = { title: 'QuizGen yangiliklari', url: 'https://t.me/qg_news', kind: 'channel' };
const CLUB = { title: 'Talabalar klubi', url: 'https://t.me/+AbCdEf123456', kind: 'group' };
const TEXT = '1. Birinchi savol?\nA) bir\nB) ikki\nJavob: A\n\n2. Ikkinchi savol?\nA) bir\nB) ikki\nJavob: B\n';
const refusal = (channels: object[]) => ({ status: 403, json: { error: "Davom etish uchun kanalimizga a'zo bo'ling.", code: 'SUBSCRIBE', channels } });

/** Shu yo'l a'zo bo'lguncha rad etadi. Qaytadi: a'zo bo'lish va shu yo'lga kelgan so'rovlar soni */
async function gate(page: Page, url: string) {
  const state = { left: [NEWS, CLUB] as object[], tries: 0 };
  await page.route(url, (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    state.tries++;
    return state.left.length ? r.fulfill(refusal(state.left)) : r.fallback();
  });
  await page.route('**/api/gate/check', (r) => r.fulfill({ json: state.left.length ? { joined: false, channels: state.left, message: "Hali a'zo emassiz: Talabalar klubi." } : { joined: true } }));
  return state;
}

test("fayl yuborildi, obuna so'raldi, a'zo bo'lgach o'sha fayl testga aylanadi", async ({ page }) => {
  await signIn(page);
  const state = await gate(page, '**/api/generate-quiz');
  await page.goto('/');
  await page.getByTestId('file').setInputFiles({ name: 'fiziologiya.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) });
  await expect(page.getByText("Davom etish uchun kanal va guruhlarimizga a'zo bo'ling")).toBeVisible();
  await expect(page.getByText('fiziologiya.txt. Faylingiz saqlanib turibdi')).toBeVisible();
  await expect(page.getByRole('link', { name: NEWS.title })).toHaveAttribute('href', NEWS.url);
  await noSideScroll(page);

  state.left = [CLUB];
  await page.getByRole('button', { name: "A'zo bo'ldim" }).click();
  await expect(page.getByText("Hali a'zo emassiz: Talabalar klubi.")).toBeVisible();
  await expect(page.getByRole('link', { name: NEWS.title })).toHaveCount(0);
  await expect(page.getByText("Davom etish uchun guruhimizga a'zo bo'ling")).toBeVisible();
  expect(state.tries).toBe(1);

  state.left = [];
  await page.getByRole('button', { name: "A'zo bo'ldim" }).click();
  await expect(page).toHaveURL(/\/review\//);
  await expect(page.getByText('fiziologiya').first()).toBeVisible();
});

test("qo'lda yozilgan savollar obunadan keyin yo'qolmaydi", async ({ page }) => {
  await signIn(page);
  const state = await gate(page, '**/api/quizzes');
  await page.goto('/create');
  await page.getByRole('button', { name: 'Matndan' }).click();
  await page.getByLabel('Savollar matni').fill(TEXT);
  await page.getByRole('button', { name: 'Savollarga ajratish' }).click();
  await page.getByRole('button', { name: 'Testni saqlash' }).click();
  await expect(page.getByRole('button', { name: "A'zo bo'ldim" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Testni saqlash' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: "2 savol o'qildi" })).toBeVisible();
  await noSideScroll(page);
  state.left = [];
  await page.getByRole('button', { name: "A'zo bo'ldim" }).click();
  await expect(page).toHaveURL(/\/review\//);
});

test('admin kanalni avval tekshiradi, keyin saqlaydi', async ({ page }) => {
  await signIn(page, 'admin');
  const channel = { ...NEWS, id: '-1001', enabled: true, endsOn: null, over: false, problem: null, joined: 0 };
  const server = { enabled: false, when: 'second', max: 3, hasBot: true, channels: [] as object[], report: { days: 30, viewed: 0, passed: 0, left: 0 } };
  let admin = false;
  await page.route('**/api/admin/gate**', async (r) => {
    const { pathname } = new URL(r.request().url()), method = r.request().method();
    if (pathname.endsWith('/check') && !admin) return r.fulfill({ status: 400, json: { error: "Bot bu yerda admin emas. Kanal sozlamalarida «Administratorlar» bo'limini oching." } });
    if (pathname.endsWith('/check')) return r.fulfill({ json: { chat: NEWS } });
    if (pathname.endsWith('/channels')) server.channels = [channel];
    else if (method === 'PUT') Object.assign(server, r.request().postDataJSON());
    else if (method === 'DELETE') server.channels = [];
    return r.fulfill({ json: server });
  });
  await page.goto('/admin?tab=gate');
  const on = page.getByLabel('Majburiy obuna yoqilgan');
  await expect(on).not.toBeChecked();
  await expect(page.getByRole('radio', { name: /Ikkinchi fayldan/ })).toBeChecked();

  await page.getByLabel('Kanal yoki guruh').fill('@qg_news');
  await page.getByRole('button', { name: 'Tekshirish' }).click();
  await expect(page.getByRole('alert')).toContainText('admin emas');
  await expect(page.getByRole('button', { name: 'Saqlash' })).toHaveCount(0);
  admin = true;
  await page.getByRole('button', { name: 'Tekshirish' }).click();
  await expect(page.getByText('Bot u yerda admin.')).toBeVisible();
  // Tekshirilgandan keyin nomi o'zgarsa, yana tekshiriladi
  await page.getByLabel('Kanal yoki guruh').fill('@qg_news2');
  await expect(page.getByRole('button', { name: 'Saqlash' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tekshirish' }).click();
  await page.getByRole('button', { name: 'Saqlash' }).click();
  await expect(page.getByRole('link', { name: NEWS.title })).toBeVisible();

  await on.click();
  await expect(on).toBeChecked();
  await page.getByRole('radio', { name: /Boshidan/ }).click();
  await expect(page.getByRole('radio', { name: /Boshidan/ })).toBeChecked();
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Olib tashlash' }).click();
  await page.getByRole('button', { name: 'Ha, olib tashlansin' }).click();
  await expect(page.getByText("Hali kanal qo'shilmagan.")).toBeVisible();
  await expect(page.getByText("hozir hech kimdan so'ralmaydi")).toBeVisible();
});
