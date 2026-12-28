/**
 * M29 — v6/F8: Telegram quizi. Har qanday savol sig'adi (F8.1), shaxsiy chatda to'liq quiz (F8.2).
 *
 * Soxta Telegram Bot API chegaralarini o'zi tekshiradi (https://core.telegram.org/bots/api#sendpoll): sig'maganini 400 bilan rad etadi.
 * Soat soxta: `wait` vaqtni suradi va server.ts dagi soniyalik taymer o'rniga runQuizTimers() ni chaqiradi.
 */
import './helpers/private-db.ts';
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { Api, GrammyError, HttpError } from 'grammy';
import { png } from './helpers/images.ts';
import {
  closeDatabase, createAttempt, createQuiz, deleteQuiz, getAttempt, getDatabase, getQuiz, getQuizLeaderboard, getUser, initDatabase, listAttempts, updateQuiz, upsertUser,
} from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { runQuizTimers, startChatSolve } from '../src/bot/chat-solve.ts';
import { askParts, canAsk, QUIZ_COUNTS } from '../src/bot/poll.ts';
import { activateSubscription } from '../src/lib/entitlements.ts';
import { seenCounts } from '../src/lib/exam-setup.ts';
import { mediaPath, saveImage } from '../src/lib/media.ts';
import { listOpenMistakes, openMistakes } from '../src/lib/mistakes.ts';
import { buildOrder, resolveOrder } from '../src/lib/question-order.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const botInfo: any = {
  id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false,
  supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: false,
};

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][]; poll?: any; images?: string[] }
let chat: Shown[] = [];
let calls: { method: string; body: any; at: number }[] = [];
let refuse: (method: string, body: any) => { error_code: number; description: string; parameters?: any } | 'network' | null = () => null;
let seq = 5000;
let USER = 860_000;

