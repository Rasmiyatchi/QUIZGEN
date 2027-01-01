/** v5 F6 qabuli: Mini App oqimi ?tma=mock bilan (src/dev/tma-mock.ts). initData haqiqiydagidek bot tokeni bilan imzolanadi. */
import { expect, test, type Page } from '@playwright/test';
import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { png } from '../tests/helpers/images.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const HOUR = 3600;

const QUESTIONS: [string, string[], number][] = [
  ['Yurak nechta kameradan iborat?', ['Ikkita', 'Uchta', "To'rtta", 'Beshta'], 2],
  ['Insulin qaysi hujayralarda ishlab chiqariladi?', ['Alfa', 'Beta', 'Delta', 'Atsinar'], 1],
  ['Kislorodni qonda nima tashiydi?', ['Albumin', 'Fibrinogen', 'Globulin', 'Gemoglobin'], 3],
];
const UNCLEAR = 1;
const FILE = QUESTIONS.map(([q, options, right], i) => [q, ...options.map((o, k) => (k === right && i !== UNCLEAR ? '#' : '') + o)].join('\n====\n')).join('\n++++\n');

/** start: havoladagi startapp, Telegram uni ham imzolaydi */
function signed(id: number, ageSeconds = 0, start?: string): string {
  const data: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000) - ageSeconds), query_id: randomUUID(), user: JSON.stringify({ id, first_name: 'Aziza' }), ...(start && { start_param: start }) };
  const check = Object.keys(data).sort().map((k) => `${k}=${data[k]}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(process.env.E2E_BOT_TOKEN!).digest();
  return new URLSearchParams({ ...data, hash: crypto.createHmac('sha256', key).update(check).digest('hex') }).toString();
}
const newId = () => Number(String(Date.now()).slice(-8) + crypto.randomInt(100));

function db<T>(use: (d: any) => T): T {
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'mini-app', 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { return use(d); } finally { d.close(); }
}
/** Foydalanuvchi, pullik tarif va testi bor */
function seed(id: number): string {
  const quiz = randomUUID();
  db((d) => {
    d.prepare("INSERT INTO users (id, first_name) VALUES (?, 'Aziza')").run(String(id));
    d.prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at) VALUES (?, ?, 'pro', ?, ?)").run(randomUUID(), String(id), Date.now() - 1000, Date.now() + 86_400_000);
    d.prepare("INSERT INTO quizzes (id, user_id, title, total_questions, slug, visibility, status, ticket_no) VALUES (?, ?, 'Fiziologiya', ?, ?, 'unlisted', 'published', 1)").run(quiz, String(id), QUESTIONS.length, `fiziologiya-${quiz.slice(0, 6)}`);
    QUESTIONS.forEach(([q, options, right], i) => d.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer) VALUES (?, ?, ?, ?, ?)').run(`${quiz}-${i}`, quiz, q, JSON.stringify(options), right));
  });
  return quiz;
}

/** Boshlash oynasi chiqadigan test: savoli ko'p */
function seedBig(id: number, n = 40): string {
  const quiz = seed(id);
  db((d) => {
    for (let i = QUESTIONS.length; i < n; i++) d.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, order_num) VALUES (?, ?, ?, ?, 0, ?)').run(`${quiz}-${i}`, quiz, `${i + 1}-tushuncha nima?`, JSON.stringify([`Ma'no ${i + 1}`, `Boshqa ${i + 1}`]), i);
    d.prepare('UPDATE quizzes SET total_questions = ? WHERE id = ?').run(n, quiz);
  });
  return quiz;
}

/** Mini App'ni ochadi: bot tugmasi yoki havola bosilgandagidek */
async function open(page: Page, id: number, o: { start?: string; theme?: string; version?: string; age?: number; path?: string } = {}) {
  const q = new URLSearchParams({ tma: 'mock', tmaAuth: signed(id, o.age, o.start), ...(o.start && { tmaStart: o.start }), ...(o.theme && { tmaTheme: o.theme }), ...(o.version && { tmaVersion: o.version }) });
  await page.goto(`${o.path ?? '/'}?${q}`);
}
const tg = (page: Page) => ({
  main: page.locator('[data-tg=main]'), second: page.locator('[data-tg=secondary]'), back: page.locator('[data-tg=back]'),
  calls: () => page.evaluate(() => (window as any).tmaMock.calls as string[]),
  handlers: () => page.evaluate(() => Object.values((window as any).tmaMock.handlers as Record<string, Set<unknown>>).map((s) => s.size)),
});
const nav = (page: Page) => page.getByRole('navigation', { name: 'Asosiy menyu' });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** n-savolga javob beradi. Telegram tugmasidan keyin savol darhol almashmaydi, shuning uchun avval o'sha savol chiqishi kutiladi */
async function answer(page: Page, n: number, choose: (right: string, options: string[]) => string) {
  await expect(page.getByText(`SAVOL № ${n}`)).toBeVisible();
  const text = await page.getByRole('heading', { level: 1 }).innerText();
  const [, options, right] = QUESTIONS.find(([q]) => text.includes(q))!;
  await page.getByRole('button', { name: choose(options[right], options) }).click();
}
const wrong = (right: string, options: string[]) => options.find((o) => o !== right)!;

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  // Vite'ning o'zi: HMR o'chiq, uning soketi ochilmaydi
  page.on('pageerror', (e) => { if (e.message !== 'WebSocket closed without opened.') errors.push(e.message); });
  page.on('console', (m) => { if (m.text().startsWith('[tma]')) errors.push(m.text()); });
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
});
test.afterEach(() => expect(errors).toEqual([]));

