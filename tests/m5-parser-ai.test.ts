/**
 * M5 — Parser (hisobot, needs_review, docx: qalin/rangli/jadval/avtoraqam, A–F, kirill) va AI
 * (zod, aralashtirish, bo'laklash, fon vazifasi, kvota qaytarish, egalik).
 */
import './helpers/private-db.ts';
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { tashkentDay } from '../shared/tashkent.ts';
import { parseHemisQuizWithReport, parseHemisQuiz, letterToIndex } from '../shared/parser/hemis-parser.ts';
import { extractDocxText } from '../shared/parser/docx-extract.ts';
import { QuizCreationService, decodeText } from '../src/services/quiz-creation.service.ts';
import {
  AiQuestionSchema, validateAiItems, shuffleQuestionOptions, splitIntoChunks, generateQuestions, aiClient, MAX_CHUNK_CHARS,
} from '../src/services/ai-generator.ts';
import { enqueueAiJob, getAiJob, recoverAiJobs } from '../src/services/ai-jobs.ts';
import { initDatabase, getDatabase, upsertUser } from '../src/lib/db.ts';
import { getEffectiveEntitlements, activateSubscription } from '../src/lib/entitlements.ts';
import { setSetting } from '../src/lib/settings.ts';
import { buildDocx, p, pRuns, run, table } from './helpers/docx.ts';

const RED = 'FF0000';

