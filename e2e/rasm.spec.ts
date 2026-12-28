/** v6/F2 qabuli: rasmli .docx yuklash → tekshirish → yechish → natija. Keyin muharrirda rasm qo'shish, almashtirish va o'chirish. */
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { buildDocx, p, picture, pRuns, run } from '../tests/helpers/docx.ts';
import { png } from '../tests/helpers/images.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

async function signIn(page: Page) {
  const uid = String(Date.now()) + Math.floor(Math.random() * 1000);
  const db = new DatabaseSync(path.join(process.env.E2E_DATA_DIR!, 'quizgen.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('INSERT INTO users (id, first_name) VALUES (?, ?)').run(uid, 'Aziza');
  db.prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at) VALUES (?, ?, 'pro', ?, ?)").run(randomUUID(), uid, Date.now() - 1000, Date.now() + 86_400_000);
  db.close();
  const token = jwt.sign({ uid, role: 'student', plan: 'pro' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  await page.addInitScript(([token, uid]) => {
    localStorage.setItem('quizgen_access_token', token);
    localStorage.setItem('quizgen_user', JSON.stringify({ uid, displayName: 'Aziza', authType: 'widget', role: 'student' }));
  }, [token, uid]);
}

/** Yon tomonga siljish yo'q, ko'ringan har bir rasm ochilgan va matnli */
async function sound(page: Page) {
  await expect.poll(() => page.evaluate(() => [...document.images].filter((x) => x.loading !== 'lazy' && !x.naturalWidth).length)).toBe(0);
  expect(await page.evaluate(() => ({ side: document.documentElement.scrollWidth - innerWidth > 0, silent: [...document.images].filter((x) => !x.alt).length }))).toEqual({ side: false, silent: 0 });
}

const shade = () => Math.floor(Math.random() * 256);
const color = (): [number, number, number] => [shade(), shade(), shade()];

test.beforeEach(({ page }) => page.route((u) => u.hostname !== 'localhost', (r) => r.abort()));

test('rasmli Word fayl: yuklash, tekshirish, yechish, natija, muharrir', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page);
  const answers = p('A) bir') + p('B) ikki') + p('Javob: B');
  const file = await buildDocx([
    pRuns([run('1. Keng rasmda nima bor?'), picture('keng')]) + answers,
    p('2. Qaysi biri doira?') + pRuns([run('A) '), picture('a')]) + pRuns([run('B) '), picture('b')]) + p('Javob: B'),
    pRuns([run('3. Burilgan rasmda nima bor?'), picture('keng', { rot: 90 })]) + answers,
  ].join(''), false, { keng: ['1.png', png(1500, 300, color())], a: ['2.png', png(200, 160, color())], b: ['3.png', png(200, 160, color())] });

  await page.goto('/');
  await page.getByTestId('file').setInputFiles({ name: 'Fizika.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: file });

  // Tekshirish: faqat Word'da burilgan rasm egasini kutadi
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/3 savol topildi, 1 tasi sizni kutyapti/);
  await expect(page.getByText("Rasmni Word'dagisi bilan solishtiring")).toBeVisible();
  await expect(page.getByRole('img', { name: 'Savol rasmi' })).toBeVisible();
  await sound(page);
  await page.getByRole('button', { name: "Rasm to'g'ri turibdi" }).click();
  await page.getByRole('link', { name: 'Testni boshlash' }).click();

  // Yechish: rasm bosilsa kattalashadi, variantning rasmini bosish uni tanlaydi
  const card = (n: number) => page.getByRole('region', { name: `${n}-savol, jami` });
  await expect(card(1).getByRole('img', { name: 'Savol rasmi' })).toBeVisible();
  await expect(card(1)).not.toContainText('[rasm]');
  await sound(page);
  await card(1).getByRole('button', { name: /^Savol rasmi/ }).click();
  const viewer = page.getByRole('dialog', { name: 'Savol rasmi' });
  const shown = viewer.getByRole('img');
  const before = (await shown.boundingBox())!.width;
  await viewer.getByRole('button', { name: 'Kattalashtirish' }).click();
  await expect.poll(async () => (await shown.boundingBox())!.width).toBeGreaterThan(before * 2);
  await sound(page);
  // Oyna ochiqligida klaviatura javob tanlamaydi
  await page.keyboard.press('a');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(card(1).getByRole('button', { pressed: true })).toHaveCount(0);
  await card(1).getByRole('button', { name: 'ikki' }).click();
  await page.keyboard.press('ArrowRight');
  await card(2).getByRole('button', { name: 'A variant rasmini kattalashtirish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yopish' }).click();
  await expect(card(2).getByRole('button', { pressed: true })).toHaveCount(0);
  await card(2).getByRole('img', { name: 'A variant rasmi' }).click();
  await expect(card(2).getByRole('button', { pressed: true })).toHaveCount(1);
  await sound(page);
  await page.keyboard.press('ArrowRight');
  await card(3).getByRole('button', { name: 'ikki' }).click();
  await page.getByRole('button', { name: 'Yakunlash' }).first().click();

  // Natija: xato savolda o'zi tanlagan va to'g'ri variantning rasmi
  await expect(page.getByRole('img', { name: "Natija: 3 tadan 2 ta to'g'ri" })).toBeVisible();
  await page.getByRole('img', { name: "To'g'ri variant rasmi" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('img', { name: 'Siz tanlagan variant rasmi' })).toBeVisible();
  await sound(page);

  // Muharrir: rasm almashadi, qo'shiladi, o'chadi; o'zi saqlanadi va sahifa yangilansa ham turadi
  const quizId = await page.evaluate(async () => (await (await fetch(`/api/attempts/${location.pathname.split('/').pop()}`, { headers: { Authorization: `Bearer ${localStorage.getItem('quizgen_access_token')}` } })).json()).attempt.quiz_id);
  await page.goto(`/editor/${quizId}`);
  const pick = async (name: string, size: [number, number]) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name, exact: true }).click();
    await (await chooser).setFiles({ name: 'yangi.png', mimeType: 'image/png', buffer: png(...size, color()) });
  };
  const src = (name: string) => page.getByRole('img', { name, exact: true }).getAttribute('src');
  const old = await src('1-savol rasmi');
  await pick('1-savol rasmini almashtirish', [320, 240]);
  await expect.poll(() => src('1-savol rasmi')).not.toBe(old);
  await pick("1-savol, A variantga rasm qo'shish", [100, 100]);
  await expect(page.getByRole('img', { name: '1-savol, A variant rasmi' })).toBeVisible();
  await page.getByRole('button', { name: "3-savol rasmini o'chirish" }).click();
  await expect(page.getByText(/^Saqlandi, /)).toBeVisible();
  await sound(page);
  await page.reload();
  await expect(page.getByRole('img', { name: '1-savol, A variant rasmi' })).toBeVisible();
  expect(await src('1-savol rasmi')).not.toBe(old);
  await expect(page.getByRole('img', { name: '3-savol rasmi' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