test('fayldan natijagacha, hammasi Telegram tugmalari bilan', async ({ page }) => {
  const id = newId(), t = tg(page);
  await open(page, id);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Birinchi testingizni yuklang');
  await expect(nav(page)).toBeVisible();
  await expect(t.main).toBeHidden();
  await noSideScroll(page);

  // Tekshirish: pastki menyu ham, veb tugmalar ham yo'q
  await page.getByTestId('file').setInputFiles({ name: 'Fiziologiya.txt', mimeType: 'text/plain', buffer: Buffer.from(FILE) });
  await expect(t.main).toHaveText('Hozircha 2 tasi bilan boshlash');
  await expect(nav(page)).toHaveCount(0);
  await expect(page.getByText('Orqaga', { exact: true })).toHaveCount(1); // Telegram'niki
  await page.getByRole('button', { name: QUESTIONS[UNCLEAR][1][QUESTIONS[UNCLEAR][2]] }).click();
  await expect(t.main).toHaveText('Testni boshlash');
  await noSideScroll(page);
  await t.main.click();

  // Test: belgilash ikkinchi tugmada, yopishdan oldin Telegram so'raydi
  await expect(page).toHaveURL(/\/quiz\//);
  await expect(t.second).toHaveText('Belgilash');
  await t.second.click();
  await expect(t.second).toHaveText('Belgilandi');
  await expect(nav(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Keyingi|Yakunlash|Belgilash)/ }).and(page.locator('#root *'))).toHaveCount(0);
  await noSideScroll(page);
  for (let i = 0; i < QUESTIONS.length; i++) {
    await answer(page, i + 1, i === 0 ? wrong : (right) => right);
    await expect(t.main).toHaveText(i < QUESTIONS.length - 1 ? 'Keyingi savol' : 'Yakunlash');
    await t.main.click();
    if (i === 0) { // ilova yopilib ochilsa, shu joydan davom etadi
      await expect(page.getByText('SAVOL № 2')).toBeVisible();
      await page.reload();
      await expect(page.getByText('SAVOL № 2')).toBeVisible();
    }
  }

  // Natija
  await expect(page).toHaveURL(/\/result\//);
  await expect(page.getByRole('img', { name: "Natija: 67 foiz, 3 tadan 2 ta to'g'ri" })).toBeVisible();
  await expect(t.main).toHaveText('1 xatoni takrorlash');
  await expect(t.second).toHaveText('Ulashish');
  await noSideScroll(page);
  await t.second.click();
  await expect.poll(t.calls).toContain('shareMessage tayyor-xabar');
  const calls = await t.calls();
  for (const pair of [['confirm on', 'confirm off'], ['swipes off', 'swipes on']]) {
    const count = pair.map((c) => calls.filter((x) => x.trim() === c).length);
    expect(count[0], pair[0]).toBeGreaterThan(0);
    expect(count[1], pair[1]).toBe(count[0]);
  }
  expect(await t.handlers()).toEqual([1, 1, 1]);

  // Orqaga: bosh sahifada hamma tugma uzilgan
  while (new URL(page.url()).pathname !== '/') { const at = page.url(); await t.back.click(); await expect(page).not.toHaveURL(at); }
  await expect(page.getByText('Bugun nimani takrorlaymiz?')).toBeVisible();
  await expect(t.back).toHaveText('Yopish');
  await expect(t.main).toBeHidden();
  expect(await t.handlers()).toEqual([0, 0, 0]);
});