const plain = (s = '') => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(?:39|x27);/g, "'").replace(/&amp;/g, '&');
/** Bot API qabul qilmaydigan so'rov. Rasm haqiqiy fayl bo'lishi kerak */
function invalid(method: string, b: any): string | null {
  if (method === 'sendMessage' && (!plain(b.text).trim() || plain(b.text).length > 4096)) return 'message is too long';
  if (b.caption && plain(b.caption).length > 1024) return 'message caption is too long';
  if (method === 'sendMediaGroup' && (b.media.length < 2 || b.media.length > 10 || new Set(b.media.map((m: any) => m.type)).size > 1)) return 'wrong album';
  if (method !== 'sendPoll') return null;
  const o = b.options.map((x: any) => x.text);
  if (!b.question.trim() || b.question.length > 300) return 'poll question length must not exceed 300';
  if (o.length < 1 || o.length > 12 || o.some((t: string) => !t.trim() || t.length > 100) || new Set(o).size < o.length) return 'poll options are wrong';
  if ((b.explanation ?? '').length > 200) return 'explanation is too long';
  if (!Array.isArray(b.correct_option_ids) || !(b.correct_option_ids[0] < o.length)) return 'correct_option_ids are wrong';
  if ('open_period' in b && !(b.open_period >= 5 && b.open_period <= 2_628_000)) return 'open_period is wrong';
  return null;
}
const nameOf = (m: any): string => { assert.ok(m.filename, 'rasm fayl bo\'lib ketadi'); return m.filename; };
function telegram(method: string, body: any): any {
  calls.push({ method, body, at: Date.now() });
  const no = refuse(method, body);
  if (no === 'network') throw new HttpError(`Network request for '${method}' failed!`, new Error('ECONNRESET'));
  const wrong = invalid(method, body);
  if (no || wrong) return { ok: false, ...(no || { error_code: 400, description: `Bad Request: ${wrong}` }) };
  const add = (extra: Partial<Shown> = {}) => {
    const m: Shown = { id: ++seq, chat: Number(body.chat_id), text: plain(body.text ?? body.caption), keyboard: body.reply_markup?.inline_keyboard || [], ...extra };
    chat.push(m);
    return { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' } };
  };
  switch (method) {
    case 'sendMessage': return { ok: true, result: add() };
    case 'sendPhoto': return { ok: true, result: add({ images: [nameOf(body.photo)] }) };
    case 'sendDocument': return { ok: true, result: add({ images: [nameOf(body.document)] }) };
    case 'sendMediaGroup': return { ok: true, result: [add({ text: plain(body.media[0].caption), images: body.media.map((m: any) => nameOf(m.media)) })] };
    case 'sendPoll': {
      const poll = { id: `m29p${++seq}`, question: body.question, options: body.options };
      return { ok: true, result: { ...add({ text: body.question, poll: { ...body, id: poll.id }, ...(body.media && { images: [nameOf(body.media.media)] }) }), poll } };
    }
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
      Object.assign(m, { text: plain(body.text), keyboard: body.reply_markup?.inline_keyboard || [] });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
    }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
let bot: ReturnType<typeof makeBot>;

const seen = (id = USER) => chat.filter((m) => m.chat === id);
const last = (id = USER) => seen(id).at(-1)!;
const polls = (id = USER) => seen(id).filter((m) => m.poll);
const labels = (m: Shown) => m.keyboard.flat().map((b) => b.text as string);
const times = (method: string) => calls.filter((c) => c.method === method).length;
const alert = () => calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)?.body.text as string | undefined;
const person = (id = USER) => ({ id, is_bot: false, first_name: 'Sardor' });
const pressData = (data: string, messageId = 1, id = USER) => bot.handleUpdate({
  update_id: ++seq, callback_query: { id: `cb${seq}`, from: person(id), chat_instance: 'x', data, message: { message_id: messageId, date: 0, chat: { id, type: 'private' }, text: 'x' } },
} as any);
const press = (label: RegExp | string, m = last()) => {
  const b = m.keyboard.flat().find((x) => (typeof label === 'string' ? x.text === label : label.test(x.text)));
  assert.ok(b?.callback_data, `"${label}" tugmasi yo'q: ${labels(m).join(' | ')}`);
  return pressData(b.callback_data, m.id);
};
const say = (text: string, id = USER) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: { id, type: 'private' }, from: person(id), text, entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] },
} as any);
const voteOn = (pollId: string, option: number, id = USER) => bot.handleUpdate({ update_id: ++seq, poll_answer: { poll_id: pollId, user: person(id), option_ids: [option] } } as any);
/** Oxirgi savolga javob */
async function answer(right = true) {
  const { poll } = polls().at(-1)!;
  await voteOn(poll.id, right ? poll.correct_option_ids[0] : (poll.correct_option_ids[0] + 1) % poll.options.length);
}
const tick = () => runQuizTimers({ api: bot.api, token: TOKEN, appUrl: APP });
/** Soat yuradi, taymer har soniyada ishlaydi */
async function wait(seconds: number) {
  for (let i = 0; i < seconds; i++) { mock.timers.tick(1000); await tick(); }
}
/** "12/50. Matn" -> 12 */
const numberOf = (m: Shown) => Number(/^(\d+)\//.exec(m.text)?.[1]);

const question = (n: number, extra: any = {}) => ({ question: `Savol ${n}?`, options: [`to'g'ri ${n}`, `ikki ${n}`, `uch ${n}`, `to'rt ${n}`], correctAnswer: 0, ...extra });
let quizSeq = 0;
function makeQuiz(questions: number | any[], owner = USER) {
  if (!getUser(String(owner))) upsertUser({ id: String(owner), first_name: 'Ega', role: 'student' });
  const list = Array.isArray(questions) ? questions : Array.from({ length: questions }, (_, i) => question(i + 1));
  const id = `m29-${++quizSeq}`;
  return createQuiz(
    { id, slug: `${id}-slug`, user_id: String(owner), title: `Tarix <${quizSeq}>`, source_type: 'manual', visibility: 'unlisted', is_public: 0, status: 'published', total_questions: list.length, time_limit_minutes: 20 } as any,
    list.map((q, i) => ({ id: `${id}-${i}`, ...q })),
  );
}
let shade = 0;
/** Diskdagi haqiqiy rasm: har chaqiruvda boshqasi */
const picture = (w = 40, h = 20) => {
  const r = saveImage(png(w, h, [++shade % 256, (shade >> 8) % 256, 29]), String(USER));
  assert.ok('image' in r);
  return r.image;
};
const start = (quizId: string, { count = 0, seconds = 0, pick = 'r' } = {}) => pressData(`t:go:${quizId}:${count}:${seconds}:${pick}`);
const mine = () => listAttempts(String(USER)).attempts;
const mistakes = (quizId: string) => listOpenMistakes(getDatabase(), String(USER), { quizId }).length;
const eventsOf = (name: string) => (getDatabase().prepare('SELECT props FROM events WHERE name = ? AND user_id = ? ORDER BY id').all(name, String(USER)) as any[]).map((r) => JSON.parse(r.props));

before(() => initDatabase());
beforeEach(() => {
  USER++; chat = []; calls = []; refuse = () => null; bot = makeBot();
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
});
afterEach(() => mock.timers.reset());
after(() => mock.reset());

describe("F8.1: hamma savol quizga sig'adi", () => {
  test("QABUL: 1197 savolli testda birorta savol ham, variant ham kesilmaydi va to'g'ri javob o'z joyida", () => {
    // Haqiqiy bazadagi nisbat (Tarixshunoslik): 1092 tasi sig'adi, 75 tasida savol, 30 tasida variant uzun
    const list = Array.from({ length: 1197 }, (_, i) => question(i, i < 75 ? { question: `Uzun savol ${i} <b> & ${'matn '.repeat(65 + (i % 40))}oxiri ${i}?` }
      : i < 105 ? { options: [`to'g'ri ${i} ${'uzun '.repeat(20)}oxiri`, `ikki ${i}`, i === 104 ? `ikki ${i}` : `uch ${i}`, `to'rt ${i}`] } : {}));
    const quiz = makeQuiz(list);
    const asked = resolveOrder(quiz.questions!, buildOrder(quiz.questions!, true));
    assert.equal(asked.length, 1197);
    let twoMessages = 0;
    asked.forEach((a, i) => {
      const parts = askParts(a, i, asked.length)!;
      assert.ok(parts, 'faqat ilovada qoladigan savol yo\'q');
      const poll = (parts.at(-1) as any).poll;
      assert.equal(invalid('sendPoll', poll), null);
      const { question: text, options, correctAnswer } = a.question!;
      if (parts.length === 1) {
        assert.ok(poll.question.endsWith(text), poll.question);
        assert.deepEqual(poll.options.map((o: any) => o.text), a.options);
        assert.equal(poll.options[poll.correct_option_ids[0]].text, options[correctAnswer!]);
        return;
      }
      twoMessages++;
      const shown = plain((parts[0] as any).html);
      assert.ok(shown.startsWith(`${i + 1}/1197\n${text.trim()}\n\n`), shown);
      const lines = shown.split('\n').slice(-options.length);
      assert.deepEqual(lines, a.options.map((o, k) => `${'ABCD'[k]}) ${o}`));
      const letter = poll.options[poll.correct_option_ids[0]].text;
      assert.equal(lines.find((l) => l.startsWith(`${letter})`)), `${letter}) ${options[correctAnswer!]}`);
    });
    assert.equal(twoMessages, 105);
  });

  test("QABUL: uzun va rasmli savollar bot orqali to'g'ri baholanadi", async () => {
    const [q1, a1, b1] = [picture(), picture(), picture()];
    const quiz = makeQuiz([
      question(1, { question: `Uzun ${'savol '.repeat(80)}` }),
      question(2, { options: ['togri '.repeat(30), 'b', 'c'] }),
      question(3, { options: ['bir', 'bir', 'uch'] }),
      question(4, { images: [q1] }),
      question(5, { options: ['', ''], optionImages: [[a1], [b1]] }),
      question(6),
    ]);
    await start(quiz.id);
    for (let i = 0; i < 6; i++) await answer(i !== 5);
    assert.match(last().text, /^6 tadan 5 tasi to'g'ri/);
    assert.equal(getAttempt(mine()[0].id)!.score, 5);
    assert.equal(mistakes(quiz.id), 1);
    assert.equal(polls().length, 6);
  });

  test("savolda bitta rasm: matni ham, rasmi ham so'rovnomaning o'zida", async () => {
    const image = picture();
    const quiz = makeQuiz([question(1, { images: [image] })]);
    await start(quiz.id);
    const m = last();
    assert.equal(m.text, '1/1. Savol 1?', "[rasm] belgisi ko'rinmaydi");
    assert.deepEqual(m.images, [image.file]);
    assert.equal(m.poll.media.type, 'photo');
    assert.equal(seen().filter((x) => x.images).length, 1);
  });

  test("rasm haqiqiy so'rovda fayl bo'lib ketadi (grammY, multipart), diskdagi baytlari bilan", async () => {
    const image = picture(64, 32);
    const quiz = makeQuiz([question(1, { images: [image] })]);
    let body = Buffer.alloc(0);
    let path = '';
    const server = http.createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c) => parts.push(c)).on('end', () => {
        body = Buffer.concat(parts);
        path = req.url!;
        res.setHeader('content-type', 'application/json').end(JSON.stringify({ ok: true, result: { message_id: 1, poll: { id: `real-${USER}` } } }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const api = new Api(TOKEN, { apiRoot: `http://127.0.0.1:${(server.address() as any).port}` });
      assert.equal(await startChatSolve({ api, token: TOKEN, appUrl: APP }, String(USER), quiz.id), null);
    } finally { server.closeAllConnections(); server.close(); }
    assert.match(path, /\/sendPoll$/);
    const text = body.toString('latin1');
    const media = /name="media"\r\n\r\n(\{.*?\})\r\n/.exec(text);
    assert.ok(media, text.slice(0, 600));
    const { type, media: ref } = JSON.parse(media[1]);
    assert.equal(type, 'photo');
    assert.ok(text.includes(`name="${ref.replace('attach://', '')}"`), ref);
    assert.ok(body.includes(fs.readFileSync(mediaPath(image.file)!)), "rasmning o'zi");
  });

  test("rasmli variantlar: bitta to'plam, matnda har variantning rasm raqami, so'rovnomada harflar", async () => {
    const [q1, a1, c1, c2] = [picture(), picture(), picture(), picture()];
    const quiz = makeQuiz([question(1, { images: [q1], options: ['', 'matnli', 'ikki rasm'], optionImages: [[a1], [], [c1, c2]] })]);
    await start(quiz.id);
    const [album, poll] = seen().slice(-2);
    assert.equal(times('sendMediaGroup'), 1);
    const order = resolveOrder(getQuiz(quiz.id)!.questions!, getAttempt(getDatabase().prepare('SELECT attempt_id AS id FROM bot_quizzes WHERE user_id = ?').get(String(USER)).id)!.question_order)[0];
    assert.deepEqual(album.images, [q1, ...order.optionImages!.flat()].map((x) => x.file), "to'plam talaba ko'radigan tartibda");
    const lines = album.text.split('\n');
    assert.deepEqual(lines.slice(0, 2), ['1/1', 'Savol 1?']);
    let n = 1;
    order.optionImages!.forEach((list, k) => {
      const numbers = list.map(() => ++n);
      assert.equal(lines[3 + k], `${'ABC'[k]}) ${[order.options[k].replace('[rasm]', '').trim(), numbers.length && `${numbers.join(', ')}-rasm`].filter(Boolean).join(' ')}`);
    });
    assert.deepEqual(poll.poll.options.map((o: any) => o.text), ['A', 'B', 'C']);
    assert.ok(!poll.images);
  });

  test("matn rasm ostiga sig'masa alohida xabar; juda uzunchoq rasm fayl bo'lib ketadi", async () => {
    const wide = picture(900, 30);
    const quiz = makeQuiz([question(1, { question: 'matn '.repeat(300), images: [wide] })]);
    await start(quiz.id);
    assert.deepEqual(calls.map((c) => c.method).filter((m) => /^send/.test(m)).slice(-3), ['sendDocument', 'sendMessage', 'sendPoll']);
    assert.ok(seen().at(-2)!.text.includes('matn '.repeat(300).trim()));
  });

  test("Telegram'ga umuman sig'maydigan savol: o'rniga boshqasi, oxirida nechtasi ilovada ekani aytiladi", async () => {
    const quiz = makeQuiz([
      question(1, { question: 'U'.repeat(4090) }), question(2, { options: Array.from({ length: 13 }, (_, i) => `v${i}`) }), ...Array.from({ length: 12 }, (_, i) => question(i + 3)),
    ]);
    assert.deepEqual(quiz.questions!.map(canAsk).filter((x) => !x).length, 2);
    await start(quiz.id, { count: 10 });
    for (let i = 0; i < 10; i++) await answer();
    assert.equal(polls().length, 10);
    assert.match(last().text, /10 tadan 10 tasi to'g'ri[\s\S]*2 ta savol faqat ilovada/);
  });

  test("rasmi yo'qolgan yoki Telegram olmagan savol quizni to'xtatmaydi, natijaga ham kirmaydi", async () => {
    const image = picture();
    const quiz = makeQuiz([question(1, { images: [image] }), question(2), question(3), question(4)]);
    fs.rmSync(mediaPath(image.file)!);
    refuse = (m, b) => (m === 'sendPoll' && /Savol 3/.test(b.question) ? { error_code: 400, description: 'Bad Request: something new' } : null);
    await start(quiz.id);
    await answer();
    await answer();
    assert.match(last().text, /^2 tadan 2 tasi to'g'ri[\s\S]*2 ta savol faqat ilovada/);
    assert.equal(getAttempt(mine()[0].id)!.total, 2);
  });

  test("uzun izoh jimgina kesilmaydi", async () => {
    const quiz = makeQuiz([question(1, { explanation: 'izoh '.repeat(100) }), question(2, { explanation: 'Qisqa izoh.' })]);
    const parts = quiz.questions!.map((q) => (askParts(resolveOrder([q], null)[0], 0, 1)![0] as any).poll.explanation);
    assert.ok(parts[0].length <= 200);
    assert.match(parts[0], /izoh… To'liq izoh ilovada\.$/);
    assert.equal(parts[1], 'Qisqa izoh.');
  });
});

describe('F8.2: sozlash', () => {
  test("test kartasidan: bitta xabar, tanlov o'sha joyda yangilanadi, boshlanganda ham", async () => {
    const quiz = makeQuiz(60);
    await pressData(`b:q:${quiz.id}`);
    await press('Telegram quizi');
    assert.deepEqual(labels(last()), ['✓ 10', '25', '50', 'Hammasi (60)', '✓ Vaqtsiz', '15 s', '30 s', '60 s', '✓ Aralash', 'Yangilari', 'Xatolarim', 'Boshlash', 'Orqaga']);
    assert.match(last().text, /60 savol\. Hali tushmagani 60 ta, xatolaringiz 0 ta\./);
    assert.match(last().text, /To'xtatish: \/stop/);
    await press('25');
    await press('30 s');
    await press('Yangilari');
    assert.deepEqual(labels(last()).filter((l) => l.startsWith('✓')), ['✓ 25', '✓ 30 s', '✓ Yangilari']);
    assert.equal(seen().length, 1);
    await press('Boshlash');
    assert.equal(seen().length, 2);
    assert.match(seen()[0].text, /25 savol, har biriga 30 soniya/);
    assert.deepEqual(labels(seen()[0]), []);
    assert.equal(last().poll.open_period, 30);
    assert.match(last().text, /^1\/25\. /);
    assert.deepEqual(eventsOf('tg_quiz_start'), [{ quiz: quiz.id, count: 25, seconds: 30, pick: 'unseen' }]);
    assert.equal(eventsOf('quiz_start').length, 1, 'voronka avvalgidek');
  });

  test("tugmadagi ma'lumot Telegram chegarasida (64 bayt), buzilgan qiymat standartga tushadi", async () => {
    const real = createQuiz({ id: '', user_id: String((makeQuiz(1), USER)), title: 'Haqiqiy ID' } as any, Array.from({ length: 60 }, (_, i) => question(i)));
    await pressData(`t:s:${real.id}:50:60:u`);
    for (const b of last().keyboard.flat()) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
    await pressData(`t:s:${real.id}:7:999:zzz`, last().id);
    assert.deepEqual(labels(last()).filter((l) => l.startsWith('✓')), ['✓ 10', '✓ Vaqtsiz', '✓ Aralash']);
  });

  test("kichik testda son so'ralmaydi", async () => {
    const quiz = makeQuiz(QUIZ_COUNTS[0]);
    await pressData(`t:s:${quiz.id}`);
    assert.deepEqual(labels(last()).slice(0, 4), ['✓ Vaqtsiz', '15 s', '30 s', '60 s']);
    await press('Boshlash');
    assert.match(last().text, /^1\/10\. /);
  });

  test("Yangilari: hali tushmagan savollar; tugagach sababi aytiladi", async () => {
    const quiz = makeQuiz(13);
    await start(quiz.id, { count: 10 });
    for (let i = 0; i < 10; i++) await answer();
    const first = new Set(polls().map((m) => m.text.replace(/^\d+\/\d+\. /, '')));
    chat = [];
    await start(quiz.id, { count: 0, pick: 'u' });
    assert.match(last().text, /^1\/3\. /);
    for (let i = 0; i < 3; i++) await answer();
    for (const m of polls()) assert.ok(!first.has(m.text.replace(/^\d+\/\d+\. /, '')), 'faqat yangilari');
    const before = times('sendPoll');
    await pressData(`t:s:${quiz.id}:10:0:u`);
    assert.match(alert()!, /Yangi savol qolmadi/);
    await start(quiz.id, { pick: 'u' });
    assert.equal(times('sendPoll'), before);
  });

  test("Xatolarim: bepul tarifda yopiq; ochiq tarifda faqat xatolar, to'g'ri topilgani yopiladi, xatosi qoladi", async () => {
    const quiz = makeQuiz(20);
    openMistakes(getDatabase(), String(USER), [3, 5, 8].map((i) => ({ quiz_id: quiz.id, question_id: String(quiz.questions![i].id) })));
    await pressData(`t:s:${quiz.id}`);
    assert.match(last().text, /xatolaringiz 3 ta/);
    await press('Xatolarim');
    assert.match(alert()!, /Xatolar ustida ishlash «[^»]*Start» tarifida/);
    await start(quiz.id, { pick: 'w' });
    assert.match(alert()!, /Xatolar ustida ishlash «[^»]*Start» tarifida/);
    assert.equal(times('sendPoll'), 0);

    activateSubscription(String(USER), 'start');
    await press('Xatolarim');
    assert.ok(labels(last()).includes('✓ Xatolarim'));
    await press('Boshlash');
    assert.match(last().text, /^1\/3\. /);
    await answer(true);
    await answer(true);
    await answer(false);
    assert.equal(mistakes(quiz.id), 1);
    assert.deepEqual(new Set(polls().map((m) => m.text.replace(/^\d+\/\d+\. /, ''))), new Set(['Savol 4?', 'Savol 6?', 'Savol 9?']));
  });

  test("yopiq test begonaga ochilmaydi", async () => {
    const quiz = makeQuiz(5);
    getDatabase().prepare("UPDATE quizzes SET visibility = 'private' WHERE id = ?").run(quiz.id);
    USER++;
    for (const data of [`t:s:${quiz.id}`, `t:go:${quiz.id}:0:0:r`, `t:re:${quiz.id}:0:0:r`]) {
      await pressData(data);
      assert.match(last().text, /topilmadi yoki yopiq/);
    }
    assert.equal(times('sendPoll'), 0);
  });
});

describe('F8.2: yechish', () => {
  test("QABUL: 50 savollik quiz o'rtasida server qayta yonadi va o'sha savoldan davom etadi", async () => {
    const quiz = makeQuiz(60);
    await start(quiz.id, { count: 50, seconds: 30 });
    for (let i = 0; i < 20; i++) { await wait(2); await answer(i % 4 !== 0); }
    const waiting = polls().at(-1)!;
    assert.equal(numberOf(waiting), 21);

    closeDatabase();
    initDatabase();
    bot = makeBot();
    await wait(5);
    assert.equal(polls().length, 21, "savol qayta yuborilmaydi: u chatda turibdi");
    await answer();
    assert.equal(numberOf(last()), 22);
    for (let i = 21; i < 50; i++) await answer();
    assert.match(last().text, /^50 tadan 45 tasi to'g'ri/);
    assert.equal(new Set(polls().map((m) => m.text.replace(/^\d+\/\d+\. /, ''))).size, 50, 'savol takrorlanmaydi');
    const a = getAttempt(mine()[0].id)!;
    assert.deepEqual([a.scope, a.mode, a.total, a.score, a.status], ['bot', 'study', 50, 45, 'completed']);
    assert.equal(a.time_spent_seconds, 45, 'vaqt: javob berishga ketgani');
  });

  test("server savolni yuborayotib o'chsa yoki tarmoq uzilsa, savol yo'qolmaydi", async () => {
    const quiz = makeQuiz(3);
    await start(quiz.id);
    refuse = (m) => (m === 'sendPoll' ? 'network' : null);
    await answer();
    assert.equal(polls().length, 1);
    await wait(12);
    refuse = () => null;
    await wait(6);
    assert.equal(numberOf(last()), 2);
    await wait(60);
    assert.equal(polls().length, 2, 'bir marta');
  });

  test("QABUL: vaqtli quizda ketma-ket ikki savolga javobsiz to'xtaydi, Davom etish o'sha joydan boshlaydi", async () => {
    const quiz = makeQuiz(60);
    await start(quiz.id, { count: 50, seconds: 15 });
    for (let i = 0; i < 18; i++) await answer();
    await wait(16);
    assert.equal(numberOf(last()), 19, 'so\'rovnoma yopilishini kutadi');
    await wait(2);
    assert.equal(numberOf(last()), 20);
    await wait(17);
    assert.match(last().text, /^To'xtatib turdim\. 18\/50\./);
    assert.deepEqual(labels(last()), ['Davom etish', 'Yakunlash']);
    const sent = calls.length;
    await wait(120);
    assert.equal(calls.length, sent, "to'xtab turganda hech narsa yuborilmaydi");

    await press('Davom etish');
    assert.ok(!seen().some((m) => /To'xtatib turdim/.test(m.text)));
    assert.equal(numberOf(last()), 19);
    for (let i = 18; i < 50; i++) await answer();
    assert.match(last().text, /^50 tadan 50 tasi to'g'ri/);
    assert.doesNotMatch(last().text, /Javobsiz/);
  });

  test("bitta javobsiz savol xato emas: Xatolarim'ga tushmaydi, natijada alohida aytiladi", async () => {
    const quiz = makeQuiz(5);
    await start(quiz.id, { seconds: 15 });
    await answer(false);
    await wait(17);
    await answer();
    await wait(17);
    assert.equal(numberOf(last()), 5, "orada javob bor: to'xtamaydi");
    await answer();
    assert.match(last().text, /^5 tadan 2 tasi to'g'ri[\s\S]*Javobsiz: 2/);
    assert.deepEqual(labels(last()), ['Xatolarni yechish', 'Yana boshlash', "Guruhda o'ynash"]);
    assert.equal(mistakes(quiz.id), 1);
  });

  test("oxirgi savol javobsiz qolsa ham yakunlanadi; faqat javobsizlari bo'lsa xatolar tugmasi yo'q", async () => {
    const quiz = makeQuiz(2);
    await start(quiz.id, { seconds: 15 });
    await answer();
    await wait(17);
    assert.match(last().text, /^2 tadan 1 tasi to'g'ri[\s\S]*Javobsiz: 1/);
    assert.deepEqual(labels(last()), ['Yana boshlash', "Guruhda o'ynash"]);
    assert.equal(mistakes(quiz.id), 0);
  });

  test("oxirgi soniyada berilib kechikkan javob ham olinadi va to'xtatishni bekor qiladi", async () => {
    const quiz = makeQuiz(6);
    await start(quiz.id, { seconds: 15 });
    const first = polls()[0].poll;
    await wait(17);
    assert.equal(numberOf(last()), 2);
    await voteOn(first.id, first.correct_option_ids[0]);
    assert.equal(numberOf(last()), 2, 'keyingi savol ikki marta yuborilmaydi');
    await wait(17);
    assert.equal(numberOf(last()), 3, 'ketma-ket ikkinchi emas');
    await say('/stop');
    assert.match(last().text, /^2 tadan 1 tasi to'g'ri/);
  });

  test("/stop: natija yechilganidan, qolgani tushmagan hisoblanadi, kutib turgan savol yopiladi", async () => {
    const quiz = makeQuiz(30);
    await start(quiz.id, { count: 25 });
    await answer();
    await answer(false);
    await answer();
    const open = last();
    await say('/stop');
    assert.match(last().text, /^3 tadan 2 tasi to'g'ri[\s\S]*To'xtatildi: 3\/25/);
    assert.ok(calls.some((c) => c.method === 'stopPoll' && c.body.message_id === open.id));
    const a = getAttempt(mine()[0].id)!;
    assert.deepEqual([a.total, a.answers_given.length, a.question_order!.length, a.percentage], [3, 3, 3, 67]);
    assert.equal(seenCounts(getDatabase(), String(USER), [quiz.id]).size, 3);
    const n = calls.length;
    await voteOn(open.poll.id, 0);
    assert.equal(calls.length, n, "yopilgan savolga javob hech narsani o'zgartirmaydi");
    assert.deepEqual(eventsOf('tg_quiz_finish'), [{ quiz: quiz.id, how: 'stop', answered: 3, total: 25 }]);

    await say('/stop');
    assert.equal(last().text, "Hozir boshlangan quiz yo'q.");
  });

  test("birorta javobsiz to'xtatilsa urinish saqlanmaydi", async () => {
    const quiz = makeQuiz(5);
    await start(quiz.id);
    await say('/stop');
    assert.match(last().text, /natija yo'q/);
    assert.equal((getDatabase().prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?').get(String(USER)) as any).n, 0);
    assert.deepEqual(labels(last()), ['Yana boshlash', "Guruhda o'ynash"]);
    await press('Yana boshlash');
    assert.match(last().text, /^1\/5\. /);
    assert.ok(seen().some((m) => /natija yo'q/.test(m.text)), 'natija xabari joyida qoladi');
  });

  test("yangi quiz boshlansa eskisining javoblari saqlanadi va bu oldindan aytiladi", async () => {
    const [old, next] = [makeQuiz(12), makeQuiz(4)];
    await start(old.id);
    await answer();
    await answer();
    await pressData(`t:s:${next.id}`);
    assert.match(last().text, /Tugamagan quizingiz bor: «Tarix <\d+>», 2\/12\./);
    await press('Davom etish: 2/12');
    assert.equal(numberOf(last()), 3);
    assert.equal(polls().length, 3, "eski savol o'chib, pastda yangidan chiqadi");
    await start(next.id);
    assert.match(last().text, /^1\/4\. /);
    const [saved] = mine();
    assert.deepEqual([saved.quiz_id, saved.total, saved.score], [old.id, 2, 2]);
    assert.equal(eventsOf('tg_quiz_finish')[0].how, 'replaced');
  });

  test("tugamagan quizning so'ralmagan savollari 'yangi' bo'lib qoladi", async () => {
    const quiz = makeQuiz(40);
    await start(quiz.id);
    await answer();
    assert.equal(seenCounts(getDatabase(), String(USER), [quiz.id]).size, 2);
  });

  test("Yakunlash tugmasi va begona odam: birovning quizini davom ettirib ham, yakunlab ham bo'lmaydi", async () => {
    const quiz = makeQuiz(10);
    await start(quiz.id, { seconds: 15 });
    await answer();
    await wait(17);
    await wait(17);
    const paused = last();
    const [on, end] = paused.keyboard.flat().map((b: any) => b.callback_data);
    const owner = USER;
    USER = 869_999;
    await pressData(on);
    assert.match(alert()!, /tugagan/);
    await pressData(end);
    assert.match(alert()!, /tugagan/);
    assert.equal(seen().length, 0);
    USER = owner;
    await pressData(end, paused.id);
    assert.match(last().text, /^1 tadan 1 tasi to'g'ri[\s\S]*To'xtatildi: 1\/10/);
    assert.doesNotMatch(last().text, /Javobsiz/, "telefon yonida bo'lmagan payt sanalmaydi");
    await pressData(on, paused.id);
    assert.match(alert()!, /tugagan/);
  });
});

describe('F8.2: Telegram rad etsa', () => {
  test("429: kutadi, savol yo'qolmaydi, uzun matn ikki marta kelmaydi", async () => {
    const quiz = makeQuiz([question(1, { question: 'uzun '.repeat(90) }), question(2, { question: 'uzun '.repeat(95) })]);
    await start(quiz.id);
    let once = true;
    refuse = (m) => (m === 'sendPoll' && once ? (once = false, { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 9 } }) : null);
    await answer();
    const texts = () => seen().filter((m) => /^2\/2\n/.test(m.text)).length;
    assert.deepEqual([texts(), polls().length], [1, 1]);
    await wait(8);
    assert.equal(polls().length, 1, 'aytilgan vaqtgacha kutadi');
    await wait(1);
    assert.deepEqual([texts(), polls().length], [1, 2]);
    await answer();
    assert.match(last().text, /^2 tadan 2 tasi/);
  });

  test("bot bloklansa quiz jim to'xtaydi, joyi yo'qolmaydi", async () => {
    const quiz = makeQuiz(5);
    await start(quiz.id, { seconds: 15 });
    refuse = (m) => (/^send/.test(m) ? { error_code: 403, description: 'Forbidden: bot was blocked by the user' } : null);
    await answer();
    const n = calls.length;
    await wait(60);
    assert.equal(calls.length, n);
    refuse = () => null;
    await pressData(`t:s:${quiz.id}`);
    await press('Davom etish: 1/5');
    assert.equal(numberOf(last()), 2);
  });

  test("ketma-ket uchta savol olinmasa, qolganini ham sarflamaydi: to'xtab turadi", async () => {
    const quiz = makeQuiz(20);
    refuse = (m) => (m === 'sendPoll' ? { error_code: 400, description: 'Bad Request: something new' } : null);
    await start(quiz.id);
    assert.equal(times('sendPoll'), 3);
    assert.match(last().text, /Savolni yuborib bo'lmadi/);
  });

  test("bir vaqtda ikki taymer qadami bitta savolni ikki marta yubormaydi; to'xtatilgan quizning savoli chatda qolmaydi", async () => {
    const quiz = makeQuiz(5);
    await start(quiz.id, { seconds: 15 });
    await answer();
    mock.timers.tick(17_500);
    await Promise.all([tick(), tick(), tick()]);
    assert.equal(polls().length, 3);
    mock.timers.tick(17_500);
    const sendingNext = answer();
    await Promise.all([sendingNext, say('/stop')]);
    assert.ok(!seen().at(-1)!.poll, 'oxirgisi natija');
    assert.equal((getDatabase().prepare('SELECT COUNT(*) AS n FROM bot_quizzes WHERE user_id = ?').get(String(USER)) as any).n, 0);
  });
});

describe("Avvalgi ishlar o'zgarmaydi", () => {
  test("oldingi versiya tugmasi (q:chat) ham, u boshlab qo'ygan mashq ham ishlaydi", async () => {
    const quiz = makeQuiz(15);
    await pressData(`q:chat:${quiz.id}`);
    assert.match(last().text, /^1\/10\. /);
    assert.ok(!('open_period' in last().poll));
    await say('/stop');

    // Yangilanish paytida javob kutib turgan savol: bot_quizzes da yozuvi yo'q
    const order = buildOrder(getQuiz(quiz.id)!.questions!).slice(0, 3);
    const a = createAttempt({ user_id: String(USER), quiz_id: quiz.id, mode: 'study', scope: 'bot', total: 3, question_order: order });
    getDatabase().prepare('INSERT INTO bot_polls (poll_id, user_id, attempt_id, question_index, created_at) VALUES (?, ?, ?, ?, ?)').run(`old-${USER}`, String(USER), a.id, 0, Date.now());
    await voteOn(`old-${USER}`, 0);
    assert.match(last().text, /^2\/3\. /);
    // Yangilanish orqaga qaytarilib, yana qo'yilgan: savollar ketgan, jadvaldagi o'rin esa surilmagan
    getDatabase().prepare('UPDATE bot_quizzes SET current_index = 0 WHERE attempt_id = ?').run(a.id);
    await answer();
    await answer();
    assert.match(last().text, /^3 tadan 3 tasi to'g'ri/);
  });

  test("QABUL: reytingga kirmaydi, chala imtihonga tegmaydi, tugagach holati tozalanadi", async () => {
    const quiz = makeQuiz(4);
    const exam = createAttempt({ user_id: String(USER), quiz_id: quiz.id, mode: 'exam', total: 4 });
    await start(quiz.id);
    for (let i = 0; i < 4; i++) await answer();
    assert.equal(getQuizLeaderboard(quiz.id).length, 0);
    assert.equal(getAttempt(exam.id)!.status, 'in_progress');
    for (const table of ['bot_quizzes', 'bot_polls']) assert.equal((getDatabase().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(String(USER)) as any).n, 0, table);
  });

  test("quiz paytida savol olib tashlansa yoki test o'chirilsa, bot to'xtab qolmaydi", async () => {
    const quiz = makeQuiz(4);
    await start(quiz.id);
    const asked = polls()[0].text.replace(/^\d+\/\d+\. /, '');
    updateQuiz(quiz.id, {} as any, getQuiz(quiz.id)!.questions!.filter((q) => q.question === asked) as any);
    await answer();
    assert.match(last().text, /^1 tadan 1 tasi to'g'ri/);

    const other = makeQuiz(2);
    await start(other.id);
    deleteQuiz(other.id, String(USER));
    await answer();
    await answer();
    assert.match(last().text, /test o'chirilgan/);
    assert.equal(seen().filter((m) => /test o'chirilgan/.test(m.text)).length, 1);
  });

  test("Xatolik turi haqiqiy grammY xatosi (soxta Telegram shu yo'ldan yuradi)", async () => {
    refuse = () => ({ error_code: 400, description: 'Bad Request' });
    await assert.rejects(bot.api.sendMessage(1, 'x'), GrammyError);
  });
});
