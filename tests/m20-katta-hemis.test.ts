/**
 * M20 — HEMIS'dan chiqarilgan katta fayl (mingdan ortiq savol): saqlanishi, yechilishi va fayldagi uzilgan ajratuvchilar.
 * Namunalar sun'iy: tuzilishi HEMIS eksportiniki, savollari o'ylab topilgan.
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseHemisQuizWithReport } from '../shared/parser/hemis-parser.ts';
import { extractDocxText } from '../shared/parser/docx-extract.ts';
import { mergeDraft } from '../shared/draft.ts';
import { createQuiz, getDatabase, getQuiz, initDatabase, upsertUser } from '../src/lib/db.ts';
import { closeParsePool, extractTextFromFile } from '../src/lib/file-parse.ts';
import { uploadProblem } from '../src/lib/upload.ts';
import { ApiError } from '../src/lib/api.ts';
import { buildDocx, p } from './helpers/docx.ts';
import { adminLogin, api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';

/** HEMIS eksporti: Windows qator oxiri, "+++++" va "=====", to'g'ri javob oldida "#" */
const block = (question: string, options: string[]) => [question, ...options].join('\r\n=====\r\n');
const file = (blocks: string[]) => blocks.join('\r\n+++++\r\n') + '\r\n+++++\r\n';
const many = (n: number) => file(Array.from({ length: n }, (_, i) => block(`${i + 1}. ${i + 1} sonidan keyingi son qaysi?`, [`#${i + 2}`, `${i + 3}`, `${i + 4}`, `${i + 5}`])));
const read = (text: string) => parseHemisQuizWithReport(text);

describe('HEMIS fayli: ajratuvchisi buzilgan joylar', () => {
  test("savollar orasida +++++ tushib qolgan bo'lsa, ikkalasi ham alohida o'qiladi", () => {
    const glued = block('Birinchi savol qaysi?', ['a1', '#a2', 'a3', 'a4', 'Ikkinchi savol qaysi?', '#b1', 'b2', 'b3', 'b4']);
    const r = read(file([block('Oldingi savol?', ['#x', 'y', 'z', 'w']), glued, block('Keyingi savol?', ['x', 'y', 'z', '#w'])]));
    assert.deepEqual(r.questions.map((q) => [q.question, q.options.length, q.correctAnswer]), [
      ['Oldingi savol?', 4, 0], ['Birinchi savol qaysi?', 4, 1], ['Ikkinchi savol qaysi?', 4, 0], ['Keyingi savol?', 4, 3],
    ]);
    assert.equal(r.needsReviewCount, 0);
  });

  test("ikki javobi belgilangan oddiy savol bo'linmaydi, egasiga qoladi", () => {
    const r = read(file([block('Qaysilari juft son?', ['#2', '3', '#4', '5', '7']), block('Boshqa savol?', ['#a', 'b'])]));
    assert.equal(r.totalFound, 2);
    assert.equal(r.questions[0].reviewReason, 'multiple');
    assert.equal(r.questions[0].options.length, 5);
    // Teng ikkiga bo'linadi, lekin ikkinchi yarmining boshi savol emas
    const even = read(file([block("Qaysilari to'g'ri?", ['#bir', 'ikki', 'uch', "to'rt", '#besh', 'olti', 'yetti']), block('Boshqa savol?', ['#a', 'b'])]));
    assert.equal(even.totalFound, 2);
    assert.equal(even.questions[0].reviewReason, 'multiple');
  });

  test("savol bilan raqamlangan fikrlar orasidagi ortiqcha ===== savolni buzmaydi", () => {
    const r = read(file([block("Fikrlardan qaysilari to'g'ri?", ['1. Birinchi fikr;\r\n2. Ikkinchi fikr;\r\n3. Uchinchi fikr.', '1, 2', '#2, 3', '1, 3', '1, 2, 3'])]));
    assert.equal(r.questions[0].question, "Fikrlardan qaysilari to'g'ri?\n1. Birinchi fikr;\n2. Ikkinchi fikr;\n3. Uchinchi fikr.");
    assert.deepEqual(r.questions[0].options, ['1, 2', '2, 3', '1, 3', '1, 2, 3']);
    assert.equal(r.questions[0].correctAnswer, 1);
  });

  test("har varianti ro'yxat bo'lgan savolga tegilmaydi", () => {
    const list = (a: string, b: string) => `1. ${a}\r\n2. ${b}`;
    const r = read(file([block('Tartibni tanlang?', [list('a', 'b'), `#${list('b', 'a')}`, list('c', 'd'), list('d', 'c')])]));
    assert.equal(r.questions[0].options.length, 4);
    assert.equal(r.questions[0].correctAnswer, 1);
  });
});