test("xatolar va o'rganish rejimi: javob darhol, keyin \"avval adashgansiz\" belgisi", async ({ page }) => {
  const id = newId(), quiz = seed(id), t = tg(page);
  await open(page, id, { start: `quiz_${quiz}` });
  await expect(page).toHaveURL(new RegExp(quiz));
  for (let i = 0; i < QUESTIONS.length; i++) { await answer(page, i + 1, i === 0 ? wrong : (right) => right); await t.main.click(); }
  await expect(t.main).toHaveText('1 xatoni takrorlash');

  await page.goto(`/quiz/${quiz}?mode=study`);
  await expect(t.main).toHaveText('Javobni tanlang');
  await expect(t.main).toBeDisabled();
  let marked = 0;
  for (let i = 0; i < QUESTIONS.length; i++) {
    marked += await page.getByText('avval adashgansiz').count();
    await answer(page, i + 1, (right) => right);
    await expect(page.getByText("To'g'ri.")).toBeVisible();
    await expect(t.main).toBeEnabled();
    if (i < QUESTIONS.length - 1) { await t.main.click(); await expect(page.getByText(`SAVOL № ${i + 2}`)).toBeVisible(); }
  }
  expect(marked).toBe(1);

  // Oyna ochiq: sahifaning tugmalari yo'q, "Orqaga" oynani yopadi
  await page.getByRole('button', { name: /Savollar xaritasini ochish/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(t.main).toBeHidden();
  await t.back.dispatchEvent('click');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(t.main).toHaveText('Yakunlash');
});

test('boshlash oynasi: Telegram tugmalari, savol soni, yarmida boshqa sozlama', async ({ page }) => {
  const id = newId(), quiz = seedBig(id), t = tg(page);
  await open(page, id, { start: `quiz_${quiz}` });
  await expect(page.getByRole('heading', { name: 'Nechta savol tushsin?' })).toBeVisible();
  await expect(t.main).toHaveText('Imtihonni boshlash');
  await expect(t.second).toHaveText("O'rganish");
  await expect(page.getByRole('button', { name: 'Imtihonni boshlash' })).toHaveCount(await t.main.count());
  await noSideScroll(page);
  await page.getByRole('button', { name: '20', exact: true }).click();
  await expect(page.getByText('40 savoldan 20 tasi.')).toBeVisible();
  await t.main.click();
  await expect(page.getByRole('region', { name: '1-savol, jami 20 ta' })).toBeVisible();

  // Yarmida oynaga qaytib, hech narsani o'zgartirmasdan imtihonga qaytadi
  const first = await page.getByRole('heading', { level: 1 }).innerText();
  await page.getByRole('button', { name: /Savollar xaritasini ochish/ }).click();
  await page.getByRole('button', { name: 'Boshqa sozlama' }).click();
  await expect(t.main).toHaveText('Imtihonni boshlash');
  await t.back.dispatchEvent('click');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(first);

  // O'rganish shu yerdan: savol soni saqlanib qolgan
  await page.getByRole('button', { name: /Savollar xaritasini ochish/ }).click();
  await page.getByRole('button', { name: 'Boshqa sozlama' }).click();
  await expect(t.second).toHaveText("O'rganish");
  await t.second.click();
  await expect(t.main).toHaveText('Javobni tanlang');
  await expect(page.getByRole('region', { name: '1-savol, jami 20 ta' })).toBeVisible();
});

test("xona o'z sozlamasi bilan: hammaga bir xil son", async ({ page }) => {
  const id = newId(), t = tg(page), quiz = seedBig(newId()), room = seedRoom(quiz);
  db((d) => d.prepare('UPDATE rooms SET count = 20, minutes = 15 WHERE id = ?').run(room));
  await open(page, id, { start: `room_${room}` });
  await expect(page.getByText("40 savoldan 20 tasi, 15 daqiqa. Savollar soni hammada bir xil, o'zi esa har kimda har xil tushadi.")).toBeVisible();
  await t.main.click();
  await expect(page.getByRole('region', { name: '1-savol, jami 20 ta' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^1[45]:/);
  // Xonada sozlamani odam o'zi o'zgartirmaydi
  await page.getByRole('button', { name: /Savollar xaritasini ochish/ }).click();
  await expect(page.getByRole('button', { name: 'Boshqa sozlama' })).toHaveCount(0);
});

test("rasmli savol: bosilsa oynada ochiladi, Telegram'ning orqaga tugmasi oynani yopadi", async ({ page }) => {
  const id = newId(), quiz = seed(id), t = tg(page);
  const media = path.join(process.env.E2E_DATA_DIR!, 'mini-app', 'media');
  fs.mkdirSync(media, { recursive: true });
  const add = (question: number, slot: string, w: number, h: number) => {
    const file = `${crypto.randomBytes(16).toString('hex')}.png`;
    fs.writeFileSync(path.join(media, file), png(w, h, [40, 80, 160]));
    db((d) => {
      d.prepare("INSERT INTO media_files (file, sha256, mime, width, height, bytes, created_at) VALUES (?, ?, 'image/png', ?, ?, 1, 0)").run(file, file, w, h);
      d.prepare('INSERT INTO question_media (question_id, slot, file) VALUES (?, ?, ?)').run(`${quiz}-${question}`, slot, file);
    });
  };
  add(0, 'question', 1400, 300);
  add(0, '2', 200, 700);
  await open(page, id, { path: `/quiz/${quiz}` });
  const picture = page.getByRole('img', { name: 'Savol rasmi' });
  await expect(picture).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.images].filter((x) => !x.naturalWidth).length)).toBe(0);
  await noSideScroll(page);
  await page.getByRole('button', { name: /^Savol rasmi/ }).click();
  await expect(page.getByRole('dialog', { name: 'Savol rasmi' })).toBeVisible();
  await t.back.dispatchEvent('click');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('SAVOL № 1')).toBeVisible();
  await page.getByRole('img', { name: 'C variant rasmi' }).click();
  await expect(page.getByRole('button', { pressed: true }).filter({ has: page.getByRole('img', { name: 'C variant rasmi' }) })).toHaveCount(1);
});

