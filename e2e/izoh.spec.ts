/** v6/F3 qabuli: natijada talaba izohi, "Foydali", shikoyat va "Javob xato"; javobni test egasi tuzatadi, eski ball o'zgarmaydi. */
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
const QUESTIONS: [string, string[], number][] = [
  // Fayldagi javob xato: to'g'risi mitoxondriya
  ['Hujayrada energiya qayerda hosil bo\'ladi?', ['Ribosoma', 'Mitoxondriya', 'Yadro', 'Lizosoma'], 0],
  ['Kislorodni qonda nima tashiydi?', ['Albumin', 'Fibrinogen', 'Globulin', 'Gemoglobin'], 3],
];

interface Person { uid: string; token: string; call: (method: string, url: string, body?: object) => Promise<{ status: number; json: any }> }
function person(name: string, role: 'student' | 'admin' = 'student'): Person {
  const uid = String(Date.now()) + Math.floor(Math.random() * 100_000);
  db((d) => {
    d.prepare('INSERT INTO users (id, first_name, role) VALUES (?, ?, ?)').run(uid, name, role);
    d.prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at) VALUES (?, ?, 'pro', ?, ?)").run(randomUUID(), uid, Date.now() - 1000, Date.now() + 86_400_000);
  });
  const token = jwt.sign({ uid, role, plan: 'pro' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  return {
    uid, token,
    call: async (method, url, body) => {
      const r = await fetch(`http://localhost:${process.env.E2E_PORT}${url}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: r.status, json: await r.json() };
    },
  };
}
function quizOf(owner: Person, title: string): string {
  const id = randomUUID();
  db((d) => {
    d.prepare("INSERT INTO quizzes (id, user_id, title, total_questions, slug, visibility, status, ticket_no) VALUES (?, ?, ?, ?, ?, 'unlisted', 'published', 1)").run(id, owner.uid, title, QUESTIONS.length, `izoh-${id.slice(0, 8)}`);
    QUESTIONS.forEach(([q, options, right], i) => d.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, order_num) VALUES (?, ?, ?, ?, ?, ?)').run(`${id}-${i}`, id, q, JSON.stringify(options), right, i));
  });
  return id;
}
/** Ikkala savolga ham fayldagi kalit bo'yicha xato javob berib yakunlaydi */
async function solve(p: Person, quizId: string): Promise<string> {
  const { json } = await p.call('POST', '/api/attempts', { quizId, mode: 'exam', restart: true });
  const given = json.questions.map((q: any) => Math.max(0, q.options.findIndex((o: string) => o === 'Mitoxondriya' || o === 'Albumin')));
  expect((await p.call('POST', `/api/attempts/${json.attempt.id}/finish`, { answersGiven: given })).status).toBe(200);
  return json.attempt.id;
}

const errors: string[] = [];
async function openAs(browser: Browser, viewport: any, who: Person, role = 'student'): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: `http://localhost:${process.env.E2E_PORT}` });
  await context.addInitScript(([token, user]) => {
    localStorage.setItem('quizgen_access_token', token);
    localStorage.setItem('quizgen_user', user);
  }, [who.token, JSON.stringify({ uid: who.uid, displayName: 'Aziza', authType: 'widget', role })]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  return page;
}
const row = (page: Page, i: number) => page.getByRole('region', { name: 'Savollar', exact: true }).getByRole('listitem').filter({ hasText: QUESTIONS[i][0] });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const RULE = 'Qoidasi shunday eslab qolinadi: gem temir degani <b>.';

test.beforeEach(() => { errors.length = 0; });
test.afterEach(() => expect(errors).toEqual([]));

test("izoh yoziladi, boshqa talabaga foydali bo'ladi, shikoyatni admin ko'radi", async ({ browser, viewport }) => {
  const [owner, writer, reader, boss] = [person('Ega'), person('Yozgan'), person("O'qigan"), person('Rahbar', 'admin')];
  const title = `Izohli test ${randomUUID().slice(0, 8)}`;
  const quiz = quizOf(owner, title);
  const [mine, theirs] = await Promise.all([solve(writer, quiz), solve(reader, quiz)]);

  // Yozish: havola o'tmaydi, oddiy matn o'tadi
  const w = await openAs(browser, viewport, writer);
  await w.goto(`/result/${mine}`);
  await row(w, 1).getByRole('button', { name: 'Izoh yozish' }).click();
  const box = w.getByRole('dialog', { name: 'Izoh yozish' });
  await box.getByRole('textbox').fill('Hammasi t.me/kanal da');
  await box.getByRole('button', { name: 'Saqlash' }).click();
  await expect(box.getByRole('alert')).toContainText('havola');
  await box.getByRole('textbox').fill(RULE);
  await box.getByRole('button', { name: 'Saqlash' }).click();
  await expect(box).toHaveCount(0);
  await expect(row(w, 1)).toContainText(RULE);
  await expect(row(w, 1).getByRole('button', { name: /^(Foydali|Shikoyat|Izoh yozish)/ })).toHaveCount(0);
  // AI izohi odatda o'chiq: tugmasi ham yo'q
  await expect(w.getByRole('button', { name: 'AI izoh' })).toHaveCount(0);
  await noSideScroll(w);

  // O'qish: bir marta "Foydali", keyin shikoyat
  const r = await openAs(browser, viewport, reader);
  await r.goto(`/result/${theirs}`);
  await row(r, 1).getByRole('button', { name: 'Foydali' }).click();
  await expect(row(r, 1).getByRole('button', { name: 'Foydali: 1' })).toHaveAttribute('aria-pressed', 'true');
  await r.reload();
  await expect(row(r, 1).getByRole('button', { name: 'Foydali: 1' })).toHaveAttribute('aria-pressed', 'true');
  await row(r, 1).getByRole('button', { name: 'Shikoyat', exact: true }).click();
  await r.getByRole('dialog').getByRole('button', { name: 'Yuborish' }).click();
  await expect(row(r, 1)).toContainText('Shikoyat yuborilgan');
  await noSideScroll(r);

  // O'rganishda javobdan keyin chiqadi, undan oldin emas
  await r.goto(`/quiz/${quiz}?mode=study`);
  const card = r.getByRole('region', { name: /^\d-savol, jami/ });
  const second = async () => { if (!(await card.innerText()).includes(QUESTIONS[1][0])) await r.getByRole('button', { name: 'Keyingi', exact: true }).click(); await expect(card).toContainText(QUESTIONS[1][0]); };
  await second();
  await expect(r.getByText(RULE)).toHaveCount(0);
  await card.getByRole('button', { name: 'Gemoglobin' }).click();
  await expect(card).toContainText(RULE);
  await noSideScroll(r);

  // Admin: shikoyat o'sha navbatda
  const a = await openAs(browser, viewport, boss, 'admin');
  await a.goto('/admin?tab=moderation');
  const complaint = a.getByRole('list', { name: 'Izohlarga shikoyatlar' }).getByRole('listitem').filter({ hasText: title });
  await expect(complaint).toContainText(RULE);
  await noSideScroll(a);
  await complaint.getByRole('button', { name: "Izohni o'chirish" }).click();
  await expect(complaint).toHaveCount(0);
  await w.reload();
  await expect(row(w, 1)).toBeVisible();
  await expect(w.getByText(RULE)).toHaveCount(0);
  await Promise.all([w, r, a].map((p) => p.context().close()));
});

test("«Javob xato»: egasi ko'radi va tuzatadi, eski ball o'zgarmaydi; imtihon paytida izoh yopiq", async ({ browser, viewport }) => {
  const [owner, first, second] = [person('Ega'), person('Birinchi'), person('Ikkinchi')];
  const quiz = quizOf(owner, 'Biologiya, yakuniy');
  const [a1, a2] = await Promise.all([solve(first, quiz), solve(second, quiz)]);

  const s = await openAs(browser, viewport, first);
  await s.goto(`/result/${a1}`);
  const score = s.getByRole('img', { name: /^Natija:/ });
  const before = await score.getAttribute('aria-label');
  await row(s, 0).getByRole('button', { name: 'Javob xato' }).click();
  const box = s.getByRole('dialog', { name: "Qaysi variant to'g'ri?" });
  await expect(box).toContainText('Testda belgilangan: Ribosoma');
  await expect(box.getByRole('button', { name: 'Belgilash' })).toBeDisabled();
  await box.getByRole('button', { name: 'Mitoxondriya' }).click();
  await box.getByRole('button', { name: 'Belgilash' }).click();
  await expect(row(s, 0).getByRole('button', { name: 'Xato deb belgilagansiz' })).toBeVisible();
  // Ikkinchi odamning variantlari boshqa tartibda, egasiga baribir bitta variant bo'lib yig'iladi
  const shown = (await second.call('GET', `/api/attempts/${a2}`)).json;
  const seen = (shown.quiz?.questions ?? shown.questions).find((q: any) => q.question === QUESTIONS[0][0]);
  expect((await second.call('PUT', `/api/questions/${quiz}-0/wrong-answer`, { attemptId: a2, option: seen.options.indexOf('Mitoxondriya') })).status).toBe(200);

  const o = await openAs(browser, viewport, owner);
  await o.goto('/');
  await o.getByRole('link', { name: '1 ta savolda javob xato deyilgan' }).click();
  const block = o.getByRole('region', { name: 'Javobi xato deyilgan savollar' });
  await expect(block).toContainText('1-savol: 2 kishi javobni xato dedi');
  await expect(block.getByRole('button', { name: /Mitoxondriya/ })).toContainText('2 kishi');
  await expect(block.getByRole('button', { name: /Ribosoma/ })).toHaveAttribute('aria-pressed', 'true');
  await noSideScroll(o);
  await block.getByRole('button', { name: /Mitoxondriya/ }).click();
  await expect(block).toContainText("Tuzatildi. Avvalgi natijalar o'zgarmadi.");
  expect(db((d) => d.prepare('SELECT correct_answer FROM questions WHERE id = ?').get(`${quiz}-0`)).correct_answer).toBe(1);
  await o.goto('/');
  await expect(o.getByText('Biologiya, yakuniy').first()).toBeVisible();
  await expect(o.getByText('javob xato deyilgan')).toHaveCount(0);

  // Natija: ball o'sha, sababi yozilgan
  await s.reload();
  await expect(score).toHaveAttribute('aria-label', before!);
  await s.getByRole('button', { name: /ham ko'rsatish$/ }).click();
  await expect(row(s, 0)).toContainText("Bu savolning javobi keyin tuzatilgan, ball o'zgarmagan.");
  await expect(row(s, 1)).not.toContainText('keyin tuzatilgan');

  // Yangi imtihon boshlandi: savollari o'sha, eski natijada ham izoh ochilmaydi
  expect((await owner.call('PUT', `/api/questions/${quiz}-1/note`, { text: RULE })).status).toBe(200);
  const exam = (await first.call('POST', '/api/attempts', { quizId: quiz, mode: 'exam', restart: true })).json;
  expect((await first.call('GET', `/api/questions/${quiz}-1/notes`)).json.code).toBe('EXAM_RUNNING');
  await s.reload();
  await expect(s.getByText('imtihoningiz hali yakunlanmagan')).toBeVisible();
  await expect(s.getByText(RULE)).toHaveCount(0);
  await first.call('POST', `/api/attempts/${exam.attempt.id}/finish`, { answersGiven: [-1, -1] });
  await s.reload();
  await expect(row(s, 1)).toContainText(RULE);
  await Promise.all([s, o].map((p) => p.context().close()));
});