describe('HEMIS fayli: savol matni', () => {
  const first = (question: string) => read(file([block(question, ['#a', 'b', 'c'])])).questions[0].question;

  test("fayldagi tartib raqami savol matnida qolmaydi", () => {
    assert.equal(first('35. Qaysi shahar poytaxt?'), 'Qaysi shahar poytaxt?');
    assert.equal(first('204)Qaysi shahar poytaxt?'), 'Qaysi shahar poytaxt?');
    assert.equal(read(many(1204)).questions[1203].question, '1204 sonidan keyingi son qaysi?');
    assert.equal(first('. Qaysi shahar poytaxt?'), 'Qaysi shahar poytaxt?');
  });

  test("raqamga o'xshagan, lekin savolning o'ziga tegishli son qoladi", () => {
    assert.equal(first('1991-yil 1-sentyabrda nima boʻldi?'), '1991-yil 1-sentyabrda nima boʻldi?');
    assert.equal(first('3.14 soni nima?'), '3.14 soni nima?');
    assert.equal(first("1924. Bu yilda nima tuzildi?"), "1924. Bu yilda nima tuzildi?");
    assert.equal(first('1. Daryo;\r\n2. Koʻl;\r\nqaysi biri oqadi?'), '1. Daryo;\n2. Koʻl;\nqaysi biri oqadi?');
  });

  test("fikrlar ro'yxati alohida qatorda qoladi, oddiy ko'chgan qator birlashadi", () => {
    assert.equal(first("Qaysilari to'g'ri?\r\n1) birinchi;\r\n2)\tikkinchi;"), "Qaysilari to'g'ri?\n1) birinchi;\n2) ikkinchi;");
    assert.equal(first('Uzun savolning\r\nikkinchi qatori?'), 'Uzun savolning ikkinchi qatori?');
  });
});

describe('Matn faylining kodirovkasi', () => {
  test("Notepad yoki Word'da «Unicode» qilib saqlangan .txt ham o'qiladi", async () => {
    const text = file([block("Oʻzbekiston poytaxti qaysi?", ['#Тошкент', 'Samarqand', 'Buxoro', 'Xiva'])]);
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    const be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]);
    for (const buf of [le, be]) {
      assert.deepEqual(read(await extractTextFromFile(buf, 'savollar.txt')).questions, read(text).questions);
    }
    await closeParsePool();
  });
});

describe('Word fayli', () => {
  test("xuddi shu matn .docx ichida bo'lsa ham savollar bir xil", async () => {
    const text = file([
      block('1. Birinchi savol?', ['#a', 'b', 'c', 'd']),
      block('2. Ikkinchi savol?', ['a', 'b', '#c', 'd', 'Uchinchi savol?', '#e', 'f', 'g', 'h']),
      block("Qaysilari to'g'ri?", ['1. Bir fikr;\r\n2. Ikki fikr;', '1', '#2', '1, 2', "Hech biri"]),
    ]);
    const docx = await buildDocx(text.split('\r\n').map((line) => p(line)).join(''));
    const fromWord = read((await extractDocxText(docx)).text);
    assert.equal(fromWord.totalFound, 4);
    assert.deepEqual(fromWord.questions, read(text).questions);
  });
});

describe('Testni bazaga yozish', () => {
  test("savollardan biri yozilmasa, chala test qolmaydi", () => {
    initDatabase();
    upsertUser({ id: '960001', first_name: 'Talaba', role: 'student' });
    const good = { id: 'a', quiz_id: 'chala', question: 'Savol?', options: ['a', 'b'], correctAnswer: 0 };
    const broken = { ...good, correctAnswer: {} as any };
    assert.throws(() => createQuiz({ id: 'chala', user_id: '960001', title: 'Chala' } as any, [good, broken] as any));
    assert.equal(getQuiz('chala'), null);
    assert.equal((getDatabase().prepare("SELECT COUNT(*) n FROM questions WHERE quiz_id = 'chala'").get() as any).n, 0);
  });
});