test("izoh: natijada yoziladi, oynani Telegram'ning orqaga tugmasi yopadi, o'rganishda javobdan keyin chiqadi", async ({ page }) => {
  const id = newId(), t = tg(page), quiz = seed(id);
  await open(page, id, { theme: 'dark', path: `/quiz/${quiz}` });
  for (let i = 0; i < QUESTIONS.length; i++) {
    await answer(page, i + 1, wrong);
    await expect(t.main).toHaveText(i < QUESTIONS.length - 1 ? 'Keyingi savol' : 'Yakunlash');
    await t.main.click();
  }
  await expect(page).toHaveURL(/\/result\//);
  const list = page.getByRole('region', { name: 'Savollar', exact: true }), first = list.getByRole('listitem').filter({ hasText: QUESTIONS[0][0] });
  await first.getByRole('button', { name: 'Izoh yozish' }).click();
  // Oyna turganda asosiy tugma yo'q, "orqaga" sahifani emas, oynani yopadi
  const box = page.getByRole('dialog');
  await expect(t.main).toBeHidden();
  await t.back.dispatchEvent('click');
  await expect(box).toHaveCount(0);
  await expect(page).toHaveURL(/\/result\//);
  await first.getByRole('button', { name: 'Izoh yozish' }).click();
  await box.getByRole('textbox').fill("Ikki bo'lmacha, ikki qorincha.");
  await box.getByRole('button', { name: 'Saqlash' }).click();
  await expect(first).toContainText("Ikki bo'lmacha, ikki qorincha.");
  // O'z testi: "Javob xato" dan keyin tuzatish sahifasi
  await first.getByRole('button', { name: 'Javob xato' }).click();
  await box.getByRole('button', { name: "To'g'ri javob variantlarda yo'q" }).click();
  await noSideScroll(page);
  await box.getByRole('button', { name: 'Belgilash' }).click();
  await first.getByRole('link', { name: 'Javobni tuzatish' }).click();
  const block = page.getByRole('region', { name: 'Javobi xato deyilgan savollar' });
  await expect(block).toContainText("1 kishi: to'g'ri javob variantlarda yo'q");
  await noSideScroll(page);
  await block.getByRole('button', { name: "Hozirgi javob to'g'ri" }).click();
  await expect(block).toContainText('Javob joyida qoldi.');

  await page.goto(`/quiz/${quiz}?mode=study`);
  await expect(page.getByText('SAVOL № 1')).toBeVisible();
  await expect(page.getByText("Ikki bo'lmacha")).toHaveCount(0);
  await answer(page, 1, (right) => right);
  await expect(page.getByText("Ikki bo'lmacha")).toBeVisible();
  await noSideScroll(page);
});

test('kartochka: "Bilaman" va "Yana ko\'rsat"', async ({ page }) => {
  const id = newId(), quiz = seed(id), t = tg(page);
  await open(page, id);
  await expect(page.getByText('Testlarim')).toBeVisible();
  await page.getByRole('link', { name: /Kartochkalar/ }).click();
  await expect(page).toHaveURL(`/flashcards/${quiz}`);
  await expect(t.main).toHaveText('Bilaman');
  await expect(t.second).toHaveText("Yana ko'rsat");
  await expect(nav(page)).toHaveCount(0);
  await noSideScroll(page);
  await t.second.click();
  await t.main.click();
  await t.main.click();
  await expect(page.getByText("3 ta kartochka ko'rildi.")).toBeVisible();
  await expect(t.main).toBeHidden();
  await expect.poll(() => db((d) => d.prepare('SELECT box FROM flashcard_progress WHERE user_id = ? ORDER BY box').all(String(id)).map((r: any) => r.box))).toEqual([0, 1, 1]);
});

test("tarif: narx asosiy tugmada, Click tashqi brauzerda ochiladi, qaytganda obuna yangilanadi", async ({ page }) => {
  const id = newId(), t = tg(page);
  await open(page, id, { start: 'pay_pro' });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(t.main).toBeHidden();
  await page.getByRole('dialog').getByRole('button', { name: 'Bekor qilish' }).click();
  await expect(t.main).toHaveText(/^\d[\d\s]*\sso'm\sto'lash$/);
  await expect(nav(page)).toHaveCount(0);
  await noSideScroll(page);

  await t.main.click();
  await page.getByRole('dialog').getByRole('button', { name: "To'lash" }).click();
  await expect.poll(async () => (await t.calls()).filter((c) => c.startsWith('openLink https://my.click.uz/')).length).toBe(1);
  await expect(page).toHaveURL('/pricing');
  // Odam brauzerda to'ladi, to'lov tizimi xabari keldi va u ilovaga qaytdi
  db((d) => {
    d.prepare("UPDATE orders SET status = 'completed' WHERE user_id = ?").run(String(id));
    d.prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at) VALUES (?, ?, 'pro', ?, ?)").run(randomUUID(), String(id), Date.now() - 1000, Date.now() + 86_400_000);
  });
  const asked = page.waitForRequest('**/api/subscriptions/status', { timeout: 2000 });
  await page.evaluate(() => (window as any).tmaMock.emit('activated'));
  await asked;
  await expect(page.getByText(/^To'lov qabul qilindi/)).toBeVisible();
});

test("Stars: narx Stars'da, oyna ilovaning o'zida ochiladi, tarifni server tasdig'i ochadi", async ({ page }) => {
  const id = newId(), t = tg(page);
  // Usul serverda o'chiq (DEC-028): sozlama va havola shu yerda beriladi, buyurtma esa haqiqiy
  await page.route('**/api/payments/config', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), stars: { pro: 250 } } }); });
  await page.route('**/api/payments/checkout/stars', (r) => r.fulfill({ json: { success: true, redirectUrl: 'https://t.me/$sinov' } }));
  await open(page, id, { start: 'pay_pro' });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('250 Stars')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /Telegram Stars/ })).toBeChecked();
  // Odam oynani yopdi: hech narsa bo'lmagan, qayta to'lasa bo'ladi
  await page.evaluate(() => { (window as any).tmaMock.invoice.status = 'cancelled'; });
  const pay = dialog.getByRole('button', { name: "To'lash" });
  await pay.click();
  await expect.poll(t.calls).toContain('openInvoice https://t.me/$sinov');
  await expect(pay).toBeEnabled();
  await page.evaluate(() => { (window as any).tmaMock.invoice.status = 'paid'; });
  await pay.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^To'lov tasdig'ini kutyapmiz/)).toBeVisible();
  const orders = () => db((d) => d.prepare('SELECT status, payment_method FROM orders WHERE user_id = ?').all(String(id)).map((o: any) => ({ ...o })));
  expect(orders()).toEqual([{ status: 'pending', payment_method: 'stars' }]); // ikki urinish, bitta buyurtma
  db((d) => d.prepare("UPDATE orders SET status = 'completed' WHERE user_id = ?").run(String(id)));
  await expect(page.getByText(/^To'lov qabul qilindi/)).toBeVisible();
});

