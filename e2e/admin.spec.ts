/** Karta to'lovi boshidan oxirigacha: admin kartani panelda kiritadi, talaba chek yuboradi, tarifni admin tasdig'i ochadi. */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import jwt from 'jsonwebtoken';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// Uchala ekran bitta serverda yonma-yon yuradi: karta hammasida bir xil, odamlar esa alohida
const CARD = '8600 1234 5678 9014';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function openAs(browser: Browser, info: { viewport: any }, name: string, role: 'admin' | 'student'): Promise<Page> {
  const uid = String(Date.now()) + Math.floor(Math.random() * 10_000);
  const db = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(uid, name, role);
  db.close();
  const token = jwt.sign({ uid, role, plan: 'free' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  const context = await browser.newContext({ viewport: info.viewport, baseURL: `http://localhost:${process.env.E2E_PORT}` });
  await context.addInitScript(([token, user]) => {
    localStorage.setItem('quizgen_access_token', token);
    localStorage.setItem('quizgen_user', user);
  }, [token, JSON.stringify({ uid, displayName: name, authType: 'widget', role })]);
  const page = await context.newPage();
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("karta paneldan kiritiladi, chekni admin tasdiqlagach tarif ochiladi", async ({ browser, viewport }, info) => {
  const errors: string[] = [];
  const buyer = `Xaridor-${info.project.name}-${Date.now()}`;
  const admin = await openAs(browser, { viewport }, 'Rahbar', 'admin');
  const student = await openAs(browser, { viewport }, buyer, 'student');
  for (const p of [admin, student]) p.on('pageerror', (e) => errors.push(e.message));

  // Karta: saqlashdan oldin raqam yana bir marta ko'rsatiladi
  await admin.goto('/admin?tab=payments');
  await admin.getByLabel("Kartaga o'tkazish yoqilgan").check();
  await admin.getByLabel('Karta raqami').fill(CARD);
  await admin.getByLabel('Karta egasi').fill('ALI VALIYEV');
  await admin.getByRole('button', { name: 'Kartani saqlash' }).click();
  await expect(admin.getByRole('dialog')).toContainText(CARD);
  await admin.getByRole('button', { name: "To'g'ri, saqlash" }).click();
  await expect(admin.getByText('Karta saqlandi.')).toBeVisible();
  await noSideScroll(admin);

  // Talaba kiritilgan kartani ko'radi va chek yuboradi. Chekning o'zi tarif ochmaydi
  await student.goto('/pricing');
  await student.getByRole('button', { name: 'Shu tarifni olish' }).click();
  const pay = student.getByRole('dialog');
  await expect(pay).toContainText(CARD);
  await expect(pay).toContainText('ALI VALIYEV');
  await pay.locator('input[type=file]').setInputFiles({ name: 'chek.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.from(buyer)]) });
  await pay.getByRole('button', { name: 'Chekni yuborish' }).click();
  await expect(student.getByRole('dialog')).toContainText('Chek yuborildi');
  const plan = () => student.evaluate(async () => {
    const r = await fetch('/api/subscriptions/status', { headers: { Authorization: `Bearer ${localStorage.getItem('quizgen_access_token')}` } });
    return (await r.json()).entitlements.plan as string;
  });
  expect(await plan()).toBe('free');

  // Admin chekni ko'radi va tasdiqlaydi
  await admin.goto('/admin?tab=orders');
  await noSideScroll(admin);
  await admin.getByRole('listitem').filter({ hasText: buyer }).getByRole('button', { name: 'Tekshirish' }).click();
  const review = admin.getByRole('dialog');
  await expect(review.getByAltText("To'lov cheki")).toBeVisible();
  await review.getByRole('button', { name: 'Tasdiqlash' }).click();
  await expect(review).toHaveCount(0);
  await expect(admin.getByRole('listitem').filter({ hasText: buyer })).toHaveCount(0);
  await expect.poll(plan).toBe('pro');

  // Oddiy foydalanuvchi panelni ocholmaydi
  await student.goto('/admin');
  await expect(student.getByRole('heading', { name: 'Bu sahifa administratorlar uchun' })).toBeVisible();
  expect(errors).toEqual([]);
});
