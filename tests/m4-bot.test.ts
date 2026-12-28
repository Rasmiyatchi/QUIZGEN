/**
 * M4 — Telegram bot (grammY): menyu, 5 usulli "Test yaratish" ustasi, /cancel, bazadagi holat, chatda yechish.
 * Telegram tarmog'iga chiqilmaydi: API chaqiruvlari tutib olinadi (transformer), fayl yuklash fetch orqali soxtalashtiriladi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { tashkentDay } from '../shared/tashkent.ts';
import { initDatabase, getDatabase, getQuiz, getAttempt, upsertUser } from '../src/lib/db.ts';
import { getSession } from '../src/lib/bot-state.ts';
import { createBot, MENU } from '../src/bot/index.ts';
import { aiClient } from '../src/services/ai-generator.ts';
import { getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import { env } from '../src/lib/env.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const botInfo = {
  id: 123456789, is_bot: true as const, first_name: 'QuizGen', username: 'qbot', can_join_groups: true,
  can_read_all_group_messages: false, supports_inline_queries: true, can_connect_to_business: false,
  has_main_web_app: false,
};

let calls: { method: string; payload: any }[] = [];
let msgSeq = 100;
let pollSeq = 0;
let updSeq = 1;
let USER = 7000;
const realFetch = globalThis.fetch;
let fileContent = Buffer.from('');

function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: 'https://app.test', botInfo });
  bot.api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, payload });
    switch (method) {
      case 'sendMessage': return { ok: true, result: { message_id: ++msgSeq, date: 0, chat: { id: payload.chat_id, type: 'private' }, text: payload.text } } as any;
      case 'sendPoll': return { ok: true, result: { message_id: ++msgSeq, date: 0, chat: { id: payload.chat_id, type: 'private' }, poll: { id: `poll${++pollSeq}`, question: payload.question, options: payload.options } } } as any;
      case 'getFile': return { ok: true, result: { file_id: payload.file_id, file_path: 'docs/test.txt' } } as any;
      default: return { ok: true, result: true } as any;
    }
  });
  return bot;
}

const from = () => ({ id: USER, is_bot: false, first_name: 'Tester', username: `t${USER}` });
const chat = () => ({ id: USER, type: 'private' as const });

function textUpdate(text: string): any {
  const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
  return { update_id: updSeq++, message: { message_id: ++msgSeq, date: 0, chat: chat(), from: from(), text, ...(entities ? { entities } : {}) } };
}
const cbUpdate = (data: string): any => ({
  update_id: updSeq++,
  callback_query: { id: `cb${updSeq}`, from: from(), chat_instance: 'x', data, message: { message_id: ++msgSeq, date: 0, chat: chat(), text: 'x' } },
});
const docUpdate = (name: string, size = 100): any => ({
  update_id: updSeq++,
  message: { message_id: ++msgSeq, date: 0, chat: chat(), from: from(), document: { file_id: 'f1', file_unique_id: 'u1', file_name: name, file_size: size, mime_type: 'text/plain' } },
});
const pollUpdate = (o: { correct?: number; type?: string }): any => ({
  update_id: updSeq++,
  message: {
    message_id: ++msgSeq, date: 0, chat: chat(), from: from(),
    poll: {
      id: `fp${updSeq}`, question: 'Poytaxt?', options: [{ text: 'Toshkent', voter_count: 0 }, { text: 'Buxoro', voter_count: 0 }],
      total_voter_count: 0, is_closed: false, is_anonymous: false, type: o.type ?? 'quiz', allows_multiple_answers: false,
      ...(o.correct !== undefined ? { correct_option_id: o.correct } : {}),
    },
  },
});
const pollAnswer = (pollId: string, opt: number): any => ({ update_id: updSeq++, poll_answer: { poll_id: pollId, user: from(), option_ids: [opt] } });

// v5/F7: tugma bosilganda yangi xabar yuborilmaydi, o'sha xabar yangilanadi. Shuning uchun matn xabari — ikkalasi ham (DEC-027)
const sent = (method: string) => calls.filter((c) => c.method === method || (method === 'sendMessage' && c.method === 'editMessageText'));
// Eski klaviaturani olib tashlaydigan xabar darhol o'chiriladi, odam uni ko'rmaydi
const lastText = () => sent('sendMessage').filter((c) => !c.payload.reply_markup?.remove_keyboard).at(-1)?.payload.text as string;
const hasButton = (call: any, data: string) =>
  JSON.stringify(call?.payload?.reply_markup?.inline_keyboard || []).includes(data);

const HEMIS = `1. Poytaxt qaysi?
A) Toshkent
B) Buxoro
C) Xiva
D) Qarshi
Javob: A

2. 2+2 nechchi?
A) 3
B) 4
C) 5
D) 6
Javob: B

3. Javobi belgilanmagan savol?
A) bir
B) ikki
C) uch
D) to'rt`;

async function walkToPublish(bot: ReturnType<typeof makeBot>, opts: { title?: string; cat?: number; time?: string; vis: string }) {
  if (opts.title) await bot.handleUpdate(textUpdate(opts.title));
  else await bot.handleUpdate(cbUpdate('w:name:auto'));
  await bot.handleUpdate(cbUpdate(`w:cat:${opts.cat ?? 1}`));
  await bot.handleUpdate(cbUpdate(`w:time:${opts.time ?? '20'}`));
  await bot.handleUpdate(cbUpdate(`w:vis:${opts.vis}`));
  await bot.handleUpdate(cbUpdate('w:pub'));
}

function latestQuizOf(uid: number) {
  const row: any = getDatabase().prepare('SELECT id FROM quizzes WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(String(uid));
  return row ? getQuiz(row.id) : null;
}

describe('M4 — Telegram bot (grammY)', () => {
  before(() => {
    initDatabase();
    globalThis.fetch = (async (url: any, init?: any) => {
      if (String(url).includes('/file/bot')) return new Response(fileContent, { status: 200 });
      return realFetch(url, init);
    }) as any;
  });
  after(() => {
    globalThis.fetch = realFetch;
  });
  beforeEach(() => {
    calls = [];
    USER += 1;
    fileContent = Buffer.from(HEMIS, 'utf8');
  });

  test('/start: bitta xabar, tugmalari ostida; pastki klaviatura endi yuborilmaydi', async () => {
    const bot = makeBot();
    await bot.handleUpdate(textUpdate('/start'));
    assert.equal(sent('sendMessage').length, 1);
    const [call] = sent('sendMessage');
    for (const b of ['s:sample', 's:how']) assert.ok(hasButton(call, b), b);
    assert.equal(call.payload.reply_markup.keyboard, undefined);
  });

  test("➕ Test yaratish: 5 usul tugmasi chiqadi", async () => {
    const bot = makeBot();
    await bot.handleUpdate(textUpdate(MENU.create));
    const call = sent('sendMessage')[0];
    for (const m of ['w:m:file', 'w:m:text', 'w:m:ai', 'w:m:manual', 'w:m:poll']) assert.ok(hasButton(call, m), m);
  });

  test("A) FAYL: savolsiz-javobsiz ustasiz test bo'ladi; javobsiz savol belgilashga qoladi (jimgina 'A' emas); havola orqali ochiladi", async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:file'));
    await bot.handleUpdate(docUpdate('Fizika 1-modul.txt'));
    const quiz = latestQuizOf(USER)!;
    assert.ok(quiz, 'test yaratilmadi');
    assert.equal(quiz.title, 'Fizika 1-modul', 'avtomatik nom = fayl nomi');
    assert.equal(quiz.total_questions, 2);
    assert.equal(quiz.review_count, 1);
    assert.equal(quiz.visibility, 'unlisted');
    assert.equal(quiz.is_public, 0);
    assert.equal(quiz.time_limit_minutes, 5, 'vaqt savol soniga qarab, kamida 5 daqiqa');
    assert.deepEqual(quiz.questions!.map((q) => q.correctAnswer), [0, 1]);
    assert.equal(getSession(USER).state, 'idle', 'usta ochilmaydi');
    assert.match(lastText(), /1 ta savolda to'g'ri javob belgilanmagan/);
    for (const part of ['/quiz/' + quiz.id, 't:s:' + quiz.id]) assert.ok(hasButton(sent('sendMessage').at(-1), part), part);
    // Qolgan amallar test kartasida
    await bot.handleUpdate(cbUpdate('b:q:' + quiz.id));
    for (const part of ['/quiz/' + quiz.id, 't:s:' + quiz.id, 'q:share:' + quiz.id, '/editor/' + quiz.id]) assert.ok(hasButton(sent('sendMessage').at(-1), part), part);
  });

  test("A) FAYL: noto'g'ri format va katta fayl rad etiladi", async () => {
    const bot = makeBot();
    await bot.handleUpdate(docUpdate('rasm.png'));
    assert.match(lastText(), /Faqat/);
    await bot.handleUpdate(docUpdate('katta.docx', 20 * 1024 * 1024));
    // DEC-019: chegara MAX_UPLOAD_MB (default 5) — web va bot uchun bir xil
    assert.match(lastText(), new RegExp(`${env.MAX_UPLOAD_MB} MB`));
    fileContent = Buffer.from('bu test emas');
    await bot.handleUpdate(docUpdate('bosh.txt'));
    assert.match(lastText(), /savol topa olmadik/);
    assert.equal(getSession(USER).state, 'idle');
  });

  test("B) MATN: joylash → nom → kategoriya → vaqt → havola orqali ko'rinish → nashr", async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:text'));
    await bot.handleUpdate(textUpdate('buzuq matn'));
    assert.match(lastText(), /savol topa olmadik/);
    assert.equal(getSession(USER).state, 'await_text', 'xatoda usta davom etadi');
    await bot.handleUpdate(textUpdate(HEMIS));
    await walkToPublish(bot, { title: 'Matndan test', time: '0', vis: 'unlisted', cat: 0 });
    const quiz = latestQuizOf(USER)!;
    assert.equal(quiz.title, 'Matndan test');
    assert.equal(quiz.visibility, 'unlisted');
    assert.equal(quiz.time_limit_minutes, 0);
    assert.equal(quiz.category, 'Umumiy');
  });

  test("C) AI: mavzu → savol soni → FON vazifasi → natija chatga keladi → nashr; kvota tugasa/xato bo'lsa tushuntirish", async () => {
    const bot = makeBot();
    const origGen = aiClient.generate;
    let asked: any = null;
    aiClient.generate = async (source: string, count: number) => {
      asked = { source, count };
      return [
        { question: 'AI savol 1?', options: ['a', 'b', 'c', 'd'], correctAnswer: 2, explanation: 'x' },
        { question: 'Yaroqsiz savol?', options: ['yagona'], correctAnswer: 0 },
      ];
    };
    try {
      await bot.handleUpdate(cbUpdate('w:m:ai'));
      await bot.handleUpdate(textUpdate("O'zbekiston tarixi"));
      assert.ok(hasButton(sent('sendMessage').at(-1), 'w:ai:n:20'));
      await bot.handleUpdate(cbUpdate('w:ai:n:20'));
      assert.match(lastText(), /fonda/);
      assert.equal(getSession(USER).state, 'ai_wait');
      for (let i = 0; i < 50 && getSession(USER).state === 'ai_wait'; i++) await new Promise((r) => setTimeout(r, 40));
      assert.equal(getSession(USER).state, 'name', "natija kelgach usta nom bosqichiga o'tadi");
      assert.equal(asked.count, 20);
      assert.match(lastText(), /1 ta savol/);
      assert.match(lastText(), /yaroqsiz/);
      await walkToPublish(bot, { title: 'AI test', vis: 'public' });
      const quiz = latestQuizOf(USER)!;
      assert.equal(quiz.source_type, 'gemini');
      assert.equal(quiz.visibility, 'public');
      assert.equal(quiz.is_public, 1);

      // AI xato bergan: foydalanuvchiga xabar, kvota qaytariladi
      aiClient.generate = async () => { throw new Error('Gemini ishlamayapti'); };
      const before = getEffectiveEntitlements(String(USER)).ai_today;
      calls = [];
      await bot.handleUpdate(cbUpdate('w:m:ai'));
      await bot.handleUpdate(textUpdate('Yana mavzu'));
      await bot.handleUpdate(cbUpdate('w:ai:n:10'));
      for (let i = 0; i < 50 && getSession(USER).state === 'ai_wait'; i++) await new Promise((r) => setTimeout(r, 40));
      // DEC-021: xom xato matni odamga chiqmaydi, faqat logda qoladi
      assert.match(lastText(), /limitingizdan yechilmadi/);
      assert.doesNotMatch(lastText(), /Gemini ishlamayapti/);
      assert.equal(getSession(USER).state, 'idle');
      assert.equal(getEffectiveEntitlements(String(USER)).ai_today, before, 'kvota qaytarilishi kerak');
    } finally {
      aiClient.generate = origGen;
    }
  });

  test("C) AI: kvota tugagan bo'lsa fon vazifasi ochilmaydi va tarif tugmasi chiqadi", async () => {
    const bot = makeBot();
    getDatabase().prepare("INSERT OR REPLACE INTO usage_counters (id, user_id, feature, day, count) VALUES (?, ?, 'ai_generation', ?, 3)").run('uc' + USER, String(USER), tashkentDay());
    await bot.handleUpdate(cbUpdate('w:m:ai'));
    await bot.handleUpdate(textUpdate('Mavzu'));
    await bot.handleUpdate(cbUpdate('w:ai:n:10'));
    assert.match(lastText(), /limitingiz/);
    assert.ok(hasButton(sent('sendMessage').at(-1), 'view_plans'));
    assert.equal(getSession(USER).state, 'idle');
  });

  test("D) SAVOL-SAVOL: savol → variantlar → to'g'ri javob → yana savol → tugatish → nashr", async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:manual'));
    await bot.handleUpdate(textUpdate('Eng katta okean?'));
    await bot.handleUpdate(textUpdate('Bitta variant'));
    assert.match(lastText(), /2 dan 6 gacha/);
    await bot.handleUpdate(textUpdate('A) Tinch\nB) Atlantika\nC) Hind'));
    assert.ok(hasButton(sent('sendMessage').at(-1), 'w:man:c:2'));
    await bot.handleUpdate(cbUpdate('w:man:c:0'));
    await bot.handleUpdate(cbUpdate('w:man:more'));
    await bot.handleUpdate(textUpdate('1+1?'));
    await bot.handleUpdate(textUpdate('1\n2'));
    await bot.handleUpdate(cbUpdate('w:man:c:1'));
    await bot.handleUpdate(cbUpdate('w:man:done'));
    assert.match(lastText(), /2 ta savol/);
    await walkToPublish(bot, { title: 'Qo\'lda', vis: 'private' });
    const quiz = latestQuizOf(USER)!;
    assert.equal(quiz.source_type, 'manual');
    assert.deepEqual(quiz.questions!.map((q) => [q.question, q.options, q.correctAnswer]), [['Eng katta okean?', ['Tinch', 'Atlantika', 'Hind'], 0], ['1+1?', ['1', '2'], 1]]);
  });

  test("E) QUIZ-POLL forward: to'g'ri javobi ko'rinadigan pollar qabul qilinadi, qolganlari o'tkazib yuboriladi", async () => {
    const bot = makeBot();
    await bot.handleUpdate(pollUpdate({ correct: 0 })); // usta yo'q
    assert.match(lastText(), /avval/);
    await bot.handleUpdate(cbUpdate('w:m:poll'));
    await bot.handleUpdate(pollUpdate({ correct: 1 }));
    await bot.handleUpdate(pollUpdate({})); // to'g'ri javob ko'rinmaydi
    assert.match(lastText(), /o'tkazib yuborildi/);
    await bot.handleUpdate(pollUpdate({ type: 'regular' }));
    await bot.handleUpdate(cbUpdate('w:poll:done'));
    assert.match(lastText(), /1 ta savol/);
    await walkToPublish(bot, { title: 'Pollardan', vis: 'public' });
    const quiz = latestQuizOf(USER)!;
    assert.equal(quiz.total_questions, 1);
    assert.equal(quiz.questions![0].correctAnswer, 1);
  });

  test('/cancel har qanday joyda ishlaydi; menyu tugmasi ustani bekor qiladi', async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:text'));
    assert.equal(getSession(USER).state, 'await_text');
    await bot.handleUpdate(textUpdate('/cancel'));
    assert.equal(getSession(USER).state, 'idle');
    assert.match(lastText(), /Bekor/);
    await bot.handleUpdate(cbUpdate('w:m:ai'));
    await bot.handleUpdate(textUpdate(MENU.library));
    assert.equal(getSession(USER).state, 'idle');
  });

  test("usta holati bazada: bot qayta yaratilsa ham (boshqa nusxa/server qayta ishga tushishi) davom etadi", async () => {
    await makeBot().handleUpdate(cbUpdate('w:m:text'));
    const second = makeBot();
    await second.handleUpdate(textUpdate(HEMIS));
    assert.equal(getSession(USER).state, 'name');
    const row: any = getDatabase().prepare('SELECT state FROM bot_sessions WHERE user_id = ?').get(String(USER));
    assert.equal(row.state, 'name');
  });

  test('eskirgan tugma xavfsiz; bloklangan foydalanuvchiga hech narsa ishlamaydi', async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:pub'));
    assert.match(lastText(), /eskirgan/);
    calls = [];
    upsertUser({ id: String(USER), first_name: 'X', role: 'student' });
    getDatabase().prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(String(USER));
    await bot.handleUpdate(cbUpdate('w:m:text'));
    await bot.handleUpdate(textUpdate(MENU.create));
    assert.equal(getSession(USER).state, 'idle');
    assert.match(lastText(), /bloklangan/);
  });

  test('CHATDA YECHISH: sendPoll (quiz) ketma-ket; poll_answer → ball serverda; takroriy javob hisoblanmaydi', async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:text'));
    await bot.handleUpdate(textUpdate(HEMIS));
    await walkToPublish(bot, { title: 'Chat test', vis: 'unlisted' });
    const quiz = latestQuizOf(USER)!;

    calls = [];
    await bot.handleUpdate(cbUpdate('q:chat:' + quiz.id));
    const polls = sent('sendPoll');
    assert.equal(polls.length, 1);
    assert.equal(polls[0].payload.type, 'quiz');
    assert.equal(polls[0].payload.is_anonymous, false);
    assert.ok(polls[0].payload.options.every((o: any) => o.text.length <= 100));
    // Savollar ham, variantlar ham aralashadi: to'g'ri javob o'rnini so'rovnomaning o'zi aytadi
    const right = () => sent('sendPoll').at(-1)!.payload.correct_option_ids[0];

    await bot.handleUpdate(pollAnswer('poll' + pollSeq, right())); // 1-savol to'g'ri
    assert.equal(sent('sendPoll').length, 2, 'keyingi savol yuborildi');
    await bot.handleUpdate(pollAnswer('poll' + (pollSeq - 1), 3)); // takroriy (eski poll) — e'tiborsiz
    assert.equal(sent('sendPoll').length, 2);
    await bot.handleUpdate(pollAnswer('poll' + pollSeq, (right() + 1) % 4)); // 2-savol noto'g'ri

    assert.match(lastText(), /2 tadan 1 tasi to'g'ri/);
    const att: any = getDatabase().prepare("SELECT id, status, score, total, percentage FROM attempts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1").get(String(USER));
    assert.equal(att.status, 'completed');
    assert.equal(att.score, 1);
    assert.equal(att.total, 2);
    assert.equal(getAttempt(att.id)!.percentage, 50);
    const gam: any = getDatabase().prepare('SELECT xp FROM users WHERE id = ?').get(String(USER));
    assert.ok(gam.xp > 0, 'XP berilishi kerak');
  });

  test("CHATDA YECHISH: yopiq test boshqa foydalanuvchida ishlamaydi; 300 belgidan uzun savol to'liq matni bilan keladi", async () => {
    const owner = USER;
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:manual'));
    await bot.handleUpdate(textUpdate('U'.repeat(400)));
    await bot.handleUpdate(textUpdate('a\nb'));
    await bot.handleUpdate(cbUpdate('w:man:c:0'));
    await bot.handleUpdate(cbUpdate('w:man:more'));
    await bot.handleUpdate(textUpdate('Qisqa savol?'));
    await bot.handleUpdate(textUpdate('a\nb'));
    await bot.handleUpdate(cbUpdate('w:man:c:0'));
    await bot.handleUpdate(cbUpdate('w:man:done'));
    await walkToPublish(bot, { title: 'Maxfiy', vis: 'private' });
    const quiz = latestQuizOf(owner)!;

    calls = [];
    await bot.handleUpdate(cbUpdate('q:chat:' + quiz.id));
    await bot.handleUpdate(pollAnswer('poll' + pollSeq, 0));
    // Savollar aralash tushadi: uzuni birinchi ham, ikkinchi ham bo'lishi mumkin
    assert.deepEqual(sent('sendPoll').map((c) => c.payload.question.replace(/^[12]\/2\. /, '')).sort(), ['Qisqa savol?', 'Yuqoridagi savolning javobi qaysi?']);
    assert.ok(calls.some((c) => c.method === 'sendMessage' && c.payload.text.includes('U'.repeat(400))), 'uzun savol kesilmaydi');

    USER += 1; // boshqa foydalanuvchi
    calls = [];
    await bot.handleUpdate(cbUpdate('q:chat:' + quiz.id));
    assert.equal(sent('sendPoll').length, 0);
    assert.match(lastText(), /yopiq|topilmadi/);
  });

  test("ulashish: yopiq testda ogohlantirish; havola/ommaviy testda 3 xil havola (veb, bot, Mini App startapp)", async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:text'));
    await bot.handleUpdate(textUpdate(HEMIS));
    await walkToPublish(bot, { title: 'Ulashish', vis: 'public' });
    const quiz = latestQuizOf(USER)!;
    calls = [];
    await bot.handleUpdate(cbUpdate('q:share:' + quiz.id));
    const t = lastText();
    assert.ok(t.includes(`https://app.test/q/${quiz.slug}`));
    assert.ok(t.includes(`startapp=${quiz.slug}`));
    assert.ok(t.includes(`start=q_${quiz.slug}`));
  });

  test('kutubxona: mening testlarim ro\'yxati va test kartasi', async () => {
    const bot = makeBot();
    await bot.handleUpdate(cbUpdate('w:m:text'));
    await bot.handleUpdate(textUpdate(HEMIS));
    await walkToPublish(bot, { title: 'Kutubxonadagi', vis: 'private' });
    const quiz = latestQuizOf(USER)!;
    calls = [];
    await bot.handleUpdate(textUpdate(MENU.library));
    assert.ok(hasButton(sent('sendMessage')[0], 'b:mine'));
    await bot.handleUpdate(cbUpdate('b:mine'));
    assert.ok(hasButton(sent('sendMessage').at(-1), 'b:q:' + quiz.id));
    await bot.handleUpdate(cbUpdate('b:q:' + quiz.id));
    assert.match(lastText(), /Kutubxonadagi/);
  });
});