test("eski Telegram'da Stars taklif qilinmaydi", async ({ page }) => {
  await page.route('**/api/payments/config', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), stars: { pro: 250 } } }); });
  await open(page, newId(), { start: 'pay_pro', version: '6.0' });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Telegram Stars')).toHaveCount(0);
});

/** Guruh xonasi: ichida bitta odamning natijasi bor */
function seedRoom(quiz: string): string {
  const room = randomUUID().replace(/-/g, '').slice(0, 16), rival = String(newId()), attempt = randomUUID();
  db((d) => {
    d.prepare("INSERT INTO users (id, first_name) VALUES (?, 'Madina')").run(rival);
    d.prepare('INSERT INTO rooms (id, quiz_id, chat_id, message_id) VALUES (?, ?, ?, 0)').run(room, quiz, `-100${newId()}`);
    d.prepare("INSERT INTO attempts (id, user_id, quiz_id, mode, status, score, total, percentage, answers_given, completed_at) VALUES (?, ?, ?, 'exam', 'completed', 3, 3, 80, '[]', datetime('now'))").run(attempt, rival, quiz);
    d.prepare("INSERT INTO room_results (room_id, user_id, attempt_id, percentage, completed_at) VALUES (?, ?, ?, 80, datetime('now'))").run(room, rival, attempt);
  });
  return room;
}

