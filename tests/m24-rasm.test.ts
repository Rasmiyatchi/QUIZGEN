/**
 * v6/F2 — rasmli savollar: Word'dan o'qish, saqlash va chegaralar, savol bilan birga berilishi, tozalash, muharrir, bot.
 */
import './helpers/private-db.ts';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { buildDocx, p, picture, pRuns, run } from './helpers/docx.ts';
import { gif, jpeg, png, webp } from './helpers/images.ts';
import { api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';
import { createQuiz, deleteQuiz, forkQuiz, getAttemptQuiz, getDatabase, getQuiz, getReviewQuestions, initDatabase, setReviewAnswer, updateQuiz, upsertUser } from '../src/lib/db.ts';
import { imageInfo } from '../src/lib/image-info.ts';
import { MEDIA_LIMITS, mediaBytes, mediaDir, mediaPath, onMediaFull, saveImage, stagingDir, sweepMedia, sweepStaging } from '../src/lib/media.ts';
import { closeParsePool } from '../src/lib/file-parse.ts';
import { buildOrder, publicQuestion, resolveOrder } from '../src/lib/question-order.ts';
import { gradeAnswers } from '../src/routes/attempts.ts';
import { fitsPoll } from '../src/bot/poll.ts';
import { exportQuiz, toDocx, toHemisTxt } from '../src/services/export.ts';
import { buildSession } from '../src/services/flashcards.ts';
import { QuizCreationService } from '../src/services/quiz-creation.service.ts';
import { hasImages, imageUrl, markedText, MAX_IMAGES_PER_PLACE, textBeside, type Img } from '../shared/media.ts';
import { mergeDraft } from '../shared/draft.ts';

let seq = 0;
const newUser = () => { const id = String(970_000 + ++seq); upsertUser({ id, first_name: 'Aziza' } as any); return id; };
/** Har chaqiruvda boshqa rasm: bir xil baytlar bitta faylga tushadi */
let shade = 0;
const fresh = (w = 40, h = 20) => { shade++; return png(w, h, [shade % 256, (shade >> 8) % 256, 200]); };
const answers = (right = 'A') => p('A) bir') + p('B) ikki') + p(`Javob: ${right}`);
const read = (body: string, pictures: Record<string, [string, Buffer]>, userId = newUser()) =>
  buildDocx(body, false, pictures).then((file) => QuizCreationService.draftFromFile(file, 'a.docx', undefined, { userId }));
const files = (q: { images?: Img[]; optionImages?: Img[][] }) => [...(q.images || []), ...(q.optionImages || []).flat()].map((x) => x.file);
const bytesOf = (file: string) => fs.readFileSync(path.join(mediaDir(), file));
const publish = (userId: string, d: { questions: any[]; review: any[] }) => QuizCreationService.publish({ userId, title: 'Rasmli', questions: mergeDraft(d.questions, d.review) }).quiz!;

before(() => initDatabase());
after(() => closeParsePool());

describe('Rasm turi baytlaridan aniqlanadi', () => {
  test("PNG, JPEG, GIF va WebP o'lchami bilan", () => {
    assert.deepEqual(imageInfo(png(120, 80)), { ext: 'png', w: 120, h: 80 });
    assert.deepEqual(imageInfo(jpeg(640, 480)), { ext: 'jpg', w: 640, h: 480 });
    assert.deepEqual(imageInfo(gif(33, 44)), { ext: 'gif', w: 33, h: 44 });
    for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) assert.deepEqual(imageInfo(webp(kind, 300, 200)), { ext: 'webp', w: 300, h: 200 }, kind);
  });

  test("telefon yonboshlab olgan surat: brauzer uni burib chizadi, eni va bo'yi almashadi", () => {
    assert.deepEqual(imageInfo(jpeg(640, 480, 6)), { ext: 'jpg', w: 480, h: 640 });
    assert.deepEqual(imageInfo(jpeg(640, 480, 3)), { ext: 'jpg', w: 640, h: 480 });
  });

  test("boshqa tur, uzilgan fayl va haddan tashqari katta o'lcham olinmaydi", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const emf = Buffer.concat([Buffer.from([1, 0, 0, 0, 0x6c, 0, 0, 0]), Buffer.alloc(100)]);
    const wmf = Buffer.from([0xd7, 0xcd, 0xc6, 0x9a, 0, 0, 0, 0]);
    const huge = png(1, 1);
    huge.writeUInt32BE(20_000, 16);
    huge.writeUInt32BE(20_000, 20);
    for (const [name, b] of Object.entries({ svg, emf, wmf, huge, bmp: Buffer.from('BM123456789012345678901234567890'), html: Buffer.from('<html>'), empty: Buffer.alloc(0), cut: jpeg(10, 10).subarray(0, 12), zero: png(1, 1).fill(0, 16, 24) })) {
      assert.equal(imageInfo(b), null, name);
    }
  });
});

