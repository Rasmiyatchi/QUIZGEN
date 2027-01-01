/** v6/F9.2 qabuli: admin "Loyiha haqida" bo'limini to'ldiradi va yoqadi, mehmon ko'radi; o'chirsa, hech qayerda qolmaydi. */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { png } from '../tests/helpers/images.ts';
import { openSession } from './kirish.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
function newUser(name: string, role = 'student') {
  const u = { uid: `9${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 1000)}`, name, role };
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { d.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(u.uid, name, role); } finally { d.close(); }
  return u;
}
async function openPage(browser: Browser, viewport: any, as?: ReturnType<typeof newUser>): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: `http://localhost:${process.env.E2E_PORT}` });
  if (as) await openSession(context, as);
  const page = await context.newPage();
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

// Sozlama butun serverga bitta: haqiqiy saqlash faqat bitta o'lchamda yuradi, ko'rinish hammasida tekshiriladi
test("admin to'ldiradi va yoqadi: mehmon ko'radi; o'chirsa, sahifa yo'qoladi", async ({ browser, viewport }, info) => {
  test.skip(info.project.name !== 'telefon', 'umumiy sozlama');
  const errors: string[] = [];
  const admin = await openPage(browser, viewport, newUser('Rahbar', 'admin')), guest = await openPage(browser, viewport);
  for (const p of [admin, guest]) p.on('pageerror', (e) => errors.push(e.message));

  await guest.goto('/about');
  await expect(guest.getByRole('heading', { name: "Bunday sahifa yo'q" })).toBeVisible();
  await guest.goto('/pricing');
  await expect(guest.getByRole('link', { name: 'Aloqa' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Loyiha haqida' })).toHaveCount(0);

  await admin.goto('/admin?tab=about');
  await expect(admin.getByLabel("Ko'rsatish")).not.toBeChecked();
  await admin.getByLabel('Ism').fill('Jahongir Toshmatov');
  await admin.getByLabel('Qisqa tanishtiruv').fill('QUIZGEN ni yozganman.\nSavolingiz bo\'lsa, yozing.');
  await admin.getByLabel(/Telegram username/).fill('https://t.me/jahongir_t');
  const chooser = admin.waitForEvent('filechooser');
  await admin.getByRole('button', { name: 'Rasm tanlash' }).click();
  await (await chooser).setFiles({ name: 'men.png', mimeType: 'image/png', buffer: png(240, 180, [200, 120, 40]) });
  await expect(admin.getByAltText('Tanlangan rasm')).toBeVisible();
  await admin.getByRole('button', { name: "Havola qo'shish" }).click();
  await admin.getByLabel('1-havola nomi').fill('Instagram');
  await admin.getByLabel('1-havola manzili').fill('http://instagram.com/x');
  await admin.getByLabel("Ko'rsatish").check();
  await admin.getByRole('button', { name: 'Saqlash' }).click();
  await expect(admin.getByRole('alert')).toContainText('https://');
  await admin.getByLabel('1-havola manzili').fill('https://instagram.com/x');
  await admin.getByRole('button', { name: 'Saqlash' }).click();
  await expect(admin.getByText("Saqlandi. Bot va saytda ko'rinadi.")).toBeVisible();
  await expect(admin.getByLabel(/Telegram username/)).toHaveValue('jahongir_t');
  await noSideScroll(admin);

  await guest.goto('/pricing');
  await guest.getByRole('link', { name: 'Loyiha haqida' }).click();
  await expect(guest.getByRole('heading', { name: 'Jahongir Toshmatov' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Yozish' })).toHaveAttribute('href', 'https://t.me/jahongir_t');
  await expect(guest.getByRole('link', { name: 'Kanal' })).toHaveCount(0);
  await expect.poll(() => guest.getByAltText('Jahongir Toshmatov').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(240);
  await guest.goto('/contacts');
  await expect(guest.getByRole('link', { name: '@jahongir_t' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'support@quizgen.uz' })).toBeVisible();

  await admin.getByLabel("Ko'rsatish").uncheck();
  await admin.getByRole('button', { name: 'Saqlash' }).click();
  await expect(admin.getByText("Saqlandi. Ko'rsatish o'chiq: hech kimga ko'rinmaydi.")).toBeVisible();
  await guest.goto('/contacts');
  await expect(guest.getByRole('link', { name: 'support@quizgen.uz' })).toBeVisible();
  await expect(guest.getByText('jahongir_t')).toHaveCount(0);
  await guest.goto('/about');
  await expect(guest.getByRole('heading', { name: "Bunday sahifa yo'q" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("uzun matn va beshta havola ham yon tomonga surilmaydi, aloqa kelmasa qayta urinsa bo'ladi", async ({ page }) => {
  const about = {
    name: 'Abdurahmonjon Abdumalikov-Toshpolatovich Juda Uzun Familiya', bio: `${'uzunsoz'.repeat(30)}\n${'Oddiy gap. '.repeat(25)}`.slice(0, 500), photo: null, telegram: 'a_very_long_username_of_32_chars', channel: '+AbCdEfGh12345678',
    links: [1, 2, 3, 4].map((i) => ({ label: `O'ttiz belgili havola nomi ${i}xxx`, url: `https://example.uz/${i}` })).concat({ label: 'Pochta', url: 'juda.uzun.pochta.manzili.talaba@example-universitet.uz' }),
  };
  let down = true;
  await page.route('**/api/about', (r) => (down ? r.abort() : r.fulfill({ json: { about } })));
  await page.goto('/about');
  await expect(page.getByRole('alert')).toContainText("Ma'lumot kelmadi");
  down = false;
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByRole('heading', { name: about.name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pochta' })).toHaveAttribute('href', `mailto:${about.links[4].url}`);
  await noSideScroll(page);
  await page.goto('/contacts');
  await expect(page.getByRole('link', { name: about.links[4].url })).toBeVisible();
  await noSideScroll(page);
});
