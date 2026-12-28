/** v6/F6 qabuli: testga OTM va fan yoziladi, bo'lim uchta testdan keyin ochiladi, bir xil test bitta ko'rinadi, taklif va admin bo'limlari ishlaydi. */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import jwt from 'jsonwebtoken';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const db = <T>(use: (d: any) => T): T => {
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { return use(d); } finally { d.close(); }
};
const newId = () => String(Date.now()) + Math.floor(Math.random() * 100_000);
function user(name: string, role = 'student'): string {
  const uid = newId();
  db((d) => d.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(uid, name, role));
  return uid;
}
/** Ommaviy yoki havolali test. mark: fayl izi, bir xil fayldan yuklanganlarda bitta */
function quiz(owner: string, title: string, o: { otm?: string; fan?: string; mark?: string; visibility?: string } = {}): string {
  const id = randomUUID();
  db((d) => {
    d.prepare("INSERT INTO quizzes (id, user_id, title, total_questions, slug, visibility, status, ticket_no, university, subject_slug, file_mark) VALUES (?, ?, ?, 1, ?, ?, 'published', 1, ?, ?, ?)")
      .run(id, owner, title, `osish-${id.slice(0, 8)}`, o.visibility ?? 'public', o.otm ?? null, o.fan ?? null, o.mark ?? null);
    d.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, order_num) VALUES (?, ?, ?, ?, 0, 0)').run(`${id}-0`, id, 'Falsafa nima?', JSON.stringify(["Donishmandlikka muhabbat", 'Tabiat']));
  });
  return id;
}