describe('Mingdan ortiq savol: fayldan natijagacha', () => {
  let server: TestServer;
  let user: ReturnType<typeof api>;
  let admin: ReturnType<typeof api> | undefined;
  let token = '';
  before(async () => {
    server = await startTestServer();
    token = (await demoLogin(server.url)).token;
    user = api(server.url, token);
  });
  after(async () => {
    // CI'da baza hamma test fayllari uchun bitta: o'zgartirilgan tarif keyingilarga qolmasin
    const reset = await admin?.('POST', '/api/admin/plans/free/reset');
    await server?.stop();
    if (reset) assert.equal(reset.status, 200);
  });

  const upload = async (text: string, name = 'savollar.txt') => {
    const form = new FormData();
    form.append('file', new Blob([text]), name);
    const r = await fetch(`${server.url}/api/generate-quiz`, { method: 'POST', body: form, headers: { Authorization: `Bearer ${token}` } });
    const d: any = await r.json();
    assert.equal(r.status, 200, JSON.stringify(d).slice(0, 300));
    return mergeDraft(d.questions, d.review);
  };

  test("fayl rad etilmaydi: tarifga siqqani saqlanadi, qolgani haqida aytiladi", async () => {
    const questions = await upload(many(1200));
    assert.equal(questions.length, 1200);
    const r = await user('POST', '/api/quizzes', { title: 'Katta fayl', sourceType: 'hemis', questions, timeLimitMinutes: 0 });
    assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
    assert.equal(r.json.truncated, true);
    assert.ok(r.json.maxQuestions < 1200);
    assert.equal(r.json.quiz.total_questions, r.json.maxQuestions);
  });

  test("tarif ruxsat bersa, 2100 savolli test to'liq saqlanadi, yechiladi va tahrirlanadi", async () => {
    admin = api(server.url, (await adminLogin(server.url)).token);
    const plan = await admin('PUT', '/api/admin/plans/free', { entitlements: { max_questions: 5000, editor: true } });
    assert.equal(plan.status, 200, JSON.stringify(plan.json));

    const n = 2100;
    const saved = await user('POST', '/api/quizzes', { title: 'Juda katta', sourceType: 'hemis', questions: await upload(many(n)), timeLimitMinutes: 0 });
    assert.equal(saved.status, 200, JSON.stringify(saved.json).slice(0, 300));
    assert.equal(saved.json.truncated, false);
    assert.equal(saved.json.quiz.total_questions, n);

    const started = await user('POST', '/api/attempts', { quizId: saved.json.quiz.id, mode: 'exam', shuffle: false });
    assert.equal(started.status, 200, JSON.stringify(started.json).slice(0, 300));
    const id = started.json.attempt.id;
    const answers = Array(n).fill(null);
    assert.equal((await user('PUT', `/api/attempts/${id}/answers`, { answersGiven: answers })).status, 200);
    const done = await user('POST', `/api/attempts/${id}/finish`, { answersGiven: answers.map(() => 0) });
    assert.equal(done.status, 200, JSON.stringify(done.json).slice(0, 300));
    assert.equal(done.json.attempt.total, n);

    const study = await user('POST', '/api/attempts', { quizId: saved.json.quiz.id, mode: 'study', shuffle: false });
    const last = await user('POST', `/api/attempts/${study.json.attempt.id}/answer`, { questionIndex: n - 1, chosenOption: 0 });
    assert.equal(last.status, 200, JSON.stringify(last.json));

    const full = await user('GET', `/api/quizzes/${saved.json.quiz.id}`);
    const edited = full.json.quiz.questions.map((q: any) => ({ id: q.id, question: q.question, options: q.options, correctAnswer: 0 }));
    const put = await user('PUT', `/api/quizzes/${saved.json.quiz.id}`, { title: 'Yangi nom', questions: edited });
    assert.equal(put.status, 200, JSON.stringify(put.json).slice(0, 300));
  });

  test("bitta savol yaroqsiz bo'lsa, qaysi savolligi aytiladi", async () => {
    const questions = await upload(many(3));
    questions[1] = { ...questions[1], options: ['a', 'b'.repeat(1001)] };
    const r = await user('POST', '/api/quizzes', { questions });
    assert.equal(r.status, 400);
    const shown = uploadProblem(new ApiError(r.json.error, r.status, r.json.code, r.json), 10);
    assert.match(shown.text, /^2-savol/);
    assert.equal(shown.action, 'pick');
  });
});