describe('Word faylidagi rasm savolga tushadi', () => {
  test("savoldagi va variantdagi rasm o'z joyida, tekshirish kutilmaydi", async () => {
    const [q, a, b] = [fresh(200, 100), fresh(), fresh()];
    const d = await read([
      pRuns([run('1. Rasmda nima bor?'), picture('r1')]) + answers('B'),
      p('2. Qaysi biri doira?') + pRuns([run('A) '), picture('r2')]) + pRuns([run('B) '), picture('r3')]) + p('Javob: A'),
      p('3. Oddiy savol?') + answers(),
    ].join(''), { r1: ['image1.png', q], r2: ['image2.png', a], r3: ['image3.png', b] });
    assert.equal(d.review.length, 0);
    assert.equal(d.notice, undefined);
    assert.deepEqual(d.questions.map((x) => [x.question, x.options, x.correctAnswer]), [
      ['Rasmda nima bor? [rasm]', ['bir', 'ikki'], 1], ['Qaysi biri doira?', ['[rasm]', '[rasm]'], 0], ['Oddiy savol?', ['bir', 'ikki'], 0],
    ]);
    const [first, second, third] = d.questions;
    assert.deepEqual(first.images!.map(({ w, h }) => [w, h]), [[200, 100]]);
    assert.ok(bytesOf(first.images![0].file).equals(q));
    assert.deepEqual(second.optionImages!.map((list) => list.length), [1, 1]);
    assert.ok(bytesOf(second.optionImages![0][0].file).equals(a) && bytesOf(second.optionImages![1][0].file).equals(b));
    assert.deepEqual([third.images, third.optionImages, 'images' in third], [undefined, undefined, false]);
    assert.deepEqual(fs.readdirSync(stagingDir()), [], 'vaqtinchalik papkada fayl qolmaydi');
  });

  test("HEMIS shabloni: rasm alohida abzatsda, # belgisi rasmli variant oldida", async () => {
    const d = await read([
      p('Sxemani toping') + pRuns([picture('r1')]) + p('====') + pRuns([run('#'), picture('r2')]) + p('====') + pRuns([picture('r3')]) + p('++++'),
      p('Ikkinchi savol') + p('====') + p('#ha') + p('====') + p("yo'q"),
    ].join(''), { r1: ['1.png', fresh()], r2: ['2.png', fresh()], r3: ['3.png', fresh()] });
    assert.equal(d.review.length, 0);
    assert.equal(d.questions[0].correctAnswer, 0);
    assert.deepEqual([d.questions[0].images!.length, d.questions[0].optionImages!.map((x) => x.length)], [1, [1, 1]]);
  });

  test('bir xil rasm bir marta saqlanadi, boshqa odamning faylida ham', async () => {
    const same = fresh();
    const before = fs.readdirSync(mediaDir()).length;
    const one = await read(pRuns([run('1. Birinchi savol?'), picture('r1')]) + answers() + pRuns([run('2. Ikkinchi savol?'), picture('r2')]) + answers(), { r1: ['a.png', same], r2: ['b.png', same] });
    const two = await read(pRuns([run('1. Boshqa savol?'), picture('r1')]) + answers(), { r1: ['c.png', same] });
    assert.equal(new Set([...one.questions, ...two.questions].flatMap(files)).size, 1);
    assert.equal(fs.readdirSync(mediaDir()).length, before + 1);
  });

  test("ochilmaydigan yoki katta rasm: savol matni bilan tekshirishni kutadi, sababi aytiladi", async () => {
    const d = await read([
      pRuns([run('1. EMF rasm?'), picture('r1')]) + answers('B'),
      pRuns([run('2. Katta rasm?'), picture('r2')]) + answers(),
      pRuns([run("3. Havolasi yo'q rasm?"), picture('r9')]) + answers(),
      p('4. Oddiy savol?') + answers(),
    ].join(''), { r1: ['image1.emf', Buffer.from('EMF')], r2: ['image2.png', png(20, 20, [1, 2, 3], MEDIA_LIMITS.imageBytes)] });
    assert.deepEqual(d.review.map((q) => [q.question, q.reviewReason, q.correctAnswer, q.images]), [
      ['EMF rasm? [rasm]', 'image', 1, undefined], ['Katta rasm? [rasm]', 'image', 0, undefined], ["Havolasi yo'q rasm? [rasm]", 'image', 0, undefined],
    ]);
    assert.equal(d.questions.length, 1);
    assert.equal(d.notice, "3 ta savolda rasm bor, ularni tekshiring. 2 ta rasm ochilmadi: hajmi katta yoki turi mos emas. Word'da uni PNG qilib qayta qo'ying.");
  });

  test("Word'da qirqilgan, burilgan yoki ustiga chizilgan rasm: qo'shiladi, lekin egasi solishtiradi", async () => {
    for (const look of [{ crop: 't="20000"' }, { rot: 90 }, { shape: true }]) {
      const d = await read(pRuns([run('1. Rasmga qarang?'), picture('r1', look)]) + answers('B'), { r1: ['a.png', fresh()] });
      assert.deepEqual(d.review.map((q) => [q.reviewReason, q.correctAnswer, q.images?.length]), [['image', 1, 1]], JSON.stringify(look));
    }
    // Bilinar-bilinmas qirqish va bir oz qiyshaytirish hech narsani yashirmaydi
    const d = await read(pRuns([run('1. Rasmga qarang?'), picture('r1', { crop: 'l="500" r="1200"', rot: 3 })]) + answers(), { r1: ['a.png', fresh()] });
    assert.equal(d.review.length, 0);
  });

  test("faqat oxirgi variant yonidagi rasm keyingi savolniki bo'lishi mumkin: joyi tekshiriladi", async () => {
    const d = await read(p('1. Birinchi savol?') + p('Javob: A') + p('A) bir') + p('B) ikki') + pRuns([picture('r1')]) + p('2. Ikkinchi savol?') + answers(), { r1: ['a.png', fresh()] });
    const held = d.review.find((q) => q.optionImages);
    assert.deepEqual([held?.reviewReason, held?.optionImages?.map((x) => x.length)], ['image', [0, 1]]);
  });

  test('savollardan tashqaridagi rasm saqlanmaydi va aytiladi', async () => {
    const before = mediaBytes();
    const d = await read(pRuns([run('Kafedra logotipi'), picture('r1')]) + p('') + p('1. Birinchi savol?') + answers(), { r1: ['logo.png', fresh()] });
    assert.deepEqual([d.questions.length, d.review.length, d.notice], [1, 0, "1 ta rasm savollardan tashqarida turibdi, u testga qo'shilmadi."]);
    assert.equal(mediaBytes(), before);
  });

  test('bitta fayldan olinadigan rasmlar soni cheklangan, qolgani aytiladi', async () => {
    const limit = MEDIA_LIMITS.perFile;
    MEDIA_LIMITS.perFile = 2;
    try {
      const d = await read([1, 2, 3].map((n) => pRuns([run(`${n}. Savol matni ${n}?`), picture(`r${n}`)]) + answers()).join(''), { r1: ['1.png', fresh()], r2: ['2.png', fresh()], r3: ['3.png', fresh()] });
      assert.deepEqual([d.questions.length, d.review.length], [2, 1]);
      assert.match(d.notice!, /Bitta fayldan 2 tagacha rasm olinadi, 1 tasi qo'shilmadi\./);
    } finally { MEDIA_LIMITS.perFile = limit; }
  });

  test("joy tugasa matn saqlanadi, adminga xabar boradi va keyingi odam faylni rasmlari bilan oladi", async () => {
    const total = MEDIA_LIMITS.totalBytes;
    const told: number[] = [];
    onMediaFull((bytes) => told.push(bytes));
    const file = await buildDocx(pRuns([run('1. Rasmda nima?'), picture('r1')]) + answers('B'), false, { r1: ['a.png', fresh()] });
    MEDIA_LIMITS.totalBytes = mediaBytes();
    try {
      for (let i = 0; i < 2; i++) {
        const d = await QuizCreationService.draftFromFile(file, 'a.docx', undefined, { userId: newUser() });
        assert.deepEqual(d.review.map((q) => [q.question, q.correctAnswer, hasImages(q)]), [['Rasmda nima? [rasm]', 1, false]]);
        assert.match(d.notice!, /Rasmlar uchun joy qolmagan: savollarning matni saqlandi, 1 ta rasm qo'shilmadi\./);
      }
      assert.equal(told.length, 1, 'kuniga bitta xabar');
      assert.deepEqual(saveImage(fresh(), newUser()), { error: 'full' });
    } finally { MEDIA_LIMITS.totalBytes = total; onMediaFull(() => {}); }
    const d = await QuizCreationService.draftFromFile(file, 'a.docx', undefined, { userId: newUser() });
    assert.deepEqual([d.questions.length, d.questions[0]?.images?.length], [1, 1]);
  });

  test('bir odam saqlanmagan rasmlar bilan diskni to\'ldira olmaydi, boshqalarga ta\'siri yo\'q', () => {
    const limit = MEDIA_LIMITS.unsavedBytes;
    const user = newUser();
    const image = fresh();
    MEDIA_LIMITS.unsavedBytes = image.length + 10;
    try {
      assert.ok('image' in saveImage(image, user));
      assert.deepEqual(saveImage(fresh(), user), { error: 'full' });
      assert.ok('image' in saveImage(fresh(), newUser()));
    } finally { MEDIA_LIMITS.unsavedBytes = limit; }
  });

  test("kichik fayldan chiqqan juda katta rasmlar diskni to'ldira olmaydi", async () => {
    const heavy = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`r${i}`, [`b${i}.png`, png(30 + i, 30, [i, 200, 9], 900_000)] as [string, Buffer]]));
    const loose = await buildDocx(Object.keys(heavy).map((k, i) => pRuns([run(`${i + 1}. Rasmda nima bor?`), picture(k)]) + answers('B')).join(''), false, heavy);
    const packed = await (await JSZip.loadAsync(loose)).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    assert.ok(packed.length < 100_000 && loose.length > 5_000_000);
    const user = newUser();
    const d = await QuizCreationService.draftFromFile(packed, 'bomba.docx', undefined, { userId: user });
    assert.deepEqual([d.questions.length, d.review.length], [0, 6]);
    assert.match(d.notice!, /6 ta rasm qo'shilmadi/);
    const whole = await QuizCreationService.draftFromFile(loose, 'oddiy.docx', undefined, { userId: user });
    assert.equal(whole.questions.filter((q) => q.images?.length).length, 6);
  });

  test("kesh: ikkinchi odam ham rasmlari bilan oladi, rasm o'chib ketgan bo'lsa fayl qaytadan o'qiladi", async () => {
    const file = await buildDocx(pRuns([run('1. Rasmda nima?'), picture('r1')]) + answers(), false, { r1: ['a.png', fresh()] });
    const draft = () => QuizCreationService.draftFromFile(file, 'a.docx', undefined, { userId: newUser() });
    const plain = await QuizCreationService.draftFromFile(file, 'a.docx'); // rasmlarsiz o'qilgan nusxa keshda
    assert.equal(plain.review.length, 1);
    const [one, two] = [await draft(), await draft()];
    assert.deepEqual(one.questions[0].images, two.questions[0].images);
    fs.rmSync(path.join(mediaDir(), one.questions[0].images![0].file));
    const three = await draft();
    assert.deepEqual(three.questions[0].images, one.questions[0].images, "o'sha nom bilan tiklanadi: eski testlarda ham ochiladi");
    assert.ok(mediaPath(three.questions[0].images![0].file));
  });
});