const errors: string[] = [];
async function openAs(browser: Browser, viewport: any, uid: string, role = 'student'): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: `http://localhost:${process.env.E2E_PORT}` });
  const token = jwt.sign({ uid, role, plan: 'free' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  await context.addInitScript(([t, u]) => {
    localStorage.setItem('quizgen_access_token', t);
    localStorage.setItem('quizgen_user', u);
  }, [token, JSON.stringify({ uid, displayName: 'Aziza', authType: 'widget', role })]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(() => { errors.length = 0; });
test.afterEach(() => expect(errors).toEqual([]));

test("OTM va fan yoziladi, uchinchi test bilan bo'lim sahifasi ochiladi", async ({ browser, viewport }, info) => {
  const owner = user('Ega');
  // Uchala ekran bitta bazada yonma-yon yuradi: har biriga o'z OTMi va fani
  const [otm, short, full] = ({ telefon: ['tatu', 'TATU', 'Toshkent axborot texnologiyalari universiteti'], planshet: ['samdu', 'SamDU', 'Samarqand davlat universiteti'], kompyuter: ['buxdu', 'BuxDU', 'Buxoro davlat universiteti'] } as Record<string, string[]>)[info.project.name];
  const fan = `Mantiq asoslari ${info.project.name}`;
  const own = quiz(owner, `Mantiq, yakuniy ${info.project.name}`, { visibility: 'unlisted' });
  const page = await openAs(browser, viewport, owner);

  await page.goto(`/review/${own}`);
  const otmField = page.getByRole('combobox', { name: /^OTM/ });
  await otmField.fill(full.slice(0, 12));
  await expect(page.getByRole('option').first()).toContainText(short);
  await otmField.fill(short.slice(0, -1));
  await otmField.press('ArrowDown');
  await expect(page.getByRole('option', { selected: true })).toContainText(short);
  await otmField.press('Enter');
  await expect(otmField).toHaveValue(short);
  await page.getByRole('combobox', { name: /^Fan nomi/ }).fill(fan);
  await page.getByRole('button', { name: "Kutubxonaga qo'shish" }).click();
  await expect(page.getByText(`${short}, ${fan}`)).toBeVisible();
  await noSideScroll(page);

  // Bitta test bilan bo'lim yo'q: bo'sh sahifa yaratilmaydi
  const slug = db((d) => d.prepare('SELECT subject_slug FROM quizzes WHERE id = ?').get(own).subject_slug) as string;
  const url = `/library/${otm}/${slug}`;
  expect((await page.request.get(`/api/library/public?otm=${otm}&fan=${slug}`)).status()).toBe(404);
  expect(await (await page.request.get(url)).text()).toContain('noindex');
  await page.goto(url);
  await expect(page.getByRole('link', { name: 'Hamma testlar' })).toBeVisible();

  // Yana ikkita test va bittasining nusxasi: uchta bo'lib ochiladi, nusxasi alohida ko'rinmaydi
  const mark = randomUUID();
  for (const [title, m] of [['Mantiq: tushuncha', mark], ['Mantiq: tushuncha (nusxa)', mark], ['Mantiq: hukm', undefined]] as const) quiz(user('Boshqa'), title, { otm, fan: slug, mark: m });
  const r = await page.goto(url);
  expect(r!.status()).toBe(200);
  await expect(page).toHaveTitle(`${fan} testlari: ${short} | QUIZGEN`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${fan} testlari`);
  await expect(page.getByRole('heading', { name: '3 ta test' })).toBeVisible();
  await noSideScroll(page);
  expect(await (await page.request.get('/sitemap.xml')).text()).toContain(url);

  // Kutubxonadagi ro'yxatdan ham shu yerga kelinadi
  await page.goto('/library');
  await page.getByRole('navigation', { name: "OTM va fan bo'yicha" }).getByRole('link', { name: new RegExp(fan) }).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${fan} testlari`);
  await noSideScroll(page);
  await page.context().close();
});

test("admin: soxta do'st hisobdan chiqariladi va qaytariladi, OTM qo'shiladi va yashiriladi", async ({ browser, viewport }, info) => {
  const mark = `${info.project.name}-${Date.now()}`;
  const boss = user('Rahbar', 'admin'), referrer = user(`Taklifchi-${mark}`);
  for (let i = 0; i < 2; i++) {
    const friend = user(`Do'st-${i}-${mark}`);
    db((d) => d.prepare('INSERT INTO referrals (friend_id, referrer_id, created_at, qualified_at) VALUES (?, ?, ?, ?)').run(friend, referrer, Date.now() - 60_000, Date.now()));
  }
  const page = await openAs(browser, viewport, boss, 'admin');
  await page.goto('/admin?tab=referrals');
  await page.getByLabel('Taklif qilganni qidirish').fill(mark);
  await page.getByLabel('Taklif qilganni qidirish').press('Enter');
  const row = page.getByRole('listitem').filter({ hasText: `Taklifchi-${mark}` }).first();
  await expect(row).toContainText("2 do'st hisoblandi");
  await row.getByRole('button', { name: "Do'stlari" }).click();
  await expect(row).toContainText(`Do'st-1-${mark}`);
  await noSideScroll(page);
  await row.getByRole('button', { name: 'Chiqarish', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Chiqarish' }).click();
  await expect(row).toContainText("1 do'st hisoblandi");
  await expect(row).toContainText('1 tasi hisobdan chiqarilgan');
  await row.getByRole('button', { name: 'Qaytarish' }).click();
  await expect(row).toContainText("2 do'st hisoblandi");

  // Ro'yxatda yo'q OTM qo'shiladi, keyin yashiriladi: test qo'shayotganda tanlanmaydi
  await page.goto('/admin?tab=places');
  await page.getByRole('button', { name: "OTM qo'shish" }).click();
  await page.getByLabel("To'liq nomi").fill(`Sinov instituti ${mark}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Saqlash' }).click();
  await expect(page.getByText("OTM qo'shildi.")).toBeVisible();
  await page.getByLabel("Nomi bo'yicha qidirish").fill(mark);
  await page.getByLabel("Nomi bo'yicha qidirish").press('Enter');
  const added = page.getByRole('listitem').filter({ hasText: mark });
  await added.getByRole('button', { name: 'Yashirish' }).click();
  await expect(added).toContainText('Yashirilgan');
  await noSideScroll(page);
  await page.context().close();
});