describe('M5 — Parser: formatlar va hisobot', () => {
  test('javob topilmasa jimgina "A" emas: needsReview + correctAnswer=-1 + ogohlantirish; hisobot sonlari', () => {
    const r = parseHemisQuizWithReport(`1. Birinchi?\nA) bir\nB) ikki\nJavob: B\n\n2. Ikkinchi?\nA) bir\nB) ikki\n\n3. Uchinchi?\nA) x\nB) y\nJavob: Z`);
    assert.equal(r.totalFound, 3);
    assert.equal(r.validQuestions, 1);
    assert.equal(r.needsReviewCount, 2);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [1, -1, -1]);
    assert.ok(r.questions[1].needsReview && r.questions[2].needsReview);
    assert.ok(r.warnings.length >= 2);
    assert.equal(parseHemisQuiz(`1. Q?\nA) a\nB) b`).questions.length, 0, 'orqaga moslik funksiyasi ham needsReview ni tashlaydi');
    assert.equal(letterToIndex('Z'), -1);
  });

  test('A–F oltita variant, kirill harflari (А Б В Г Д Е), kirill javob harfi', () => {
    const r = parseHemisQuizWithReport(`1. Oltita variant\nA) 1\nB) 2\nC) 3\nD) 4\nE) 5\nF) 6\nJavob: F\n\n2. Кирилл\nА) бир\nБ) икки\nВ) уч\nГ) тўрт\nЖавоб: Г\n\n3. Ответ\nА) раз\nБ) два\nОтвет: Б`);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [5, 3, 1]);
    assert.equal(r.questions[0].options.length, 6);
    assert.equal(r.needsReviewCount, 0);
  });

  test('lotin savolda kirill-ko\'rinishli harf (В≈B, С≈C) javob sifatida to\'g\'ri talqin qilinadi', () => {
    const r = parseHemisQuizWithReport(`1. Aralash\nA) a\nB) b\nC) c\nJavob: С\n\n2. Yana\nA) a\nB) b\nJavob: В`);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [2, 1]);
  });

  test("bir qatorda 'A) x B) y C) z D) w' variantlar ajratiladi; * va (+) belgilari; izoh", () => {
    const r = parseHemisQuizWithReport(`1. Tez savol? A) bir B) *ikki C) uch D) to'rt\n\n2. Belgi\nA) x (+)\nB) y\nIzoh: chunki x`);
    assert.equal(r.questions[0].options.length, 4);
    assert.equal(r.questions[0].correctAnswer, 1);
    assert.equal(r.questions[1].correctAnswer, 0);
    assert.equal(r.questions[1].explanation, 'chunki x');
  });

  test('raqamsiz (harfli) format bo\'sh qator bilan ajratiladi; simvolli format needsReview', () => {
    const lettered = parseHemisQuizWithReport(`Savol bir?\nA) a\nB) b\nJavob: A\n\nSavol ikki?\nA) a\nB) b\nJavob: B`);
    assert.equal(lettered.formatType, 'lettered');
    assert.equal(lettered.totalFound, 2);
    const sym = parseHemisQuizWithReport(`++++\nSavol?\n====\n#to'g'ri\n====\nxato\n++++\nBelgisiz?\n====\na\n====\nb`);
    assert.equal(sym.formatType, 'symbol');
    assert.deepEqual(sym.questions.map((q) => q.correctAnswer), [0, -1]);
  });

  test('6 tadan ko\'p variant ogohlantirish bilan qisqartiriladi', () => {
    const r = parseHemisQuizWithReport(`1. Ko'p\nA) 1\nB) 2\nC) 3\nD) 4\nE) 5\nF) 6\nG) 7\nJavob: A`);
    assert.equal(r.questions[0].options.length, 6);
    assert.ok(r.warnings.some((w) => /dastlabki 6/.test(w)));
  });

  test('150 savolli HEMIS fayl 5 soniyadan ancha tez, hisobot bilan o\'qiladi (.txt va .docx)', async () => {
    let txt = '';
    let body = '';
    for (let i = 1; i <= 150; i++) {
      const correct = i % 4;
      txt += `${i}. ${i}-savol matni, biroz uzunroq bo'lsin?\n` + ['A', 'B', 'C', 'D'].map((l, k) => `${l}) ${i}-variant ${l}`).join('\n') + `\nJavob: ${'ABCD'[correct]}\n\n`;
      body += p(`${i}. ${i}-savol matni, biroz uzunroq bo'lsin?`, { bold: true });
      ['A', 'B', 'C', 'D'].forEach((l, k) => { body += p(`${l}) ${i}-variant ${l}`, k === correct ? { color: RED } : {}); });
    }
    const t0 = Date.now();
    const rTxt = parseHemisQuizWithReport(txt);
    const d1 = await QuizCreationService.draftFromFile(Buffer.from(txt, 'utf8'), 'hemis150.txt');
    const docx = await buildDocx(body);
    const d2 = await QuizCreationService.draftFromFile(docx, 'hemis150.docx');
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 5000, `150 savol ${elapsed} ms`);
    for (const r of [rTxt, d1.report, d2.report]) {
      assert.equal(r.totalFound, 150);
      assert.equal(r.validQuestions, 150);
      assert.equal(r.needsReviewCount, 0);
    }
    assert.equal(d2.questions.length, 150);
    assert.deepEqual(d2.questions.map((q) => q.correctAnswer), d1.questions.map((q) => q.correctAnswer));
    assert.ok(typeof d2.report.durationMs === 'number');
  });

  test('windows-1251 kodlangan kirill .txt o\'qiladi', async () => {
    // "Савол?" cp1251 baytlari
    const cp = Buffer.from([0xD1, 0xE0, 0xE2, 0xEE, 0xEB, 0x3F, 0x0A, 0x41, 0x29, 0x20, 0xE0, 0x0A, 0x42, 0x29, 0x20, 0xE1, 0x0A, 0x4A, 0x61, 0x76, 0x6F, 0x62, 0x3A, 0x20, 0x41]);
    assert.match(decodeText(cp), /Савол/);
  });
});