test('guruh xonasi: havoladan kirish, imtihon, guruhdagi o\'rin, eslatmani yoqish', async ({ page }) => {
  const id = newId(), t = tg(page), quiz = seed(newId()), room = seedRoom(quiz);
  await open(page, id, { start: `room_${room}` });
  await expect(page).toHaveURL(`/room/${room}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fiziologiya');
  await expect(page.getByText(/Reytingga birinchi imtihoningiz kiradi\. Ismingiz va natijangiz guruhda ko'rinadi\./)).toBeVisible();
  await expect(t.main).toHaveText('Imtihonni boshlash');
  await expect(nav(page)).toHaveCount(0);
  await noSideScroll(page);

  await t.main.click();
  await expect(page).toHaveURL(`/quiz/${quiz}?mode=exam`);
  for (let i = 0; i < QUESTIONS.length; i++) {
    await answer(page, i + 1, i === 0 ? wrong : (right) => right);
    await expect(t.main).toHaveText(i < QUESTIONS.length - 1 ? 'Keyingi savol' : 'Yakunlash');
    await t.main.click();
  }
  const place = page.getByRole('link', { name: /Guruhda 2-o'rin/ });
  await expect(place).toContainText('Madinadan 13% orqadasiz.');

  // Eslatma standart holatda o'chiq, faqat odam o'zi yoqadi
  await page.getByRole('button', { name: 'Eslatmani yoqish' }).click();
  const dialog = page.getByRole('dialog');
  await expect(t.main).toBeHidden();
  await dialog.getByLabel(/^Vaqti/).selectOption('07:30');
  await dialog.getByRole('button', { name: 'Yoqish' }).click();
  await expect(page.getByText(/^(Bugun|Ertaga) 07:30 da bot 1 ta xatoingizni yuboradi\./)).toBeVisible();
  await noSideScroll(page);

  await place.click();
  await expect(page.getByText("Siz 2-o'rindasiz, 67%")).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Aziza (siz)' })).toContainText('67%');
  await expect(t.main).toHaveText('Yana yechish');
  await t.back.click();
  await expect(page).toHaveURL(/\/result\//);

  await page.goto('/rooms');
  await expect(page.getByRole('link', { name: /Fiziologiya.*2 kishi yechdi.*67%.*2-o'rin/ })).toBeVisible();
  await page.goto('/profile');
  await expect(page.getByText(/Bot har kuni 07:30 da/)).toBeVisible();
  expect(db((d) => ({ ...d.prepare('SELECT enabled, send_at FROM reminders WHERE user_id = ?').get(String(id)) }))).toEqual({ enabled: 1, send_at: '07:30' });
});

test("bot yoza olmasa, ilova Telegram'dan ruxsat so'raydi va eslatma yonadi", async ({ page }) => {
  const id = newId(), t = tg(page);
  let closed = true;
  await page.route('**/api/me/reminder', (r) => {
    if (r.request().method() !== 'PUT' || !closed) return r.continue();
    closed = false;
    return r.fulfill({ status: 409, json: { error: 'Bot sizga yoza olmayapti.', code: 'BOT_CLOSED' } });
  });
  await open(page, id, { path: '/profile' });
  await page.getByRole('button', { name: 'Yoqish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yoqish' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/Bot har kuni 09:00 da/)).toBeVisible();
  expect(await t.calls()).toContain('requestWriteAccess');
});

test('sessiya taqvimi: imtihon qo\'shiladi, "Imtihongacha 12 kun", keyin o\'chiriladi', async ({ page }) => {
  const id = newId();
  seed(id);
  await open(page, id);
  const day = new Date(Date.now() + (5 + 24 * 12) * 3_600_000).toISOString().slice(0, 10); // Toshkent bo'yicha 12 kundan keyin
  await page.getByRole('button', { name: "Imtihon sanasini qo'shish" }).click();
  await page.getByRole('dialog').getByRole('button', { name: "Imtihon sanasini qo'shish" }).click();
  await page.getByLabel(/^Shu fanning testi/).selectOption({ label: 'Fiziologiya' });
  await expect(page.getByLabel('Fan nomi')).toHaveValue('Fiziologiya');
  await page.getByLabel('Imtihon sanasi').fill(day);
  await page.getByRole('button', { name: 'Saqlash' }).click();
  await expect(page.getByRole('dialog', { name: 'Yangi imtihon' })).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Yopish' }).click();
  const card = page.getByRole('region', { name: 'Sessiya taqvimi' });
  await expect(card.getByText('12 kun', { exact: true })).toBeVisible();
  await noSideScroll(page);
  await card.getByRole('button', { name: /^Fiziologiya, / }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Fiziologiya/ }).click();
  await page.getByRole('button', { name: "O'chirish" }).click();
  await expect(page.getByRole('dialog', { name: "Imtihonni o'zgartirish" })).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Fiziologiya/ })).toHaveCount(0);
});

test('imtihon rejasi: bosh sahifadagi karta, bugungi mashq Telegram tugmalari bilan, katak daftar', async ({ page }) => {
  const id = newId(), t = tg(page), quiz = seedBig(id, 40);
  const day = new Date(Date.now() + (5 + 24 * 10) * 3_600_000).toISOString().slice(0, 10); // Toshkent bo'yicha 10 kundan keyin
  db((d) => d.prepare("INSERT INTO exams (id, user_id, title, exam_date, quiz_id) VALUES (?, ?, 'Fiziologiya', ?, ?)").run(randomUUID(), String(id), day, quiz));
  await open(page, id);
  const plan = page.getByRole('region', { name: 'Fiziologiya: bugungi reja' });
  await expect(plan.getByText('10 kun qoldi. 40 savol, hali boshlanmagan. Bugun 4 ta.')).toBeVisible();
  await noSideScroll(page);
  await plan.getByRole('link', { name: 'Bugungi mashq' }).click();
  await expect(page.getByText('Bugungi mashq')).toBeVisible();
  for (let i = 1; i <= 4; i++) {
    await expect(page.getByText(`SAVOL № ${i}`)).toBeVisible();
    await expect(t.main).toHaveText('Javobni tanlang');
    await page.getByRole('main').getByRole('button').nth(1).click(); // 0 — savollar xaritasi, 1 — birinchi variant
    await expect(t.main).toHaveText(i < 4 ? 'Keyingi savol' : 'Yakunlash');
    await t.main.click();
  }
  await expect(page).toHaveURL(/\/result\//);
  await expect(page.getByRole('region', { name: 'Katak daftar' })).toContainText('0 / 40');
  await noSideScroll(page);
  await page.goto('/');
  await expect(plan.getByRole('listitem').filter({ hasText: '4 ta yangi savol' })).toContainText('bajarildi');

  // Katak barmoq bilan tanlanadi, qatoridan mashq ochiladi
  await plan.getByRole('slider', { name: 'Savolni tanlash' }).click({ position: { x: 5, y: 5 } });
  await expect(plan.getByText('1-savol', { exact: true })).toBeVisible();
  await expect(plan.getByText(QUESTIONS[0][0])).toBeVisible();
  await plan.getByRole('link', { name: /^1–\d+ oralig'idan mashq$/ }).click();
  await expect(page.getByText('Daftardan mashq')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(QUESTIONS[0][0]);
});

test('xonani ochgan odam: Excel bot chatiga boradi, muddat oynasida Telegram tugmasi yashirinadi', async ({ page }) => {
  const id = newId(), t = tg(page), quiz = seed(id), room = seedRoom(quiz);
  db((d) => d.prepare('UPDATE rooms SET created_by = ? WHERE id = ?').run(String(id), room));
  await open(page, id, { start: `room_${room}` });
  const part = page.getByRole('region', { name: 'Tahlil' });
  await expect(part).toContainText("O'zingizdan boshqa kamida 2 kishi yechgach chiqadi");
  await expect(t.main).toHaveText('Imtihonni boshlash');
  await noSideScroll(page);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/results.xlsx'));
  await part.getByRole('button', { name: 'Excel qilib olish' }).click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByText('Excel fayl bot bilan chatingizga yuborildi.')).toBeVisible();
  await page.getByRole('button', { name: "Muddat qo'yish" }).click();
  await expect(t.main).toBeHidden();
  await page.getByRole('dialog').getByRole('button', { name: 'Hozir yopish' }).click();
  await expect(page.getByText(/da yopilgan, reyting o'zgarmaydi/)).toBeVisible();
  await expect(t.main).toHaveText('Testni yechish');
});

test('startapp: noto\'g\'ri havola bosh sahifani ochadi, /login hech qachon ko\'rinmaydi', async ({ page }) => {
  const id = newId();
  for (const start of ['room_', '../admin', 'quiz_']) {
    await open(page, id, { start });
    await expect(page.getByText('Birinchi testingizni yuklang')).toBeVisible();
  }
  await page.goto('/login?next=/library');
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Birinchi testingizni yuklang')).toBeVisible();
});

test("do'st taklifi: havola bilan kirgan yangi odam hisobga yoziladi, taklif Telegram'da yuboriladi", async ({ page }) => {
  const mine = newId(), friend = newId(), code = `do${randomUUID().slice(0, 8)}`, t = tg(page);
  seed(mine);
  db((d) => d.prepare('UPDATE users SET ref_code = ? WHERE id = ?').run(code, String(mine)));
  await open(page, friend, { start: `ref_${code}` });
  await expect(page.getByText('Birinchi testingizni yuklang')).toBeVisible();
  expect(db((d) => d.prepare('SELECT referrer_id AS r, qualified_at AS q FROM referrals WHERE friend_id = ?').get(String(friend)))).toEqual({ r: String(mine), q: null });

  await page.context().clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await open(page, mine, { path: '/profile' });
  const invite = page.getByRole('region', { name: "Do'st taklif qilish" });
  await expect(invite).toContainText(code);
  await expect(invite).toContainText("3 ta do'stdan 0 tasi test yechdi");
  await expect(invite).toContainText('Kirgan, hali test yechmagan: 1');
  await invite.getByRole('button', { name: 'Telegramda yuborish' }).click();
  await expect.poll(async () => (await t.calls()).filter((c) => c.startsWith('openTelegramLink https://t.me/share/url') && c.includes(code)).length).toBe(1);
  await noSideScroll(page);
});

test('initData 24 soatdan eski: "Yopib, qayta oching"', async ({ page }) => {
  const t = tg(page);
  await open(page, newId(), { age: 25 * HOUR, path: '/library' });
  await expect(page.getByText('Ilova uzoq ochiq turibdi. Yopib, qayta oching.')).toBeVisible();
  await expect(page.getByRole('link')).toHaveCount(0);
  await page.locator('#root').getByRole('button', { name: 'Yopish' }).click();
  expect(await t.calls()).toContain('close');
});

test('token eskirsa, sessiya initData bilan jimgina yangilanadi', async ({ page }) => {
  const id = newId();
  seed(id);
  let logins = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/auth/tma')) logins++; });
  await open(page, id);
  await expect(page.getByText('Testlarim')).toBeVisible();
  const before = logins;
  let refused = false;
  await page.route('**/api/me/dashboard', (r) => { if (refused) return r.continue(); refused = true; return r.fulfill({ status: 401, json: { error: 'eskirgan' } }); });
  await nav(page).getByRole('link', { name: 'Guruhlar' }).click();
  await nav(page).getByRole('link', { name: 'Bosh' }).click();
  await expect(page.getByText('Testlarim')).toBeVisible();
  expect([refused, logins - before]).toEqual([true, 1]);
});

/**
 * Telegram Web ilovani o'z sahifasidagi iframe'da ochadi. Bu yerda ham sahifa web.telegram.org, ilova esa boshqa saytdan:
 * brauzer SameSite cookie'ni o'zi bermaydi, qattiq sozlangan brauzer esa localStorage'ni ham yopadi.
 */
test("Telegram Web iframe'i: cookie ham, localStorage ham yo'q, test oxirigacha yechiladi", async ({ page, baseURL }) => {
  const id = newId(), quiz = seed(id);
  const seen: { path: string; cookie: boolean; signed: boolean; status: number }[] = [];
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (u.origin !== baseURL || !u.pathname.startsWith('/api/') || u.pathname === '/api/config') return;
    const headers = await r.request().allHeaders();
    seen.push({ path: u.pathname, cookie: Boolean(headers.cookie), signed: Boolean(headers.authorization), status: r.status() });
  });
  await page.addInitScript(() => {
    if (window === window.top) return;
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('yopiq', 'SecurityError'); } });
  });
  // Chrome internetdagi sahifaga localhost'ni ochishga ruxsatsiz yo'l qo'ymaydi. Haqiqiy saytda bunday to'siq yo'q
  await page.context().grantPermissions(['local-network-access'], { origin: 'https://web.telegram.org' });
  const q = new URLSearchParams({ tma: 'mock', tmaAuth: signed(id) });
  await page.route('https://web.telegram.org/**', (r) => r.fulfill({ contentType: 'text/html', body: `<meta name="viewport" content="width=device-width"><body style="margin:0"><iframe allow="local-network-access" src="${baseURL}/quiz/${quiz}?${q}" style="border:0;width:390px;height:844px"></iframe>` }));
  await page.goto('https://web.telegram.org/k/');

  const app = page.frameLocator('iframe');
  for (let i = 1; i <= QUESTIONS.length; i++) {
    await expect(app.getByText(`SAVOL № ${i}`)).toBeVisible();
    const text = await app.getByRole('heading', { level: 1 }).innerText();
    const [, options, right] = QUESTIONS.find(([x]) => text.includes(x))!;
    await app.getByRole('button', { name: options[right] }).click();
    await app.locator('[data-tg=main]').click();
  }
  await expect(app.getByRole('img', { name: "Natija: 100 foiz, 3 tadan 3 ta to'g'ri" })).toBeVisible();

  expect(await page.context().cookies(baseURL!)).toEqual([]);
  expect(seen.filter((r) => r.cookie)).toEqual([]);
  expect(seen.filter((r) => r.status === 401)).toEqual([]);
  expect(seen.filter((r) => !r.signed).map((r) => r.path)).toEqual(['/api/auth/tma']);
});

/** Bot tokeni faqat shu serverda bor: saytga Telegram orqali kirish ham shu yerda oxirigacha tekshiriladi */
test("saytga kirish: botda tasdiqlangach sahifa o'zi davom etadi, yangilansa ham kirgan holda turadi", async ({ page }) => {
  const id = newId();
  seed(id);
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  await page.goto('/login?next=/profile');
  const code = page.waitForResponse('**/api/auth/telegram-code');
  await page.getByRole('button', { name: 'Telegram orqali kirish' }).click();
  const { token } = await (await code).json();
  // Botda "Ha, bu men" bosildi
  db((d) => d.prepare("UPDATE auth_tokens SET status = 'authorized', user_id = ?, user_data = ? WHERE token = ?").run(String(id), JSON.stringify({ id: String(id), first_name: 'Aziza' }), token));
  await expect(page).toHaveURL('/profile');
  await expect(page.getByRole('heading', { name: 'Aziza' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Aziza' })).toBeVisible();
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie);
  expect(kept).not.toMatch(/eyJ|token/i);
});

test('mavzu Telegram bilan birga almashadi, tugma rangi ham; eski Telegram\'da sahifa tugmani o\'zi chizadi', async ({ page }) => {
  const id = newId(), quiz = seed(id), t = tg(page), html = page.locator('html');
  await open(page, id, { theme: 'dark', start: `quiz_${quiz}` });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(t.main).toHaveCSS('background-color', 'rgb(62, 136, 247)');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.evaluate(() => (window as any).tmaMock.setTheme('light'));
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(t.main).toHaveCSS('background-color', 'rgb(0, 122, 255)');
  expect((await t.calls()).filter((c) => c === 'bottomBar secondary_bg_color').length).toBeGreaterThan(1);

  await open(page, id, { version: '7.0', start: `quiz_${quiz}` });
  await expect(t.main).toBeVisible();
  await expect(t.second).toBeHidden();
  await page.locator('#root').getByRole('button', { name: 'Belgilash' }).click();
  await expect(page.locator('#root').getByRole('button', { name: 'Belgilandi' })).toBeVisible();
  const calls = await t.calls();
  expect(calls.filter((c) => /^(bottomBar|swipes)/.test(c))).toEqual([]);
});

test("promokod havolasi: bepul kun so'raladi va ochiladi; chegirma asosiy tugmada va Click summasida", async ({ page }) => {
  const id = newId(), t = tg(page), free = `TMAK${id}`, off = `TMAF${id}`;
  seed(id);
  db((d) => {
    d.prepare('DELETE FROM subscriptions WHERE user_id = ?').run(String(id));
    for (const [code, type, value, plan] of [[free, 'free_days', 7, null], [off, 'percent', 20, 'pro']]) d.prepare('INSERT INTO promo_codes (id, code, type, value, plan_id, max_uses, current_uses, expires_at, is_active) VALUES (?, ?, ?, ?, ?, 10, 0, 0, 1)').run(code, code, type, value, plan);
  });
  await open(page, id, { start: `promo_${free}` });
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText(/tarifi 7 kunga ochiladi\. Ishlataymi\?/);
  await ask.getByRole('button', { name: 'Ha, ochish' }).click();
  await expect(ask).toContainText(/Ochildi\. .+ gacha\./);
  expect(db((d) => d.prepare("SELECT COUNT(*) AS n FROM subscriptions WHERE user_id = ? AND source = 'promo'").get(String(id)).n)).toBe(1);

  await open(page, id, { start: `promo_${off}` });
  const price = (await (await page.request.get('/api/pricing/plans')).json()).plans.pro.price as number;
  const sum = price - Math.round(price * 0.2);
  await expect(t.main).toHaveText(new RegExp(`${String(sum).replace(/\B(?=(\d{3})+$)/g, '\\s')}\\sso'm to'lash`));
  await t.main.click();
  await page.getByRole('dialog').getByRole('button', { name: "To'lash" }).click();
  await expect.poll(async () => (await t.calls()).join('\n')).toContain(`amount=${sum}`);
  expect(db((d) => d.prepare('SELECT amount FROM orders WHERE user_id = ?').all(String(id))).map((o: any) => o.amount)).toEqual([sum]);
  await noSideScroll(page);
});

test("loyiha muallifi: Profildan ochiladi, Yozish Telegram'ning o'zida ochiladi", async ({ page }) => {
  const id = newId(), t = tg(page);
  seed(id);
  await page.route('**/api/config', async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), hasAbout: true } }));
  await page.route('**/api/about', (r) => r.fulfill({ json: { about: { name: 'Jahongir', bio: 'Loyihani yozganman.', photo: null, telegram: 'jahongir_t', channel: '', links: [] } } }));
  await open(page, id, { path: '/profile' });
  await page.getByRole('link', { name: 'Loyiha haqida' }).click();
  await expect(page.getByRole('heading', { name: 'Jahongir' })).toBeVisible();
  await page.getByRole('link', { name: 'Yozish' }).click();
  await expect.poll(async () => (await t.calls()).filter((c) => c === 'openTelegramLink https://t.me/jahongir_t').length).toBe(1);
  await noSideScroll(page);
});

test("majburiy obuna: kanal Telegram'ning o'zida ochiladi, a'zo bo'lgach fayl o'zi davom etadi", async ({ page }) => {
  const id = newId(), t = tg(page);
  seed(id);
  let joined = false;
  const channels = [{ title: 'QuizGen yangiliklari', url: 'https://t.me/qg_news', kind: 'channel' }];
  await page.route('**/api/generate-quiz', (r) => (joined ? r.fallback() : r.fulfill({ status: 403, json: { error: "Davom etish uchun kanalimizga a'zo bo'ling.", code: 'SUBSCRIBE', channels } })));
  await page.route('**/api/gate/check', (r) => r.fulfill({ json: { joined: true } }));
  await open(page, id, { path: '/create' });
  await page.getByTestId('file').setInputFiles({ name: 'Fiziologiya.txt', mimeType: 'text/plain', buffer: Buffer.from(FILE) });
  await page.getByRole('link', { name: 'QuizGen yangiliklari' }).click();
  await expect.poll(async () => (await t.calls()).filter((c) => c === 'openTelegramLink https://t.me/qg_news').length).toBe(1);
  await noSideScroll(page);
  joined = true;
  await page.getByRole('button', { name: "A'zo bo'ldim" }).click();
  await expect(page).toHaveURL(/\/review\//);
});
