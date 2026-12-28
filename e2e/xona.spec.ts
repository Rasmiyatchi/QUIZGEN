/** v6/F5 qabuli: xonani ochgan odam muddat qo'yadi, tahlilni ko'radi, Excel va yangi test oladi; qatnashchi va begona buni ko'rmaydi. */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import JSZip from 'jszip';
import jwt from 'jsonwebtoken';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const db = <T>(use: (d: any) => T): T => {
  const d = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { return use(d); } finally { d.close(); }
};
const QUESTIONS: [string, string[], number][] = [
  ['Yurak nechta kameradan iborat?', ['Ikkita', 'Uchta', "To'rtta", 'Beshta'], 2],
  ['Kislorodni qonda nima tashiydi?', ['Albumin', 'Fibrinogen', 'Globulin', 'Gemoglobin'], 3],
];

interface Person { uid: string; token: string; call: (method: string, url: string, body?: object) => Promise<{ status: number; json: any }> }
function person(name: string, surname?: string): Person {
  const uid = String(Date.now()) + Math.floor(Math.random() * 100_000);
  db((d) => d.prepare('INSERT INTO users (id, first_name, last_name) VALUES (?, ?, ?)').run(uid, name, surname ?? null));
  const token = jwt.sign({ uid, role: 'student', plan: 'free' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  return {
    uid, token,
    call: async (method, url, body) => {
      const r = await fetch(`http://localhost:${process.env.E2E_PORT}${url}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: r.status, json: await r.json() };
    },
  };
}
/** Test va shu testning guruh xonasi. Xonani odatda bot ochadi */
function roomOf(owner: Person, title: string): { quiz: string; room: string } {
  const quiz = randomUUID(), room = randomUUID();
  db((d) => {
    d.prepare("INSERT INTO quizzes (id, user_id, title, total_questions, slug, visibility, status, ticket_no) VALUES (?, ?, ?, ?, ?, 'unlisted', 'published', 1)").run(quiz, owner.uid, title, QUESTIONS.length, `xona-${quiz.slice(0, 8)}`);
    QUESTIONS.forEach(([q, options, right], i) => d.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, order_num) VALUES (?, ?, ?, ?, ?, ?)').run(`${quiz}-${i}`, quiz, q, JSON.stringify(options), right, i));
    d.prepare('INSERT INTO rooms (id, quiz_id, chat_id, created_by) VALUES (?, ?, ?, ?)').run(room, quiz, `-${Date.now()}${Math.floor(Math.random() * 1000)}`, owner.uid);
  });
  return { quiz, room };
}
/** Xonaga kirib, ko'rsatilgan variantlarni belgilab yakunlaydi */
async function solve(p: Person, { quiz, room }: { quiz: string; room: string }, picks: string[]) {
  expect((await p.call('POST', `/api/rooms/${room}/join`)).status).toBe(200);
  const { json } = await p.call('POST', '/api/attempts', { quizId: quiz, mode: 'exam', restart: true });
  const given = json.questions.map((q: any) => q.options.findIndex((o: string) => picks.includes(o)));
  expect((await p.call('POST', `/api/attempts/${json.attempt.id}/finish`, { answersGiven: given, timeSpentSeconds: 65 })).status).toBe(200);
  return json.attempt.id as string;
}

const errors: string[] = [];
async function openAs(browser: Browser, viewport: any, who: Person): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: `http://localhost:${process.env.E2E_PORT}` });
  await context.addInitScript(([token, user]) => {
    localStorage.setItem('quizgen_access_token', token);
    localStorage.setItem('quizgen_user', user);
  }, [who.token, JSON.stringify({ uid: who.uid, displayName: 'Aziza', authType: 'widget', role: 'student' })]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(() => { errors.length = 0; });
test.afterEach(() => expect(errors).toEqual([]));

test("ochgan odam: tahlil, Excel, eng qiyin savollardan yangi test", async ({ browser, viewport }) => {
  const owner = person('Ega');
  const place = roomOf(owner, 'Fiziologiya');
  const [ali, vali, half] = [person('Ali', 'Karimov'), person('Vali'), person('Yarim', 'Yechgan')];
  await Promise.all([solve(ali, place, ["To'rtta", 'Albumin']), solve(vali, place, ['Uchta', 'Albumin'])]);
  await half.call('POST', `/api/rooms/${place.room}/join`);
  const going = (await half.call('POST', '/api/attempts', { quizId: place.quiz, mode: 'exam' })).json.attempt;
  await half.call('PUT', `/api/attempts/${going.id}/answers`, { answersGiven: [0, -1] });

  const page = await openAs(browser, viewport, owner);
  await page.goto(`/room/${place.room}`);
  const part = page.getByRole('region', { name: 'Tahlil' });
  await expect(part).toContainText("O'rtacha natija");
  await expect(part.getByRole('region', { name: 'Kim tugatmagan' })).toContainText(/Yarim Yechgan.*da boshlagan\s*1\/2/s);
  const first = part.getByRole('region', { name: 'Eng qiyin savollar' }).getByRole('listitem').first();
  await expect(first).toContainText('Kislorodni qonda nima tashiydi?');
  await expect(first).toContainText(/100%\s*xato/);
  await expect(first).toContainText(/Ko'p tanlangan xato, 2 kishi\s*A\) Albumin/);
  await expect(first).toContainText(/To'g'ri javob\s*D\) Gemoglobin/);
  // Kim nima deb javob bergani yozilmaydi: ismlar faqat reytingda va tugatmaganlarda
  await expect(part).not.toContainText('Ali');
  await noSideScroll(page);

  const [file] = await Promise.all([page.waitForEvent('download'), part.getByRole('button', { name: 'Excel qilib olish' }).click()]);
  expect(file.suggestedFilename()).toBe('Fiziologiya, natijalar.xlsx');
  const sheet = await (await JSZip.loadAsync(fs.readFileSync(await file.path()))).file('xl/worksheets/sheet1.xml')!.async('string');
  for (const text of ['Ali Karimov', '1:05', 'Tugatmagan']) expect(sheet).toContain(text);

  await part.getByRole('button', { name: 'Xatolardan yangi test' }).click();
  const box = page.getByRole('dialog', { name: 'Yangi test tayyor' });
  await expect(box).toContainText('Fiziologiya: eng qiyin 2 savol');
  await noSideScroll(page);
  await box.getByRole('link', { name: "Yechib ko'rish" }).click();
  await expect(page.getByText('Fiziologiya: eng qiyin 2 savol').first()).toBeVisible();
  await page.context().close();
});

test("muddat: qo'yiladi, xona yopiladi, kechikkan natija kirmaydi va qayta ochilsa kiradi", async ({ browser, viewport }) => {
  const owner = person('Ega');
  const place = roomOf(owner, 'Gistologiya');
  const [early, late] = [person('Erta'), person('Kech')];
  await solve(early, place, ["To'rtta", 'Gemoglobin']);
  await late.call('POST', `/api/rooms/${place.room}/join`);

  // Qatnashchi: natijasini kim ko'rishini oldindan biladi, egasining bo'limini ko'rmaydi
  const guest = await openAs(browser, viewport, person('Yangi'));
  await guest.goto(`/room/${place.room}`);
  await expect(guest.getByText("Natijangizni xona egasi ko'radi")).toBeVisible();
  await expect(guest.getByRole('button', { name: /[Mm]uddat/ })).toHaveCount(0);
  await expect(guest.getByRole('region', { name: 'Tahlil' })).toHaveCount(0);

  const page = await openAs(browser, viewport, owner);
  await page.goto(`/room/${place.room}`);
  await expect(page.getByText("Natijangizni xona egasi ko'radi")).toHaveCount(0);
  await page.getByRole('button', { name: "Muddat qo'yish" }).click();
  const box = page.getByRole('dialog', { name: 'Xona muddati' });
  await box.getByLabel('Kun', { exact: true }).fill('2020-01-01');
  await box.getByRole('button', { name: 'Saqlash' }).click();
  await expect(box.getByRole('alert')).toHaveText('Hozirgi vaqtdan keyingi kun va soatni tanlang.');
  await box.getByRole('button', { name: '3 kun' }).click();
  await noSideScroll(page);
  await box.getByRole('button', { name: 'Saqlash' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText(/^Muddat: .+ gacha\.$/)).toBeVisible();
  await page.getByRole('button', { name: "Muddatni o'zgartirish" }).click();
  await box.getByRole('button', { name: 'Hozir yopish' }).click();
  await expect(page.getByText(/da yopilgan, reyting o'zgarmaydi/)).toBeVisible();

  // Sahifasi eski holatda qolgan odam ham kira olmaydi
  await guest.getByRole('button', { name: 'Imtihonni boshlash' }).click();
  await expect(guest.getByText("Xona yopilgan, reytingga yangi natija qo'shilmaydi.")).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Testni yechish' })).toBeVisible();

  // Vaqt bir soniya aniqlikda yoziladi: kech tugagani aniq keyin bo'lsin
  db((d) => d.prepare('UPDATE rooms SET closes_at = closes_at - 2000 WHERE id = ?').run(place.room));
  const attempt = await solve(late, place, ["To'rtta", 'Gemoglobin']);
  const l = await openAs(browser, viewport, late);
  await l.goto(`/result/${attempt}`);
  await expect(l.getByRole('link', { name: /Xona yopilgan.*reytingga kirmadi/s })).toBeVisible();
  await noSideScroll(l);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Kim tugatmagan' })).toContainText(/Muddatdan keyin tugatgan\s*Kech/);
  await page.getByRole('button', { name: 'Xonani qayta ochish' }).click();
  await page.getByRole('dialog', { name: 'Xonani qayta ochish' }).getByRole('button', { name: 'Muddatsiz ochish' }).click();
  await expect(page.getByRole('region', { name: 'Reyting' }).getByRole('listitem')).toHaveCount(2);
  await l.reload();
  await expect(l.getByText("Guruhda 2-o'rin")).toBeVisible();
  await Promise.all([page, guest, l].map((p) => p.context().close()));
});

test("besh kishidan ko'p yechgan xonada tahlil Pro tarifida", async ({ browser, viewport }) => {
  const owner = person('Ega');
  const place = roomOf(owner, 'Anatomiya');
  await Promise.all(Array.from({ length: 6 }, (_, i) => solve(person(`Talaba${i}`), place, ['Uchta', 'Gemoglobin'])));
  const page = await openAs(browser, viewport, owner);
  await page.goto(`/room/${place.room}`);
  const part = page.getByRole('region', { name: 'Tahlil' });
  await expect(part).toContainText('bu xonada 6 kishi yechdi');
  await expect(part.getByRole('button')).toHaveCount(0);
  await expect(part.getByRole('link', { name: "Tariflarni ko'rish" })).toHaveAttribute('href', '/pricing');
  await expect(page.getByRole('button', { name: "Muddat qo'yish" })).toBeVisible();
  await noSideScroll(page);
  await page.context().close();
});