describe('M5 — Parser: .docx (qalin, rangli, jadval, avtoraqamlash)', () => {
  test("QALIN variant = to'g'ri javob; savol qalin bo'lishi va BARCHA variantlar qalin bo'lishi e'tiborga olinmaydi", async () => {
    const body =
      p('1. Poytaxt qaysi?', { bold: true }) + p('A) Buxoro') + p('B) Toshkent', { bold: true }) + p('C) Xiva') + p('D) Qarshi') +
      p('2. Hammasi qalin?', { bold: true }) + p('A) bir', { bold: true }) + p('B) ikki', { bold: true }) + p('Javob: B');
    const d = await QuizCreationService.draftFromFile(await buildDocx(body), 't.docx');
    assert.equal(d.report.totalFound, 2);
    assert.equal(d.questions.length, 2, "2-savol: hamma variant qalin (belgi emas), lekin 'Javob: B' bor");
    // 2-savolda hamma variant qalin → belgi sifatida emas, "Javob: B" ishlaydi
    const r = d.report;
    assert.equal(r.questions[0].correctAnswer, 1);
    assert.equal(r.questions[1].correctAnswer, 1);
  });

  test("RANGLI (qizil), tagiga chizilgan va highlight variantlar; faqat qisman belgilangani hisoblanadi", async () => {
    const body =
      p('1. Rangli?') + p('A) bir') + p('B) ikki') + p('C) uch', { color: RED }) +
      p('2. Tagiga chizilgan?') + p('A) bir', { underline: true }) + p('B) ikki') +
      p('3. Highlight?') + p('A) bir') + p('B) ikki', { highlight: 'yellow' }) +
      p('4. Qora rang emas belgi', {}) + p('A) bir', { color: '000000' }) + p('B) ikki');
    const r = parseHemisQuizWithReport((await extractDocxText(await buildDocx(body))).text);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [2, 0, 1, -1]);
    assert.equal(r.needsReviewCount, 1, 'qora rang belgi emas → needs_review');
  });

  test("bitta variant ichida qisman qalin (aralash run): ko'pchilik belgi bo'lsa belgilangan", async () => {
    const body = p('1. Aralash') + p('A) oddiy') + pRuns([run('B) ', { bold: true }), run('qalin matn', { bold: true })]) + p('C) oddiy');
    const r = parseHemisQuizWithReport((await extractDocxText(await buildDocx(body))).text);
    assert.equal(r.questions[0].correctAnswer, 1);
  });

  test("JADVAL: [№ | Savol | A | B | C | D | Javob] (sarlavha qatori bilan) va qalin katak", async () => {
    const body = table([
      ['№', 'Savol', 'A', 'B', 'C', 'D', 'Javob'],
      ['1', '2+2 nechchi?', '3', '4', '5', '6', 'B'],
      ['2', 'Poytaxt?', 'Buxoro', { text: 'Toshkent', bold: true }, 'Xiva', 'Qarshi'],
    ]);
    const x = await extractDocxText(await buildDocx(body));
    assert.equal(x.tables, 1);
    const r = parseHemisQuizWithReport(x.text);
    assert.equal(r.totalFound, 2);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [1, 1]);
    assert.deepEqual(r.questions[0].options, ['3', '4', '5', '6']);
  });

  test("JADVAL: bitta katakda savol+variantlar", async () => {
    const cell = `<w:tbl><w:tr><w:tc>${p('1. Katak savol?')}${p('A) a')}${p('B) b', { color: RED })}</w:tc></w:tr></w:tbl>`;
    const r = parseHemisQuizWithReport((await extractDocxText(await buildDocx(cell))).text);
    assert.equal(r.questions[0].correctAnswer, 1);
  });

  test("Word AVTORAQAMLASHI (1. savol, a) variant) matnga aylantiriladi", async () => {
    const body =
      p('Birinchi savol?', { numId: 1, ilvl: 0 }) + p('birinchi', { numId: 1, ilvl: 1 }) + p('ikkinchi', { numId: 1, ilvl: 1, bold: true }) + p('uchinchi', { numId: 1, ilvl: 1 }) +
      p('Ikkinchi savol?', { numId: 1, ilvl: 0 }) + p('x', { numId: 1, ilvl: 1 }) + p('y', { numId: 1, ilvl: 1, color: RED });
    const x = await extractDocxText(await buildDocx(body, true));
    assert.match(x.text, /1\. Birinchi savol\?/);
    assert.match(x.text, /\*B\) ikkinchi/);
    const r = parseHemisQuizWithReport(x.text);
    assert.equal(r.totalFound, 2);
    assert.deepEqual(r.questions.map((q) => q.correctAnswer), [1, 1]);
  });

  test("buzuq/soxta .docx tushunarli xato bilan rad etiladi", async () => {
    await assert.rejects(() => QuizCreationService.draftFromFile(Buffer.from('PK\x03\x04 buzuq zip'), 'x.docx'));
    await assert.rejects(() => QuizCreationService.draftFromFile(Buffer.from('oddiy matn'), 'x.docx'), /Fayl turi/);
  });
});

