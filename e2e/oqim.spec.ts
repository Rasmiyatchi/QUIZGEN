/** v5 F5 qabuli: fayl yuklash → tekshirish → yechish → natija → xatolar. Har ekranda yon tomonga skroll yo'qligi ham tekshiriladi. */
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import jwt from 'jsonwebtoken';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const QUESTIONS: [string, string[], number][] = [
  ['Yurak nechta kameradan iborat?', ['Ikkita', 'Uchta', "To'rtta", 'Beshta'], 2],
  ['Insulin qaysi hujayralarda ishlab chiqariladi?', ['Alfa', 'Beta', 'Delta', 'Atsinar'], 1],
  ['Kislorodni qonda nima tashiydi?', ['Albumin', 'Fibrinogen', 'Globulin', 'Gemoglobin'], 3],
  ["Qonning me'yordagi pH ko'rsatkichi qancha?", ['6,8', '7,4', '7,8', '8,2'], 1],
];
/** Fayldagi javobi belgilanmagan savol */
const UNCLEAR = 1;
const FILE = QUESTIONS.map(([q, options, right], i) => [q, ...options.map((o, k) => (k === right && i !== UNCLEAR ? '#' : '') + o)].join('\n====\n')).join('\n++++\n');

/** Bot yo'q joyda sessiya to'g'ridan-to'g'ri yoziladi: kirish oqimini server testlari (m0, m11) tekshiradi */
async function signIn(page: Page) {
  const uid = String(Date.now()) + Math.floor(Math.random() * 1000);
  const db = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('INSERT INTO users (id, first_name) VALUES (?, ?)').run(uid, 'Aziza');
  // Xatolarni alohida yechish pullik tarifda ochiladi
  db.prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at) VALUES (?, ?, 'pro', ?, ?)").run(randomUUID(), uid, Date.now() - 1000, Date.now() + 86_400_000);
  db.close();
  const token = jwt.sign({ uid, role: 'student', plan: 'pro' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  await page.addInitScript(([token, uid]) => {
    localStorage.setItem('quizgen_access_token', token);
    localStorage.setItem('quizgen_user', JSON.stringify({ uid, displayName: 'Aziza', authType: 'widget', role: 'student' }));
  }, [token, uid]);
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/**
 * n-savolga matni bo'yicha javob beradi: savollar qaysi tartibda chiqsa ham ishlaydi.
 * Manzil sahifadan oldin almashadi, shuning uchun avval o'sha savolning o'zi kutiladi: aks holda tekshirish sahifasidagi savol o'qilib qolardi.
 */
async function answer(page: Page, n: number, choose: (right: string, options: string[]) => string) {
  const card = page.getByRole('region', { name: `${n}-savol, jami` });
  await expect(card).toBeVisible();
  const text = await card.locator('h1, h2').last().innerText();
  const [, options, right] = QUESTIONS.find(([q]) => text.includes(q))!;
  await card.getByRole('button', { name: choose(options[right], options) }).click();
}

// Tashqi manzillarga (telegram.org skripti) chiqilmaydi: sayt ularsiz ham ishlashi kerak
test.beforeEach(({ page }) => page.route((u) => u.hostname !== 'localhost', (r) => r.abort()));

test('fayldan natijagacha va xatolar ustida ishlash', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page);

  await page.goto('/');
  await expect(page.getByText("Yangi test faylini shu yerga tashlang")).toBeVisible();
  await noSideScroll(page);
  await page.getByTestId('file').setInputFiles({ name: 'Fiziologiya.txt', mimeType: 'text/plain', buffer: Buffer.from(FILE) });

  // Tekshirish: bitta savolning javobi noaniq
  await expect(page).toHaveURL(/\/review\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/4 savol topildi, 1 tasi sizni kutyapti/);
  await expect(page.getByRole('link', { name: 'Hozircha 3 tasi bilan boshlash' })).toBeVisible();
  await noSideScroll(page);
  await page.getByRole('button', { name: QUESTIONS[UNCLEAR][1][QUESTIONS[UNCLEAR][2]] }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/hammasi tayyor/);
  await page.getByRole('link', { name: 'Testni boshlash' }).click();

  // Yechish: uchta to'g'ri, bitta xato
  await expect(page).toHaveURL(/\/quiz\//);
  await noSideScroll(page);
  for (let i = 0; i < QUESTIONS.length; i++) {
    await answer(page, i + 1, (right, options) => (i === 0 ? options.find((o) => o !== right)! : right));
    if (i < QUESTIONS.length - 1) await page.keyboard.press('ArrowRight');
  }
  await page.getByRole('button', { name: 'Yakunlash' }).first().click();

  // Natija
  await expect(page).toHaveURL(/\/result\//);
  await expect(page.getByRole('img', { name: "Natija: 4 tadan 3 ta to'g'ri" })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Qaytariladigan savollar: 1' })).toBeVisible();
  await noSideScroll(page);

  // Xato kabinetda turibdi, to'g'ri topilgach yopiladi
  await page.goto('/');
  await expect(page.getByText('1 ta xato takrorlashni kutyapti.')).toBeVisible();
  await page.goto('/mistakes');
  await expect(page.getByText('Xatolar ustida ishlash')).toBeVisible();
  await noSideScroll(page);
  await answer(page, 1, (right) => right);
  await page.getByRole('button', { name: 'Yakunlash' }).first().click();
  await expect(page.getByRole('img', { name: "Natija: 1 tadan 1 ta to'g'ri" })).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Fiziologiya').first()).toBeVisible();
  await expect(page.getByText(/ta xato takrorlashni kutyapti/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("sessiya taqvimi: sana qo'shilsa, sarlavhada kunlar, taqvimda doira va ro'yxat chiqadi", async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.getByTestId('file').setInputFiles({ name: 'Lotin tili.txt', mimeType: 'text/plain', buffer: Buffer.from(FILE) });
  await expect(page).toHaveURL(/\/review\//);
  await page.goto('/');
  await page.getByRole('button', { name: "Imtihon sanasini qo'shish" }).click();
  await page.getByLabel('Fan nomi').fill('Lotin tili');
  const day = new Date(Date.now() + (5 + 24 * 12) * 3_600_000).toISOString().slice(0, 10); // Toshkent bo'yicha 12 kundan keyin
  await page.getByLabel('Imtihon sanasi').fill(day);
  await page.getByRole('button', { name: 'Saqlash' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imtihongacha 12 kun');
  await expect(page.getByRole('region', { name: 'Sessiya taqvimi' }).getByRole('button', { name: /^Lotin tili/ })).toBeVisible();
  await noSideScroll(page);
  await page.goto('/rooms');
  await expect(page.getByText("Hali guruh xonasi yo'q.")).toBeVisible();
  await noSideScroll(page);
});

test('mehmon ochadigan sahifalar yon tomonga surilmaydi', async ({ page }) => {
  for (const url of ['/', '/library', '/pricing', '/login', '/oferta', '/privacy', '/refund', '/contacts', '/bunday-sahifa-yoq']) {
    await page.goto(url);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await noSideScroll(page);
  }
});