describe('Saqlangan testdagi rasmlar', () => {
  const optionQuiz = async (userId: string) => {
    const pics = [fresh(), fresh(), fresh()];
    const d = await read(pRuns([run('1. Qaysi biri doira?'), picture('r0')]) + pRuns([run('A) '), picture('r1')]) + pRuns([run('B) '), picture('r2')]) + p('C) hech biri') + p('Javob: B'), { r0: ['0.png', pics[0]], r1: ['1.png', pics[1]], r2: ['2.png', pics[2]] }, userId);
    return publish(userId, d);
  };

  test("variantlar aralashsa, rasmi ham birga yuradi; asl tartib va joy nomi javobda chiqmaydi", async () => {
    const quiz = getQuiz((await optionQuiz(newUser())).id)!;
    const q = quiz.questions![0];
    const order = [{ id: q.id!, perm: [2, 1, 0] }];
    const [asked] = resolveOrder(quiz.questions!, order);
    const sent = publicQuestion(asked, 0);
    assert.deepEqual(sent.options, ['hech biri', '[rasm]', '[rasm]']);
    assert.deepEqual(sent.optionImages, [[], q.optionImages![1], q.optionImages![0]]);
    assert.deepEqual(sent.images, q.images);
    assert.doesNotMatch(JSON.stringify(sent), /correct|slot|perm|sha256/i);
    for (const file of files(sent)) assert.match(file, /^[0-9a-f]{32}\.png$/);
    // Natijadagi xatolar ro'yxati ham shu tartibda
    assert.deepEqual(gradeAnswers(quiz, order, [0]).wrong[0].optionImages, sent.optionImages);
    assert.equal(gradeAnswers(quiz, order, [1]).score, 1);
  });

  test("rasmsiz savolda javob avvalgidek: yangi maydon yo'q", () => {
    const quiz = createQuiz({ id: '', user_id: newUser(), title: 'Oddiy' }, [{ question: 'Savol?', options: ['a', 'b'], correctAnswer: 0 }]);
    const [asked] = resolveOrder(quiz.questions!, buildOrder(quiz.questions!));
    assert.deepEqual(Object.keys(publicQuestion(asked, 0)), ['id', 'quiz_id', 'question', 'options', 'order_num']);
  });

  test("kartochka, nusxa va xatolar imtihonida ham rasm bor; bot uni oddiy matnli savol deb bermaydi", async () => {
    const user = newUser();
    const quiz = getQuiz((await optionQuiz(user)).id)!;
    const [q] = quiz.questions!;
    assert.deepEqual(files(buildSession(user, quiz.id, quiz.questions!).cards[0]), files(q));
    const copy = forkQuiz(newUser(), quiz.id)!;
    assert.deepEqual(files(copy.questions![0]), files(q));
    const mixed = getAttemptQuiz({ quiz_id: quiz.id, user_id: user, scope: 'mistakes', question_order: [{ id: q.id!, perm: [0, 1, 2] }], setup: null } as any)!;
    assert.deepEqual(files(mixed.questions![0]), files(q));
    assert.equal(fitsPoll(q), false);
    assert.equal(fitsPoll({ question: q.question, options: ['a', 'b'] }), true);
  });

  test("eksport: .docx rasmi bilan va qayta yuklansa o'sha savollar chiqadi, .txt va .xlsx da [rasm]", async () => {
    const user = newUser();
    const quiz = getQuiz((await optionQuiz(user)).id)!;
    const docx = await toDocx(quiz.title, quiz.questions!);
    const back = await QuizCreationService.draftFromFile(docx, 'nusxa.docx', undefined, { userId: user });
    const [q] = quiz.questions!;
    assert.deepEqual(back.review, []);
    assert.deepEqual([back.questions[0].question, back.questions[0].options, back.questions[0].correctAnswer], [q.question, q.options, q.correctAnswer]);
    assert.deepEqual([back.questions[0].images, back.questions[0].optionImages], [q.images, q.optionImages], "bir xil baytlar: o'sha fayllar");
    assert.match(toHemisTxt(quiz.questions!), /doira\? \[rasm\]\n====\n\[rasm\]\n====\n#\[rasm\]\n/);
    // Katta test bo'laklab yuboriladi: hamma rasm bir vaqtda xotirada turmaydi
    const { body } = await exportQuiz('docx', quiz.title, quiz.questions!);
    const parts: Buffer[] = [];
    for await (const part of body as AsyncIterable<Buffer>) parts.push(part);
    const streamed = await QuizCreationService.draftFromFile(Buffer.concat(parts), 'oqim.docx', undefined, { userId: user });
    assert.deepEqual(streamed.questions[0].optionImages, q.optionImages);
    assert.doesNotMatch(String((await exportQuiz('json', quiz.title, quiz.questions!)).body), /[0-9a-f]{32}\.png/);
    // Fayli yo'qolgan rasm nusxani buzmaydi
    fs.rmSync(path.join(mediaDir(), q.images![0].file));
    const partly = await QuizCreationService.draftFromFile(await toDocx(quiz.title, quiz.questions!), 'b.docx', undefined, { userId: user });
    assert.deepEqual(partly.review.map((x) => [x.question, x.reviewReason]), [[q.question, 'image']]);
  });

  test("tekshirish: rasmli savol rasmi bilan ko'rinadi, belgilangach testga kiradi", async () => {
    const user = newUser();
    const d = await read(pRuns([run('1. Burilgan rasm?'), picture('r1', { rot: 180 })]) + answers('B'), { r1: ['a.png', fresh()] }, user);
    const quiz = publish(user, d);
    const [q] = getReviewQuestions(quiz.id);
    assert.deepEqual([q.needsReview, q.images?.length, q.correctAnswer], [true, 1, 1]);
    assert.equal(setReviewAnswer(quiz.id, q.id!, 1), 'ok');
    assert.equal(getQuiz(quiz.id)!.questions![0].images!.length, 1);
  });

  test("muharrir: rasm qo'shiladi, almashadi, o'chadi; rasm yuborilmasa joyida qoladi", async () => {
    const user = newUser();
    const quiz = getQuiz((await optionQuiz(user)).id)!;
    const [q] = quiz.questions!;
    const save = (change: object) => updateQuiz(quiz.id, {}, [{ ...q, images: undefined, optionImages: undefined, ...change }])!.questions![0];
    assert.deepEqual(files(save({ question: 'Boshqa matn [rasm]' })), files(q), 'eski klient rasmlar haqida bilmaydi');
    const added = saveImage(fresh(), user) as { image: Img };
    const replaced = save({ question: 'Savol matni', options: ['', '[rasm]', 'hech biri'], images: [added.image], optionImages: [[], q.optionImages![1], []] });
    assert.deepEqual(files(replaced), [added.image.file, q.optionImages![1][0].file]);
    assert.equal(replaced.question, 'Savol matni [rasm]', "belgi matnda turadi: .txt nusxada savol butun ko'rinmasin");
    const cleared = save({ question: 'Savol matni', options: ['bir', 'ikki', 'uch'], images: [], optionImages: [[], [], []] });
    assert.deepEqual([files(cleared), cleared.question, 'images' in cleared], [[], 'Savol matni', false]);
    // Endigina olib tashlangan rasm turibdi: "Qaytarish" ishlaydi
    sweepMedia();
    assert.deepEqual(files(save({ images: q.images, optionImages: q.optionImages })), files(q));
  });

  test("yo'q yoki begona nom testga kirmaydi: savol rasmsiz yechilmaydi, egasini kutadi", () => {
    const user = newUser();
    const ghost = { file: `${'0'.repeat(32)}.png`, w: 1, h: 1 };
    const quiz = QuizCreationService.publish({ userId: user, title: 'Arvoh', questions: [{ question: 'Rasmda nima?', options: ['a', 'b'], correctAnswer: 1, images: [ghost, { ...ghost, file: '../../quizgen.db' }] }] }).quiz!;
    assert.equal(quiz.questions!.length, 0);
    const [q] = getReviewQuestions(quiz.id);
    assert.deepEqual([q.reviewReason, q.correctAnswer, hasImages(q)], ['image', 1, false]);
  });

  test("test o'chsa, boshqa testda turmagan rasmlar ham o'chadi; yechilgan testniki natija uchun qoladi", async () => {
    const [owner, other] = [newUser(), newUser()];
    const quiz = getQuiz((await optionQuiz(owner)).id)!;
    const names = files(quiz.questions![0]);
    const copy = forkQuiz(other, quiz.id)!;
    updateQuiz(copy.id, {}, [{ ...copy.questions![0], images: [], optionImages: [copy.questions![0].optionImages![0], [], []] }]);
    getDatabase().prepare('UPDATE media_files SET held_until = 0').run();
    assert.ok(deleteQuiz(quiz.id, owner));
    sweepMedia();
    assert.deepEqual(names.map((f) => Boolean(mediaPath(f))), [false, true, false], 'nusxada qolgani turibdi');

    getDatabase().prepare("INSERT INTO attempts (id, user_id, quiz_id, score, total, percentage, answers_given) VALUES ('m24-a', ?, ?, 1, 1, 100, '[1]')").run(other, copy.id);
    assert.ok(deleteQuiz(copy.id, other));
    sweepMedia();
    assert.ok(mediaPath(names[1]));
  });

  test("qoralama saqlansa, rasmlar test bilan birga darhol o'chadigan bo'ladi; saqlanmasa bir kun turadi", async () => {
    const user = newUser();
    const d = await read(pRuns([run('1. Rasmda nima?'), picture('r1')]) + answers(), { r1: ['a.png', fresh()] }, user);
    const [file] = files(d.questions[0]);
    sweepMedia();
    assert.ok(mediaPath(file));
    assert.equal(sweepMedia(Date.now() + 25 * 3600_000) > 0, true);
    assert.equal(mediaPath(file), null);

    const again = await read(pRuns([run('1. Rasmda nima bor?'), picture('r1')]) + answers(), { r1: ['a.png', fresh()] }, user);
    const quiz = publish(user, again);
    assert.ok(deleteQuiz(quiz.id, user));
    sweepMedia();
    assert.equal(mediaPath(files(again.questions[0])[0]), null);
  });

  test("ro'yxatda yo'q faylga tegilmaydi, vaqtinchalik papkadagi eskirgani tozalanadi", () => {
    const stranger = path.join(mediaDir(), `${'a'.repeat(32)}.png`);
    fs.writeFileSync(stranger, 'x');
    const [old, recent] = ['eski', 'yangi'].map((n) => path.join(stagingDir(), n));
    fs.mkdirSync(stagingDir(), { recursive: true });
    for (const f of [old, recent]) fs.writeFileSync(f, 'x');
    fs.utimesSync(old, new Date(Date.now() - 2 * 3600_000), new Date(Date.now() - 2 * 3600_000));
    sweepMedia();
    sweepStaging();
    assert.deepEqual([stranger, old, recent].map((f) => fs.existsSync(f)), [true, false, true]);
    for (const f of [stranger, recent]) fs.rmSync(f);
  });

  test('matn va belgi: rasm yonida belgi yashirinadi, rasmsiz joyda qoladi', () => {
    const list = [{ file: 'x', w: 1, h: 1 }];
    assert.equal(textBeside('Rasmda [rasm] nima?', list), 'Rasmda nima?');
    assert.equal(textBeside('[rasm]', list), '');
    assert.equal(textBeside('Rasmda [rasm] nima?', []), 'Rasmda [rasm] nima?');
    assert.equal(markedText('Savol', list), 'Savol [rasm]');
    assert.equal(markedText('', list), '[rasm]');
    assert.equal(markedText('Savol', []), 'Savol');
  });
});

describe('HTTP', () => {
  let server: TestServer;
  let owner: { uid: string; token: string };
  before(async () => { server = await startTestServer(); owner = await demoLogin(server.url); });
  after(() => server.stop());

  const send = (file: Buffer, name: string, token?: string, route = '/api/media') => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file)]), name);
    return fetch(`${server.url}${route}`, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  };

  test("fayl yuklanadi, saqlanadi, yechiladi va natijada ham rasm bor", async () => {
    const call = api(server.url, owner.token);
    const data = fresh(300, 150);
    const file = await buildDocx(pRuns([run('1. Rasmda nima bor?'), picture('r1')]) + answers('B') + p('2. Oddiy savol?') + answers(), false, { r1: ['a.png', data] });
    const draft: any = await (await send(file, 'fizika.docx', owner.token, '/api/generate-quiz')).json();
    assert.deepEqual([draft.questions.length, draft.review.length], [2, 0]);
    const saved = (await call('POST', '/api/quizzes', { title: 'Fizika', questions: draft.questions })).json as any;
    const id = saved.quiz.id;
    const started = (await call('POST', '/api/attempts', { quizId: id, mode: 'exam' })).json as any;
    const [q] = started.questions;
    assert.equal(q.images.length, 1);
    assert.equal('correctAnswer' in q, false);

    // Rasmni <img> so'raydi: kirish kaliti va cookie yo'q
    const r = await fetch(`${server.url}${imageUrl(q.images[0].file)}`);
    assert.equal(r.status, 200);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(data));
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('cache-control') || '', /max-age=31536000.*immutable/);
    // Faylning vaqti variantlarning asl tartibini bildirib qo'yardi
    assert.deepEqual([r.headers.get('last-modified'), r.headers.get('etag')], [null, null]);

    await call('PATCH', `/api/attempts/${started.attempt.id}/answer`, { questionIndex: 0, optionIndex: 0 });
    const done = (await call('POST', `/api/attempts/${started.attempt.id}/finish`, { answersGiven: [0, 0] })).json as any;
    assert.ok(done.success, JSON.stringify(done));
    const result = (await call('GET', `/api/attempts/${started.attempt.id}`)).json as any;
    assert.deepEqual(result.quiz.questions[0].images, q.images);
    assert.deepEqual([result.attempt.score, result.attempt.answers_given], [1, [0, 0]]);

    await call('DELETE', `/api/quizzes/${id}`);
    assert.equal((await fetch(`${server.url}${imageUrl(q.images[0].file)}`)).status, 200, 'natijasi bor: rasm qoladi');
  });

  test("rasm yo'li faqat o'z nomini taniydi", async () => {
    for (const name of ['yoq.png', `${'0'.repeat(32)}.png`, '..%2Fquizgen.db', '..%2f..%2fpackage.json', 'new', `${'0'.repeat(32)}.svg`]) {
      const r = await fetch(`${server.url}/api/media/${name}`);
      assert.equal(r.status, 404, name);
    }
  });

  test("muharrirdan yuklash: kirgan odam, faqat rasm, hajmi cheklangan", async () => {
    assert.equal((await send(fresh(), 'a.png')).status, 401);
    const ok: any = await (await send(jpeg(64, 48), 'a.png', owner.token)).json();
    assert.match(ok.image.file, /^[0-9a-f]{32}\.jpg$/, 'turi nomidan emas, baytlaridan');
    assert.deepEqual([ok.image.w, ok.image.h], [64, 48]);
    const svg = await send(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'a.png', owner.token);
    assert.equal(svg.status, 400);
    assert.match((await svg.json() as any).error, /PNG, JPEG, GIF yoki WebP/);
    const big = await send(png(10, 10, [1, 1, 1], MEDIA_LIMITS.imageBytes), 'a.png', owner.token);
    assert.equal(big.status, 413);
    assert.match((await big.json() as any).error, /Rasm 1 MB dan katta/);
  });

  test("mehmonning faylidan rasm saqlanmaydi, savoli avvalgidek tekshirishni kutadi", async () => {
    const count = () => fs.readdirSync(path.join(server.dataDir, 'media')).length;
    const before = count();
    const file = await buildDocx(pRuns([run('1. Mehmon rasmi?'), picture('r1')]) + answers(), false, { r1: ['a.png', fresh()] });
    const r: any = await (await send(file, 'a.docx', undefined, '/api/generate-quiz')).json();
    assert.deepEqual([r.questions.length, r.review.length, r.review[0].reviewReason], [0, 1, 'image']);
    assert.equal(count(), before);
  });

  test("bir joydagi rasmlar soni cheklangan", async () => {
    const { image }: any = await (await send(fresh(), 'a.png', owner.token)).json();
    const r = await api(server.url, owner.token)('POST', '/api/quizzes', { title: 'Kop', questions: [{ question: 'Savol?', options: ['a', 'b'], correctAnswer: 0, images: Array(MAX_IMAGES_PER_PLACE + 1).fill(image) }] });
    assert.equal(r.status, 400);
  });
});