describe('M5 — AI: zod, aralashtirish, bo\'laklash', () => {
  test('zod: yaroqsiz savollar (variant<2, javob diapazondan tashqarida, takror variant/savol) tashlanadi — 0 deb olinmaydi', () => {
    const items = [
      { question: 'Yaroqli savol?', options: ['a', 'b', 'c'], correctAnswer: 1 },
      { question: 'Bitta variant?', options: ['a'], correctAnswer: 0 },
      { question: 'Javob tashqarida?', options: ['a', 'b'], correctAnswer: 5 },
      { question: 'Takror variant?', options: ['a', 'A'], correctAnswer: 0 },
      { question: 'Yaroqli savol?', options: ['x', 'y'], correctAnswer: 0 }, // takror savol
      { question: 'Javob yo\'q?', options: ['a', 'b'] },
      'axlat', null,
    ];
    const { valid, dropped } = validateAiItems(items as any);
    assert.equal(valid.length, 1);
    assert.equal(dropped, 7);
    assert.equal(AiQuestionSchema.safeParse({ question: 'oddiy savol?', options: ['a', 'b'], correctAnswer: 1 }).success, true);
  });

  test("aralashtirish: to'g'ri javob matni o'zgarmaydi; 'Hammasi to'g'ri' bor savolda aralashtirilmaydi; taqsimot bir tekis", () => {
    const q = { question: 'Savol?', options: ['bir', 'ikki', 'uch', "to'rt"], correctAnswer: 2 };
    const positions = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const s = shuffleQuestionOptions(q);
      assert.equal(s.options[s.correctAnswer], 'uch');
      assert.deepEqual([...s.options].sort(), [...q.options].sort());
      positions.add(s.correctAnswer);
    }
    assert.equal(positions.size, 4, "to'g'ri javob barcha o'rinlarda uchraydi");
    const keep = { question: 'S?', options: ['a', 'b', 'Barcha javoblar to\'g\'ri'], correctAnswer: 2 };
    assert.deepEqual(shuffleQuestionOptions(keep), keep);
  });

  test("uzun matn bo'laklanadi (har bo'lak <= chegara, abzaslar chegarasida); kalit so'zlar yo'qolmaydi", () => {
    const para = 'Bu juda muhim gap. '.repeat(30);
    const text = Array.from({ length: 60 }, (_, i) => `Abzas ${i}: ${para}`).join('\n\n');
    const chunks = splitIntoChunks(text);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= MAX_CHUNK_CHARS));
    const joined = chunks.join('\n');
    for (const i of [0, 30, 59]) assert.ok(joined.includes(`Abzas ${i}:`));
    assert.equal(splitIntoChunks('qisqa matn').length, 1);
    const huge = 'x'.repeat(MAX_CHUNK_CHARS * 3);
    assert.ok(splitIntoChunks(huge).every((c) => c.length <= MAX_CHUNK_CHARS));
  });

  test("generateQuestions: uzun matn bo'laklarga bo'lib so'raladi, natijalar birlashtiriladi, takror/yaroqsiz tashlanadi, soni cheklanadi", async () => {
    const orig = aiClient.generate;
    const seen: { len: number; count: number }[] = [];
    let n = 0;
    aiClient.generate = async (src, count) => {
      seen.push({ len: src.length, count });
      return Array.from({ length: count }, () => ({ question: `Savol raqami ${++n}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: 1 }))
        .concat([{ question: 'Savol raqami 1?', options: ['a', 'b'], correctAnswer: 0 }]);
    };
    try {
      const text = Array.from({ length: 80 }, (_, i) => `Qism ${i}. ` + 'matn '.repeat(300)).join('\n');
      const r = await generateQuestions({ prompt: text, count: 12 });
      assert.ok(r.chunks > 1 && seen.length >= 1);
      assert.ok(seen.every((s) => s.len <= MAX_CHUNK_CHARS + 10));
      assert.equal(r.questions.length, 12);
      assert.ok(r.dropped >= 1);
      assert.equal(new Set(r.questions.map((q) => q.question)).size, r.questions.length);
      for (const q of r.questions) assert.equal(q.options.length, 4);
    } finally {
      aiClient.generate = orig;
    }
  });

  test("bo'lakning bir qismi xato bersa qolganlari ishlatiladi; hammasi xato bo'lsa istisno", async () => {
    const orig = aiClient.generate;
    let call = 0;
    aiClient.generate = async () => {
      if (++call === 1) throw new Error('vaqtinchalik');
      return [{ question: 'Yaxshi savol?', options: ['a', 'b'], correctAnswer: 0 }];
    };
    try {
      const text = Array.from({ length: 40 }, (_, i) => `Qism ${i}. ` + 'matn '.repeat(300)).join('\n');
      const r = await generateQuestions({ prompt: text, count: 5 });
      assert.ok(r.questions.length >= 1);
      aiClient.generate = async () => { throw new Error('hammasi xato'); };
      await assert.rejects(() => generateQuestions({ prompt: 'mavzu', count: 5 }), /hammasi xato/);
    } finally {
      aiClient.generate = orig;
    }
  });
});

describe("M5 — AI fon vazifalari (kvota, egalik, qaytarish)", () => {
  before(() => initDatabase());
  let n = 0;
  const user = () => { const id = `aij_${Date.now()}_${++n}`; upsertUser({ id, first_name: 'AI', role: 'student' }); return id; };
  const waitDone = async (id: string, uid: string) => {
    for (let i = 0; i < 100; i++) {
      const j = getAiJob(id, uid);
      if (j && (j.status === 'done' || j.status === 'failed')) return j;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('job tugamadi');
  };

  test("job darhol qaytadi (queued), fonda bajariladi, natija faqat egasiga ko'rinadi", async () => {
    const orig = aiClient.generate;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    aiClient.generate = async () => { await gate; return [{ question: 'Fon savoli?', options: ['a', 'b', 'c'], correctAnswer: 2 }]; };
    try {
      const u = user();
      const r = enqueueAiJob({ userId: u, prompt: 'Biologiya', count: 5 });
      assert.equal(r.ok, true);
      if (!(r as any).ok) return;
      assert.ok(['queued', 'running'].includes(r.job.status), 'darhol tugamaydi');
      assert.equal(getEffectiveEntitlements(u).ai_today, 1, 'kvota navbatga qo\'yilganda sarflanadi');
      release();
      const done = await waitDone(r.job.id, u);
      assert.equal(done.status, 'done');
      assert.equal(done.questions!.length, 1);
      assert.equal(getAiJob(r.job.id, 'boshqa-foydalanuvchi'), null, 'begona job ko\'rinmaydi');
      assert.equal(getEffectiveEntitlements(u).ai_today, 1, 'muvaffaqiyatda kvota sarflangan qoladi');
    } finally {
      release();
      aiClient.generate = orig;
    }
  });

  test('AI xatosida kvota qaytariladi (bir marta)', async () => {
    const orig = aiClient.generate;
    aiClient.generate = async () => { throw new Error('Gemini 500'); };
    try {
      const u = user();
      const r = enqueueAiJob({ userId: u, prompt: 'Fizika', count: 5 });
      if (r.ok === false) throw new Error(r.message);
      const j = await waitDone(r.job.id, u);
      assert.equal(j.status, 'failed');
      assert.match(j.error!, /Gemini 500/);
      assert.equal(getEffectiveEntitlements(u).ai_today, 0);
      recoverAiJobs();
      assert.equal(getEffectiveEntitlements(u).ai_today, 0, 'ikki marta qaytarilmaydi');
    } finally {
      aiClient.generate = orig;
    }
  });

  test('yaroqli savol chiqmasa (hammasi zod dan o\'tmasa) vazifa muvaffaqiyatsiz va kvota qaytadi', async () => {
    const orig = aiClient.generate;
    aiClient.generate = async () => [{ question: 'x', options: ['a'], correctAnswer: 3 }];
    try {
      const u = user();
      const r = enqueueAiJob({ userId: u, prompt: 'Kimyo' });
      if (r.ok === false) throw new Error(r.message);
      assert.equal((await waitDone(r.job.id, u)).status, 'failed');
      assert.equal(getEffectiveEntitlements(u).ai_today, 0);
    } finally {
      aiClient.generate = orig;
    }
  });

  test("kvota tugasa 402 turi; AI o'chirilsa AI_DISABLED; parallel vazifalar soni cheklangan; qisqa mavzu rad", async () => {
    const u = user();
    for (let i = 0; i < 3; i++) getDatabase().prepare("INSERT OR IGNORE INTO usage_counters (id, user_id, feature, day, count) VALUES (?, ?, 'ai_generation', ?, 3)").run('q' + u, u, tashkentDay());
    const r = enqueueAiJob({ userId: u, prompt: 'Mavzu' });
    assert.equal((r as any).code, 'QUOTA_EXCEEDED');

    assert.equal((enqueueAiJob({ userId: user(), prompt: 'x' }) as any).code, 'BAD_REQUEST');

    const orig = aiClient.generate;
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    aiClient.generate = async () => { await gate; return [{ question: 'Savol bor?', options: ['a', 'b'], correctAnswer: 0 }]; };
    try {
      const pro = user();
      activateSubscription(pro, 'pro', { source: 'admin_grant' });
      assert.equal(enqueueAiJob({ userId: pro, prompt: 'Bir' }).ok, true);
      assert.equal(enqueueAiJob({ userId: pro, prompt: 'Ikki' }).ok, true);
      assert.equal((enqueueAiJob({ userId: pro, prompt: 'Uch' }) as any).code, 'TOO_MANY_JOBS');
    } finally {
      release();
      aiClient.generate = orig;
    }

    setSetting('ai_enabled', 'false', 'test');
    try {
      assert.equal((enqueueAiJob({ userId: user(), prompt: 'Mavzu' }) as any).code, 'AI_DISABLED');
    } finally {
      setSetting('ai_enabled', 'true', 'test');
    }
  });

  test("server qayta ishga tushganda yarim qolgan vazifalar bekor qilinadi va kvota qaytariladi", () => {
    const u = user();
    const day = tashkentDay();
    getDatabase().prepare("INSERT INTO usage_counters (id, user_id, feature, day, count) VALUES (?, ?, 'ai_generation', ?, 1)").run('rc' + u, u, day);
    getDatabase().prepare("INSERT INTO ai_jobs (id, user_id, status, prompt, count, quota_day, created_at, updated_at) VALUES (?, ?, 'running', 'x', 5, ?, 1, 1)").run('job' + u, u, day);
    assert.ok(recoverAiJobs() >= 1);
    assert.equal(getAiJob('job' + u, u)!.status, 'failed');
    assert.equal(getEffectiveEntitlements(u).ai_today, 0);
  });
});
