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
  return uid;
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

test("katta fayldan qisqa imtihon: sozlama, yechish, natija", async ({ page }) => {
  const TOTAL = 60, COUNT = 20;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page);
  await page.goto('/');
  const file = Array.from({ length: TOTAL }, (_, i) => [`${i + 1}-raqamli atama nimani bildiradi?`, `#Ma'no ${i + 1}`, `Boshqa ${i + 1}a`, `Boshqa ${i + 1}b`].join('\n====\n')).join('\n++++\n');
  await page.getByTestId('file').setInputFiles({ name: 'Atamalar.txt', mimeType: 'text/plain', buffer: Buffer.from(file) });
  await expect(page).toHaveURL(/\/review\//);
  await page.getByRole('link', { name: 'Testni boshlash' }).click();

  // Boshlash oynasi: hech narsa tanlanmasa, butun test
  await expect(page.getByRole('heading', { name: 'Nechta savol tushsin?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hammasi' })).toHaveAttribute('aria-pressed', 'true');
  await noSideScroll(page);
  await page.getByLabel('Oraliq oxiri').fill('99');
  await expect(page.getByRole('alert')).toHaveText(`Oraliq 1 dan ${TOTAL} gacha bo'lsin.`);
  await expect(page.getByRole('button', { name: 'Imtihonni boshlash' })).toBeDisabled();
  await page.getByLabel('Oraliq oxiri').fill('');
  await page.getByRole('button', { name: String(COUNT), exact: true }).click();
  await page.getByRole('button', { name: 'Hali tushmaganlari' }).click();
  await page.getByLabel('Vaqt, daqiqa').fill('15');
  await expect(page.getByText(`${TOTAL} savoldan ${COUNT} tasi, 15 daqiqa.`)).toBeVisible();
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Imtihonni boshlash' }).click();

  const card = page.getByRole('region', { name: `1-savol, jami ${COUNT} ta` });
  await expect(card).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^1[45]:/);
  const seen = new Set<string>();
  for (let i = 0; i < COUNT; i++) {
    const at = page.getByRole('region', { name: `${i + 1}-savol, jami ${COUNT} ta` });
    await expect(at).toBeVisible();
    const text = await at.getByRole('heading', { level: 1 }).innerText();
    seen.add(text);
    // Birinchi savol ataylab xato
    await at.getByRole('button', { name: i ? new RegExp(`Ma'no ${parseInt(text)}$`) : /Boshqa \d+a$/ }).click();
    if (i === 2) {
      // Sahifa yangilansa, o'sha savollar va javoblar qoladi, oyna qayta chiqmaydi
      await page.reload();
      await expect(at.getByRole('heading', { level: 1 })).toHaveText(text);
    }
    if (i < COUNT - 1) await page.keyboard.press('ArrowRight');
  }
  expect(seen.size).toBe(COUNT);
  await page.getByRole('button', { name: 'Yakunlash' }).first().click();
  await expect(page).toHaveURL(/\/result\//);
  await expect(page.getByRole('img', { name: `Natija: ${COUNT} tadan ${COUNT - 1} ta to'g'ri` })).toBeVisible();
  await noSideScroll(page);

  // "Qaytadan" yana oynani ochadi, oxirgi tanlov joyida
  await page.getByRole('link', { name: 'Qaytadan yechish' }).click();
  await expect(page.getByRole('button', { name: String(COUNT), exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(`Hali tushmagani ${TOTAL - COUNT} ta.`)).toBeVisible();
  expect(errors).toEqual([]);
});

test("ikki test birga: kabinetda tanlash, butunidan qisqa imtihon", async ({ page }) => {
  await signIn(page);
  for (const name of ['Botanika', 'Zoologiya']) {
    await page.goto('/');
    const file = Array.from({ length: 14 }, (_, i) => [`${name}: ${i + 1}-tushuncha nima?`, `#Ma'no ${i + 1}`, `Boshqa ${i + 1}`].join('\n====\n')).join('\n++++\n');
    await page.getByTestId('file').setInputFiles({ name: `${name}.txt`, mimeType: 'text/plain', buffer: Buffer.from(file) });
    await expect(page).toHaveURL(/\/review\//);
  }
  await page.goto('/library?tab=mine');
  await page.getByRole('button', { name: 'Birga yechish' }).click();
  await page.getByRole('checkbox', { name: 'Botanika' }).check();
  await expect(page.getByRole('button', { name: 'Birga yechish' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Zoologiya' }).check();
  await expect(page.getByRole('heading', { name: 'Tanlandi: 2 ta test, 28 savol' })).toBeVisible();
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Birga yechish' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Botanika va yana 1 ta test' })).toBeVisible();
  await page.getByRole('button', { name: '20', exact: true }).click();
  await page.getByRole('button', { name: 'Imtihonni boshlash' }).click();
  const card = page.getByRole('region', { name: '1-savol, jami 20 ta' });
  await expect(card).toBeVisible();
  const first = await card.getByRole('heading', { level: 1 }).innerText();
  await page.reload();
  await expect(card.getByRole('heading', { level: 1 })).toHaveText(first);
  await page.getByRole('button', { name: 'Yakunlash' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yakunlash' }).click();
  await expect(page.getByRole('img', { name: "Natija: 20 tadan 0 ta to'g'ri" })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Botanika va yana 1 ta test' })).toBeVisible();
  await page.getByRole('button', { name: 'Xatolarni yechish' }).click();
  await expect(page.getByText('Xatolar ustida ishlash')).toBeVisible();
  await noSideScroll(page);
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

test("imtihon rejasi va katak daftar: bugungi mashq, qisqa imtihon, muhr, katakdan mashq", async ({ page }) => {
  const TOTAL = 24, DAYS = 2;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const uid = await signIn(page);
  await page.goto('/');
  const file = Array.from({ length: TOTAL }, (_, i) => [`${i + 1}-raqamli atama nimani bildiradi?`, `#Ma'no ${i + 1}`, `Boshqa ${i + 1}a`, `Boshqa ${i + 1}b`].join('\n====\n')).join('\n++++\n');
  await page.getByTestId('file').setInputFiles({ name: 'Atamalar.txt', mimeType: 'text/plain', buffer: Buffer.from(file) });
  await expect(page).toHaveURL(/\/review\//);

  // Imtihoni yo'q odamda reja ham yo'q. Testi bog'langan imtihon qo'shilishi bilan chiqadi
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Testlarim' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /bugungi reja$/ })).toHaveCount(0);
  await page.getByRole('button', { name: "Imtihon sanasini qo'shish" }).click();
  await page.getByLabel(/^Shu fanning testi/).selectOption({ label: 'Atamalar' });
  await page.getByLabel('Imtihon sanasi').fill(new Date(Date.now() + (5 + 24 * DAYS) * 3_600_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Saqlash' }).click();
  const plan = page.getByRole('region', { name: 'Atamalar: bugungi reja' });
  await expect(plan.getByText(`${DAYS} kun qoldi. ${TOTAL} savol, hali boshlanmagan. Bugun ${TOTAL / DAYS} ta.`)).toBeVisible();
  await expect(plan.getByRole('listitem').filter({ hasText: `${TOTAL / DAYS} ta yangi savol` })).toContainText(`0 / ${TOTAL / DAYS}`);
  await noSideScroll(page);

  /** Hamma savolga to'g'ri javob beradi va yakunlaydi */
  const solve = async (n: number) => {
    for (let i = 0; i < n; i++) {
      const at = page.getByRole('region', { name: `${i + 1}-savol, jami ${n} ta` });
      const text = await at.getByRole('heading', { level: 1 }).innerText();
      await at.getByRole('button', { name: new RegExp(`Ma'no ${parseInt(text)}$`) }).click();
      if (await page.getByText('Bugungi mashq').or(page.getByText('Daftardan mashq')).count()) await expect(at.getByText("To'g'ri.", { exact: true })).toBeVisible();
      await at.getByRole('button', { name: i < n - 1 ? 'Keyingi' : 'Yakunlash' }).click();
    }
    await expect(page.getByRole('img', { name: `Natija: ${n} tadan ${n} ta to'g'ri` })).toBeVisible();
  };
  await plan.getByRole('link', { name: 'Bugungi mashq' }).click();
  await expect(page.getByRole('region', { name: `1-savol, jami ${TOTAL / DAYS} ta` })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Rejim' })).toHaveCount(0);
  await noSideScroll(page);
  await solve(TOTAL / DAYS);
  await expect(page.getByRole('link', { name: 'Mashqni davom ettirish' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mashq yakunlandi');
  // Katak birinchi kundayoq to'lmaydi
  await expect(page.getByRole('region', { name: 'Katak daftar' })).toContainText(`0 / ${TOTAL}`);
  await noSideScroll(page);

  await page.goto('/');
  await expect(plan.getByText(/Bugungi savollar yechildi\./)).toBeVisible();
  await plan.getByRole('link', { name: 'Qisqa imtihon' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await solve(20);
  await expect(page.getByRole('region', { name: 'Yangi muhr' })).toContainText('Birinchi imtihon');
  await expect(page.getByRole('region', { name: 'Yangi muhr' })).toContainText('Kun muhri');
  await page.goto('/');
  await expect(plan.getByText('Bugungi vazifalar bajarildi, kun taqvimda muhrlandi.')).toBeVisible();
  await expect(page.getByRole('img', { name: /Muhrlangan kunlar: 1\./ })).toBeVisible();

  // Ertasi kuni: to'g'ri topilgan savol yana to'g'ri topilsa, katagi to'ladi
  const db = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('UPDATE question_progress SET last_at = last_at - 86400000, streak = 1 WHERE user_id = ?').run(uid);
  const first = db.prepare("SELECT q.order_num + 1 AS n FROM question_progress p JOIN questions q ON q.id = p.question_id WHERE p.user_id = ? ORDER BY q.order_num LIMIT 1").get(uid) as { n: number };
  db.close();
  await page.goto('/');
  const cells = plan.getByRole('slider', { name: 'Savolni tanlash' });
  await cells.press('Home');
  for (let i = 1; i < first.n; i++) await cells.press('ArrowRight');
  await expect(plan.getByText(`${first.n}-raqamli atama nimani bildiradi?`)).toBeVisible();
  await noSideScroll(page);
  await plan.getByRole('link', { name: 'Shu savolni yechish' }).click();
  await expect(page.getByText('Daftardan mashq')).toBeVisible();
  await solve(1);
  await expect(page.getByRole('heading', { name: "Bugun 1 katak to'ldi" })).toBeVisible();
  await page.goto('/profile');
  // Fayl, imtihon, 20 savolli xatosiz varaq va kun muhri
  await expect(page.getByRole('region', { name: 'Muhrlar' })).toContainText('4 / 12');
  await noSideScroll(page);
  expect(errors).toEqual([]);
});

test('mehmon ochadigan sahifalar yon tomonga surilmaydi', async ({ page }) => {
  for (const url of ['/', '/library', '/pricing', '/login', '/oferta', '/privacy', '/refund', '/contacts', '/bunday-sahifa-yoq']) {
    await page.goto(url);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await noSideScroll(page);
  }
});
