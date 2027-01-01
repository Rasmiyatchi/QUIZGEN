/** v6/F9.1 qabuli: promokod havolasi, tasdiq va ochilgan tarif. Chegirma esa to'lov oynasigacha o'zi boradi. */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { openSession, sessionCookies, marker } from './kirish.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
function db<T>(use: (d: any) => T): T {
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { return use(d); } finally { d.close(); }
}
const unique = () => String(Date.now()).slice(-8) + Math.floor(Math.random() * 1000);
function newCode(type: string, value: number, plan: string | null = null): string {
  const code = `E2E${unique()}`;
  db((d) => d.prepare("INSERT INTO promo_codes (id, code, type, value, plan_id, max_uses, current_uses, expires_at, is_active) VALUES (?, ?, ?, ?, ?, 100, 0, ?, 1)").run(randomUUID(), code, type, value, plan, Date.now() + 86_400_000));
  return code;
}
function newUser(name: string, role = 'student') {
  const u = { uid: `9${unique()}`, name, role };
  db((d) => d.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(u.uid, name, role));
  return u;
}
async function openPage(browser: Browser, viewport: any, as?: ReturnType<typeof newUser>): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: `http://localhost:${process.env.E2E_PORT}`, permissions: ['clipboard-read', 'clipboard-write'] });
  if (as) await openSession(context, as);
  const page = await context.newPage();
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}
const uses = (code: string) => db((d) => d.prepare('SELECT current_uses AS n FROM promo_codes WHERE code = ?').get(code).n as number);
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('havola: mehmon kiradi, kod saqlanadi, tasdiqdan keyin tarif ochiladi', async ({ browser, viewport }) => {
  const errors: string[] = [];
  const code = newCode('free_days', 7), student = newUser('Nodira');
  const page = await openPage(browser, viewport);
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`/pricing?promo=${code.toLowerCase()}`);
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('7 kunga ochiladi');
  await ask.getByRole('button', { name: 'Telegram orqali kirish' }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?next=%2Fpricing%3Fpromo%3D${code}$`));

  // Telegram tasdiqlagandan keyingi holat: sessiya bor, odam tariflar sahifasini o'zi ochadi
  await sessionCookies(page.context(), student);
  await page.evaluate((u) => localStorage.setItem('quizgen_user', u), marker(student));
  await page.goto('/pricing');
  await expect(ask).toContainText(/tarifi 7 kunga ochiladi\. Ishlataymi\?/);
  expect(uses(code)).toBe(0);
  await noSideScroll(page);
  await ask.getByRole('button', { name: 'Ha, ochish' }).click();
  await expect(ask).toContainText(/Ochildi\. \d+-\w+, \d\d:\d\d gacha\./);
  expect(uses(code)).toBe(1);
  await ask.getByRole('button', { name: 'Yopish' }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByText(/^Hozir sizda .+, yana 7 kun ishlaydi/)).toBeVisible();

  // O'sha havola yana bosilsa
  await page.goto(`/pricing?promo=${code}`);
  await expect(page.getByRole('alert')).toHaveText('Bu promokodni oldin ishlatgansiz.');
  await expect(page.getByLabel('Promokod')).toHaveValue(code);
  expect(errors).toEqual([]);
});

test("chegirma: yangi narx tarifda va to'lov oynasida, boshqa tarifda sababi yozilgan", async ({ browser, viewport }) => {
  const errors: string[] = [];
  const code = newCode('fixed', 5000, 'pro');
  const page = await openPage(browser, viewport, newUser('Jasur'));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/payments/config', (r) => r.fulfill({ json: { success: true, click: true, payme: true, manual: true, stars: null, demoEnabled: false, manualConfig: { cardNumber: '8600 1234 5678 9014', cardHolder: 'ALI VALIYEV', bankName: '' } } }));
  const price = (await (await page.request.get('/api/pricing/plans')).json()).plans.pro.price as number;
  const som = (n: number) => new RegExp(String(n).replace(/\B(?=(\d{3})+$)/g, '\\s'));

  await page.goto('/pricing');
  await page.getByRole('button', { name: 'Promokodim bor' }).click();
  await page.getByLabel('Promokod').fill('yoq bunday');
  await page.getByRole('button', { name: "Qo'llash" }).click();
  await expect(page.getByRole('alert')).toHaveText("Bunday promokod yo'q. Harflarini tekshiring.");
  await page.getByLabel('Promokod').fill(` ${code.toLowerCase()} `);
  await page.getByRole('button', { name: "Qo'llash" }).click();
  const chosen = page.locator('section[aria-live=polite]');
  await expect(chosen.locator('s')).toContainText(som(price));
  await expect(chosen).toContainText(som(price - 5000));
  await expect(page).toHaveURL(new RegExp(`promo=${code}$`));
  await noSideScroll(page);

  await chosen.getByRole('button', { name: 'Shu tarifni olish' }).click();
  const pay = page.getByRole('dialog');
  await expect(pay.locator('s')).toContainText(som(price));
  // Karta raqami chegirmali summa buyurtmaga yozilgandan keyingina chiqadi
  await pay.getByLabel(/Karta raqamiga o'tkazish/).check();
  await expect(pay.getByText('8600 1234 5678 9014')).toHaveCount(0);
  await pay.getByRole('button', { name: 'Davom etish' }).click();
  await expect(pay.getByText('8600 1234 5678 9014')).toBeVisible();
  await expect(pay).toContainText(new RegExp(`Shu kartaga ${som(price - 5000).source}\\sso'm o'tkazing`));
  expect(db((d) => d.prepare('SELECT amount, discount FROM orders WHERE promo_code = ?').all(code)).map((o: any) => [o.amount, o.discount])).toEqual([[price - 5000, 5000]]);
  expect(uses(code)).toBe(0);
  await noSideScroll(page);
  await pay.getByRole('button', { name: 'Bekor qilish' }).click();

  // Kod tegishli bo'lmagan tarif: to'liq narx, sababi yozilgan
  await page.getByRole('slider').focus();
  await page.keyboard.press('Home');
  await expect(page.getByRole('status').filter({ hasText: code })).toContainText('Promokod faqat');
  await expect(chosen.locator('s')).toHaveCount(0);
  await page.getByRole('button', { name: 'Olib tashlash' }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole('button', { name: 'Promokodim bor' })).toBeVisible();
  expect(errors).toEqual([]);
});

test("admin: havola va post matni nusxalanadi, kim ishlatgani ko'rinadi, bor kod xato beradi", async ({ browser, viewport }) => {
  const code = newCode('free_days', 7), student = newUser(`Ishlatgan-${unique()}`);
  const user = await openPage(browser, viewport, student);
  await user.goto(`/pricing?promo=${code}`);
  await user.getByRole('button', { name: 'Ha, ochish' }).click();
  await expect(user.getByRole('dialog')).toContainText('Ochildi.');

  const admin = await openPage(browser, viewport, newUser('Rahbar', 'admin'));
  await admin.goto('/admin?tab=promos');
  const card = admin.getByRole('listitem').filter({ hasText: code });
  await card.getByRole('button', { name: 'Havolani nusxalash' }).click();
  await expect(admin.getByText('Havola nusxalandi.')).toBeVisible();
  expect(await admin.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`promo[=_]${code}$`));
  await card.getByRole('button', { name: 'Post matni' }).click();
  await expect(admin.getByText('Post matni nusxalandi.')).toBeVisible();
  expect(await admin.evaluate(() => navigator.clipboard.readText())).toContain('7 kunga bepul ochiladi');
  await card.getByRole('button', { name: 'Kimlar ishlatgan' }).click();
  await expect(admin.getByRole('dialog')).toContainText(student.name);
  await admin.getByRole('dialog').getByRole('button', { name: 'Yopish' }).click();

  await admin.getByRole('button', { name: 'Yangi promokod' }).click();
  const form = admin.getByRole('dialog');
  await expect(form).toContainText('Bepul kun');
  await form.getByLabel('Kod', { exact: true }).fill(code);
  await form.getByRole('button', { name: 'Yaratish' }).click();
  await expect(form.getByRole('alert')).toContainText('Bu kod bor.');
  await noSideScroll(admin);
});
