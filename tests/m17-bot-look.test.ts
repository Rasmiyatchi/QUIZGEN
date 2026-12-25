/**
 * M17 — v5 F7: botning yangi ko'rinishi. Asosiy qoida: bitta ish — bitta xabar.
 *
 * Soxta Telegram chatni odam ko'rgandek saqlaydi: yuborilgan xabar qo'shiladi, tahrirlangani o'zgaradi, o'chirilgani yo'qoladi.
 * grammY chaqiruvi ham, to'lov/kirish qismining fetch chaqiruvi ham shu bitta joyga tushadi. Tarmoqqa chiqilmaydi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  initDatabase, getDatabase, upsertUser, getUser, createQuiz, getQuiz, getUserQuizzes, searchPublicQuizzes, createAttempt, getAttempt, getActiveAttempt,
  getDashboard, listAttempts, getQuizLeaderboard, PRICING_PLANS,
} from '../src/lib/db.ts';
import { COMMANDS, createBot, setUpProfile } from '../src/bot/index.ts';
import { botFeatures } from '../src/bot/buttons.ts';
import { BOT_QUESTIONS, buildPoll, fitsPoll } from '../src/bot/poll.ts';
import { SAMPLE_ID } from '../src/bot/sample.ts';
import { plansScreen, accountScreen } from '../src/bot/cards.ts';
import { getSession } from '../src/lib/bot-state.ts';
import { getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import { FileParseError } from '../src/lib/file-parse.ts';
import { env } from '../src/lib/env.ts';
import { autoMinutes, QuizCreationService } from '../src/services/quiz-creation.service.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const botInfo: any = {
  id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false,
  supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: false,
};
const realFetch = globalThis.fetch;

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][]; poll?: any }
let chat: Shown[] = [];
let calls: { method: string; body: any }[] = [];
/** Shu fayldagi hamma testda odamga ketgan matn va tugma yozuvlari */
const everything: string[] = [];
let seq = 1000;
let USER = 910000;
let file = '';
let refuse: (method: string, body: any) => { error_code: number; description: string; parameters?: any } | null = () => null;

function telegram(method: string, body: any): any {
  calls.push({ method, body });
  const error = refuse(method, body);
  if (error) return { ok: false, ...error };
  const keyboard = body?.reply_markup?.inline_keyboard || [];
  for (const t of [body?.text, body?.caption, body?.question, body?.explanation, ...keyboard.flat().map((b: any) => b.text)]) if (typeof t === 'string') everything.push(t);
  const add = (extra: Partial<Shown>) => {
    const m: Shown = { id: ++seq, chat: Number(body.chat_id), text: body.text || '', keyboard, ...extra };
    chat.push(m);
    return { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' } };
  };
  switch (method) {
    case 'sendMessage': return { ok: true, result: { ...add({}), text: body.text } };
    case 'sendPoll': {
      const poll = { id: `p${++seq}`, question: body.question, options: body.options };
      return { ok: true, result: { ...add({ text: body.question, poll: { ...body, id: poll.id } }), poll } };
    }
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
      Object.assign(m, { text: body.text, keyboard });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
    }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    case 'getFile': return { ok: true, result: { file_id: 'f', file_path: 'docs/f.txt' } };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
type Bot = ReturnType<typeof makeBot>;

const seen = (id = USER) => chat.filter((m) => m.chat === id);
const last = (id = USER) => seen(id).at(-1)!;
const buttons = (m: Shown) => m.keyboard.flat() as any[];
const labels = (m: Shown) => buttons(m).map((b) => b.text);
const button = (m: Shown, label: RegExp | string) => {
  const b = buttons(m).find((x) => (typeof label === 'string' ? x.text === label : label.test(x.text)));
  assert.ok(b, `"${label}" tugmasi yo'q: ${labels(m).join(' | ')}`);
  return b;
};
const times = (method: string) => calls.filter((c) => c.method === method).length;

const person = (id = USER, first_name = 'Sardor') => ({ id, is_bot: false, first_name });
const inChat = (id: number, type = 'private') => ({ id, type });
const say = (bot: Bot, text: string, where: any = inChat(USER), who = person()) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: where, from: who, text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) },
} as any);
const sendFile = (bot: Bot, name: string, o: { size?: number; where?: any } = {}) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: o.where || inChat(USER), from: person(), document: { file_id: 'f', file_unique_id: 'u', file_name: name, file_size: o.size ?? 100, mime_type: 'text/plain' } },
} as any);
/** Odam ekrandagi xabarning tugmasini bosadi */
const press = (bot: Bot, m: Shown, label: RegExp | string) => {
  const data = button(m, label).callback_data;
  assert.ok(data, `"${label}" bot tugmasi emas`);
  return pressData(bot, data, m.id);
};
const pressData = (bot: Bot, data: string, messageId: number, where: any = inChat(USER), who = person()) => bot.handleUpdate({
  update_id: ++seq, callback_query: { id: `cb${seq}`, from: who, chat_instance: 'x', data, message: { message_id: messageId, date: 0, chat: where, text: 'x' } },
} as any);
const vote = (bot: Bot, m: Shown, option: number, who = person()) => bot.handleUpdate({ update_id: ++seq, poll_answer: { poll_id: m.poll.id, user: who, option_ids: [option] } } as any);

const TWO = '1. Birinchi savol?\nA) bir\nB) ikki\nJavob: A\n\n2. Ikkinchi savol?\nA) bir\nB) ikki\nJavob: B\n';
const UNCLEAR = '3. Belgisiz savol?\nA) bir\nB) ikki\nC) uch\n';
const question = (n: number, extra: any = {}) => ({ question: `Savol ${n}?`, options: [`to'g'ri ${n}`, 'ikki', 'uch', "to'rt"], correctAnswer: 0, ...extra });
let quizSeq = 0;
function makeQuiz(o: { owner?: number; n?: number; questions?: any[]; visibility?: string; title?: string } = {}) {
  const owner = String(o.owner ?? USER);
  if (!getUser(owner)) upsertUser({ id: owner, first_name: 'Ega', role: 'student' });
  const questions = o.questions || Array.from({ length: o.n ?? 15 }, (_, i) => question(i + 1));
  const visibility = (o.visibility || 'unlisted') as any;
  const id = `m17-${++quizSeq}`;
  return createQuiz(
    { id, slug: `${id}-slug`, user_id: owner, title: o.title || `Test ${quizSeq}`, source_type: 'manual', visibility, is_public: visibility === 'public' ? 1 : 0, status: 'published', total_questions: questions.length, time_limit_minutes: 20 } as any,
    questions.map((q, i) => ({ id: `${id}-${i}`, ...q })),
  );
}

before(() => {
  initDatabase();
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return realFetch(url, init);
    if (u.includes('/file/bot')) return new Response(file);
    return new Response(JSON.stringify(telegram(u.split('/').pop()!, JSON.parse(init.body))), { headers: { 'Content-Type': 'application/json' } });
  }) as any;
});
beforeEach(() => { chat = []; calls = []; USER++; file = TWO; refuse = () => null; botFeatures.inline = true; });
after(() => { globalThis.fetch = realFetch; });

describe('Profil', () => {
  test("buyruqlar TZ'dagi tartibda, menyu tugmasi «Ochish»", async () => {
    await setUpProfile(makeBot(), APP, { menuButton: true });
    assert.deepEqual(COMMANDS.map((c) => c.command), ['start', 'testlarim', 'tariflar', 'hisobim', 'yordam']);
    assert.deepEqual(calls.find((c) => c.method === 'setMyCommands')!.body.commands, COMMANDS);
    assert.deepEqual(calls.find((c) => c.method === 'setChatMenuButton')!.body, { menu_button: { type: 'web_app', text: 'Ochish', web_app: { url: APP } } });
  });

  test("sinov rejimida (polling) hamma odamning menyu tugmasi o'zgartirilmaydi", async () => {
    await setUpProfile(makeBot(), 'https://vaqtinchalik.test', { menuButton: false });
    assert.equal(times('setMyCommands'), 1);
    assert.equal(times('setChatMenuButton'), 0);
  });

  test('beshta buyruq va eski /premium, /status javob beradi', async () => {
    const bot = makeBot();
    for (const [command, re] of [['/start', /Salom/], ['/testlarim', /Mening testlarim/], ['/tariflar', /Tariflar/], ['/hisobim', /Tarif:/], ['/yordam', /Yordam/], ['/premium', /Tariflar/], ['/status', /Tarif:/]] as const) {
      await say(bot, command);
      assert.match(last().text, re, command);
    }
  });
});

describe('/start', () => {
  test("matn TZ'dagidek; test bo'lmasa «Mening testlarim» yo'q", async () => {
    const bot = makeBot();
    await say(bot, '/start');
    assert.equal(seen().length, 1);
    assert.equal(last().text, "<b>Salom, Sardor!</b>\n\nO'qituvchingiz bergan test faylini shu yerga yuboring, imtihonga aylantirib beraman.\n\nHEMIS formati bepul: .docx, .pdf, .txt");
    assert.deepEqual(labels(last()), ['Ilovani ochish', 'Namuna test', 'Qanday ishlaydi?']);
    assert.equal(button(last(), 'Ilovani ochish').web_app.url, APP);
    makeQuiz(); makeQuiz();
    await say(bot, '/start');
    assert.ok(labels(last()).includes('Mening testlarim (2)'));
  });

  test('ism HTML sifatida o\'qilmaydi', async () => {
    await say(makeBot(), '/start', undefined, person(USER, '<b>Ali</b>&'));
    assert.match(last().text, /Salom, &lt;b&gt;Ali&lt;\/b&gt;&amp;!/);
  });

  test("eski odamda pastki klaviatura bir marta olib tashlanadi, ekranda bitta xabar qoladi", async () => {
    upsertUser({ id: String(USER), first_name: 'Sardor', role: 'student' });
    const bot = makeBot();
    await say(bot, '/start');
    const removed = () => calls.filter((c) => c.body?.reply_markup?.remove_keyboard);
    assert.equal(removed().length, 1);
    assert.equal(removed()[0].body.disable_notification, true);
    assert.equal(seen().length, 1);
    await say(bot, '/start');
    assert.equal(removed().length, 1, 'ikkinchi marta shart emas');
  });

  test("tugmalar yangi xabar ochmaydi: butun menyu bitta xabarda aylanadi", async () => {
    makeQuiz({ title: 'Fizika' });
    const bot = makeBot();
    await say(bot, '/start');
    const id = last().id;
    for (const [label, re] of [
      ['Qanday ishlaydi?', /Qanday ishlaydi/], ['Orqaga', /Salom/], ['Namuna test', /Namuna test/], ['Orqaga', /Salom/],
      [/Mening testlarim/, /Mening testlarim/], [/Fizika/, /Havolasi bor odam ochadi/], ['Havola', /\/q\//], ['Orqaga', /Havolasi bor/],
      ["Kutubxonaga qo'shish", /qo'shildi[\s\S]*hamma topa oladi/], ['Kutubxonadan olish', /olindi/], ['Orqaga', /Mening testlarim/], ['Orqaga', /Salom/],
    ] as [string | RegExp, RegExp][]) {
      await press(bot, last(), label);
      assert.match(last().text, re, String(label));
    }
    await pressData(bot, 'view_plans', id);
    await press(bot, last(), 'Hisobim');
    assert.match(last().text, /Tarif:/);
    assert.equal(seen().length, 1);
    assert.equal(last().id, id);
    assert.equal(calls.filter((c) => c.method === 'sendMessage' && !c.body.reply_markup?.remove_keyboard).length, 1);
  });

  test("namuna test bitta, u odamning ro'yxatiga ham, kutubxonaga ham tushmaydi", async () => {
    const bot = makeBot();
    await say(bot, '/start');
    await press(bot, last(), 'Namuna test');
    assert.deepEqual(labels(last()), ['Imtihonni boshlash', `Botda ${BOT_QUESTIONS} ta savol`, 'Orqaga']);
    assert.equal(button(last(), 'Imtihonni boshlash').web_app.url, `${APP}/quiz/${SAMPLE_ID}`);
    await pressData(bot, 's:sample', last().id);
    assert.equal((getDatabase().prepare('SELECT COUNT(*) AS c FROM quizzes WHERE id = ?').get(SAMPLE_ID) as any).c, 1);
    assert.equal(getUserQuizzes(String(USER)).length, 0);
    assert.ok(!searchPublicQuizzes({ q: 'Namuna' }).some((q) => q.id === SAMPLE_ID));
    for (const q of getQuiz(SAMPLE_ID)!.questions!) assert.ok(fitsPoll(q), q.question);
  });
});

describe('Fayl', () => {
  test("QABUL: chatda bitta bot xabari qoladi, u uch holatdan o'tadi", async () => {
    file = `${TWO}\n${UNCLEAR}`;
    await sendFile(makeBot(), 'Fizika <1>.txt');
    const texts = calls.filter((c) => ['sendMessage', 'editMessageText'].includes(c.method)).map((c) => [c.method, c.body.text]);
    const quiz = getUserQuizzes(String(USER))[0];
    assert.deepEqual(texts, [
      ['sendMessage', "Fizika &lt;1&gt;.txt\nO'qiyapman…"],
      ['editMessageText', 'Fizika &lt;1&gt;.txt\n3 ta savol topildi, javoblarni tekshiryapman…'],
      ['editMessageText', `<b>Test tayyor</b>\nFizika &lt;1&gt;\n\n3 savol, ${quiz.time_limit_minutes} daqiqa\n1 ta savolda to'g'ri javob belgilanmagan. Taxmin qilmadik, o'zingiz belgilaysiz.`],
    ]);
    assert.equal(seen().length, 1);
    assert.equal(times('deleteMessage'), 0);
    assert.deepEqual(labels(last()), ['Imtihonni boshlash', 'Botda 2 ta savol', 'Guruhga yuborish', '1 savolni tuzatish']);
    assert.equal(button(last(), 'Imtihonni boshlash').web_app.url, `${APP}/quiz/${quiz.id}`);
    assert.equal(button(last(), '1 savolni tuzatish').web_app.url, `${APP}/create?review=${quiz.id}`);
    assert.equal(quiz.visibility, 'unlisted');
  });

  test("hammasi belgilangan bo'lsa tuzatish tugmasi yo'q", async () => {
    await sendFile(makeBot(), 'a.txt');
    assert.ok(!labels(last()).some((l) => /tuzatish/.test(l)));
    assert.doesNotMatch(last().text, /belgilanmagan/);
  });

  test("birorta javob belgilanmagan: imtihon tugmasi emas, belgilash taklif qilinadi", async () => {
    file = UNCLEAR.replace('3.', '1.');
    await sendFile(makeBot(), 'a.txt');
    assert.match(last().text, /<b>Javoblarni belgilang<\/b>/);
    assert.deepEqual(labels(last()), ['1 savolni tuzatish']);
    assert.equal(seen().length, 1);
  });

  test('xatolar README matni bilan, har biri bitta xabar', async () => {
    const bot = makeBot();
    file = 'Bu yerda savol yo\'q.';
    await sendFile(bot, 'xat.txt');
    assert.match(last().text, /Bu fayldan savol topa olmadik\. Savollar \+\+\+\+ yoki 1\., 2\. bilan ajratilganini tekshiring\./);
    assert.equal(seen().length, 1);
    await sendFile(bot, 'katta.docx', { size: (env.MAX_UPLOAD_MB + 1) * 1024 * 1024 });
    assert.equal(last().text, `Fayl ${env.MAX_UPLOAD_MB} MB dan katta. Rasmlarni olib tashlab, qayta saqlab ko'ring.`);
    await sendFile(bot, 'rasm.png');
    assert.match(last().text, /\.docx/);
    await sendFile(bot, 'eski.doc');
    assert.match(last().text, /eski formati[\s\S]*\.docx/);
    assert.equal(seen().length, 4);
    assert.equal(getUserQuizzes(String(USER)).length, 0);
  });

  test("navbat band yoki kutilmagan xato: xabar o'sha joyda yangilanadi, ichki tafsilot chiqmaydi", async () => {
    const real = QuizCreationService.draftFromFile;
    try {
      QuizCreationService.draftFromFile = async () => { throw new FileParseError('x', 503, 'PARSE_BUSY'); };
      await sendFile(makeBot(), 'a.txt');
      assert.match(last().text, /Hozir fayllar ko'p\. Bir daqiqadan keyin qayta yuboring\./);
      QuizCreationService.draftFromFile = async () => { throw new Error('SQLITE_CORRUPT /srv/data'); };
      await sendFile(makeBot(), 'a.txt');
      assert.match(last().text, /o'qib bo'lmadi/);
      assert.ok(!JSON.stringify(calls).includes('SQLITE'));
      assert.equal(seen().length, 2);
    } finally { QuizCreationService.draftFromFile = real; }
  });

  test("Telegram tahrirni rad etsa natija yo'qolmaydi: bir marta kutib qayta uriniladi, keyin yangi xabar", async () => {
    let limited = 0;
    refuse = (m, b) => (m === 'editMessageText' && /tayyor/.test(b.text) && !limited++ ? { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } } : null);
    await sendFile(makeBot(), 'a.txt');
    assert.match(last().text, /Test tayyor/);
    assert.equal(seen().length, 1);
    refuse = (m) => (m === 'editMessageText' ? { error_code: 400, description: "Bad Request: message can't be edited" } : null);
    await sendFile(makeBot(), 'b.txt');
    assert.match(last().text, /Test tayyor/);
  });

  test('vaqt savol soniga qarab', () => {
    assert.equal(autoMinutes(3), 5);
    assert.equal(autoMinutes(412), 330); // docs/design dagi misol
  });
});

describe('Botda 10 ta savol', () => {
  const odd = [
    question(101, { question: 'U'.repeat(301) }), question(102, { options: ['a', 'v'.repeat(101)] }),
    question(103, { options: ['bir', 'bir', 'uch'] }), question(104, { options: ['a', ' '] }),
  ];

  test("sendPoll joriy Bot API bo'yicha; sig'magan savol o'rniga boshqasi; oxirida bitta xulosa", async () => {
    const quiz = makeQuiz({ questions: [...odd, ...Array.from({ length: 12 }, (_, i) => question(i + 1, i === 0 ? { explanation: 'izoh '.repeat(100) } : {}))] });
    const bot = makeBot();
    await pressData(bot, `b:q:${quiz.id}`, 1);
    await press(bot, last(), `Botda ${BOT_QUESTIONS} ta savol`);
    const right: string[] = [];
    for (let i = 0; i < BOT_QUESTIONS; i++) {
      const polls = seen().filter((m) => m.poll);
      assert.equal(polls.length, i + 1, 'savollar bittadan keladi');
      const p = polls.at(-1)!.poll;
      assert.equal(p.type, 'quiz');
      assert.equal(p.is_anonymous, false);
      assert.ok(!('correct_option_id' in p));
      assert.equal(p.correct_option_ids.length, 1);
      const correct = p.correct_option_ids[0];
      assert.match(p.options[correct].text, /^to'g'ri \d+$/, 'aralashgan variantda ham to\'g\'risi');
      assert.ok(p.question.length <= 300 && p.options.every((o: any) => o.text.length <= 100));
      assert.ok(!p.explanation || p.explanation.length <= 200);
      right.push(p.question.replace(/^\d+\/\d+\. /, ''));
      // 3 tasiga xato javob
      await vote(bot, polls.at(-1)!, i < 7 ? correct : (correct + 1) % p.options.length);
    }
    assert.equal(new Set(right).size, BOT_QUESTIONS, 'savol takrorlanmaydi');
    assert.equal(times('sendPoll'), BOT_QUESTIONS);
    const summary = last();
    assert.match(summary.text, /^<b>10 tadan 7 tasi to'g'ri<\/b>/);
    assert.equal(seen().filter((m) => /tadan/.test(m.text)).length, 1);
    assert.equal(button(summary, 'Xatolarni yechish').web_app.url, `${APP}/quiz/${quiz.id}?mode=retry_wrong`);
    const done = listAttempts(String(USER)).attempts[0];
    assert.equal(done.scope, 'bot');
    assert.equal(done.score, 7);
    assert.ok(getAttempt(done.id)!.time_spent_seconds < 60, 'vaqt soat mintaqasiga adashmaydi');
  });

  test("hammasi to'g'ri bo'lsa xatolar tugmasi yo'q; ikkinchi javob hisobga olinmaydi", async () => {
    const quiz = makeQuiz({ n: 2 });
    const bot = makeBot();
    await pressData(bot, `q:chat:${quiz.id}`, 1);
    const first = last();
    await vote(bot, first, first.poll.correct_option_ids[0]);
    await vote(bot, first, (first.poll.correct_option_ids[0] + 1) % 4);
    await vote(bot, last(), last().poll.correct_option_ids[0]);
    assert.match(last().text, /2 tadan 2 tasi to'g'ri/);
    assert.deepEqual(labels(last()), ['Yana 2 ta savol']);
    assert.equal(times('sendPoll'), 2);
  });

  test("qayta boshlansa eski savolning javobi hisobga olinmaydi; begona odam javob berolmaydi", async () => {
    const quiz = makeQuiz();
    const bot = makeBot();
    await pressData(bot, `q:chat:${quiz.id}`, 1);
    const old = last();
    await pressData(bot, `q:chat:${quiz.id}`, 1);
    const fresh = last();
    await vote(bot, old, 0);
    await vote(bot, fresh, 0, person(USER + 5000));
    assert.equal(times('sendPoll'), 2, 'ikkalasi ham keyingi savolni chaqirmaydi');
    await vote(bot, fresh, 0);
    assert.equal(times('sendPoll'), 3);
  });

  test("birorta savoli sig'maydigan testda tugma yo'q, eski tugma bosilsa sababi aytiladi", async () => {
    const quiz = makeQuiz({ questions: odd });
    const bot = makeBot();
    await pressData(bot, `b:q:${quiz.id}`, 1);
    assert.ok(!labels(last()).some((l) => /^Botda/.test(l)));
    await pressData(bot, `q:chat:${quiz.id}`, last().id);
    assert.equal(times('sendPoll'), 0);
    assert.match(calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)!.body.text, /sig'maydi/);
  });

  test('raqam qo\'shilganda 300 dan oshsa savol raqamsiz ketadi', () => {
    const p = buildPoll({ question: 'U'.repeat(298), options: ['a', 'b'], correct: 1 }, 0, 10);
    assert.equal(p.question.length, 298);
    assert.deepEqual(p.correct_option_ids, [1]);
  });

  test("saytdagi imtihonga aralashmaydi: chala imtihon turadi, natija reyting va kabinetga tushmaydi", async () => {
    const quiz = makeQuiz({ n: 2 });
    const uid = String(USER);
    const exam = createAttempt({ user_id: uid, quiz_id: quiz.id, mode: 'exam', total: 2 });
    const bot = makeBot();
    await pressData(bot, `q:chat:${quiz.id}`, 1);
    assert.equal(getActiveAttempt(uid, quiz.id)?.id, exam.id);
    assert.equal((getDashboard(uid) as any).active?.id ?? exam.id, exam.id);
    assert.ok(!listAttempts(uid).attempts.some((a) => a.scope === 'bot'), 'chala mashq tarixda chiqmaydi');
    await vote(bot, last(), last().poll.correct_option_ids[0]);
    await vote(bot, last(), last().poll.correct_option_ids[0]);
    assert.equal(getActiveAttempt(uid, quiz.id)?.id, exam.id);
    assert.equal(getQuizLeaderboard(quiz.id).length, 0);
    assert.equal(listAttempts(uid).attempts.filter((a) => a.scope === 'bot').length, 1);
  });

  test("uzatilgan so'rovnomada ham yangi maydon o'qiladi, eskisi ham ishlaydi", () => {
    const poll = { type: 'quiz', question: 'Poytaxt?', options: [{ text: 'Toshkent' }, { text: 'Buxoro' }] };
    assert.equal(QuizCreationService.draftFromPoll({ ...poll, correct_option_ids: [1] } as any)?.correctAnswer, 1);
    assert.equal(QuizCreationService.draftFromPoll({ ...poll, correct_option_id: 0 } as any)?.correctAnswer, 0);
    assert.equal(QuizCreationService.draftFromPoll({ ...poll, correct_option_ids: [0, 1] } as any), null, 'ikki to\'g\'ri javob taxmin qilinmaydi');
    assert.equal(QuizCreationService.draftFromPoll(poll as any), null);
  });
});

describe('Guruh va inline', () => {
  const inline = async (bot: Bot, query: string, who = person()) => {
    await bot.handleUpdate({ update_id: ++seq, inline_query: { id: `i${seq}`, from: who, query, offset: '' } } as any);
    return calls.filter((c) => c.method === 'answerInlineQuery').at(-1)!.body;
  };

  test("QABUL: «Guruhga yuborish» aynan shu testni chiqaradi, undagi tugma Mini App'da shu testni ochadi", async () => {
    const quiz = makeQuiz({ title: 'Kimyo', visibility: 'unlisted' });
    makeQuiz({ title: 'Kimyo 2' });
    const bot = makeBot();
    await pressData(bot, `b:q:${quiz.id}`, 1);
    const chosen = button(last(), 'Guruhga yuborish').switch_inline_query_chosen_chat;
    assert.equal(chosen.allow_group_chats, true);
    const answer = await inline(bot, chosen.query);
    assert.equal(answer.is_personal, true);
    assert.deepEqual(answer.results.map((r: any) => r.id), [quiz.id]);
    const [open] = answer.results[0].reply_markup.inline_keyboard.flat();
    assert.equal(open.web_app, undefined, 'guruhda web_app tugmasi ishlamaydi');
    assert.match(open.url, new RegExp(`^https://t\\.me/.+startapp=quiz_${quiz.id}$`));
  });

  test("yopiq test chiqmaydi, egasining o'ziga ham; birovning havolali testi qidiruvda chiqmaydi", async () => {
    const mine = makeQuiz({ title: 'Maxfiyim', visibility: 'private' });
    const other = makeQuiz({ title: 'Maxfiyim birovniki', owner: 777001, visibility: 'unlisted' });
    const bot = makeBot();
    assert.deepEqual((await inline(bot, mine.slug!)).results, []);
    assert.deepEqual((await inline(bot, 'Maxfiyim')).results, []);
    assert.deepEqual((await inline(bot, other.slug!)).results.map((r: any) => r.id), [other.id], 'havolasini bilgan odam yubora oladi');
    await pressData(bot, `b:q:${mine.id}`, 1);
    assert.ok(!labels(last()).includes('Guruhga yuborish'));
  });

  test("inline rejim o'chiq bot: tugma oddiy ulashish oynasini ochadi", async () => {
    const bot = createBot({ token: TOKEN, appUrl: APP, botInfo: { ...botInfo, supports_inline_queries: false } });
    bot.api.config.use(async (_p, method, payload) => telegram(method, payload));
    await setUpProfile(bot, APP, { menuButton: false });
    const quiz = makeQuiz();
    await pressData(bot, `b:q:${quiz.id}`, 1);
    const url = new URL(button(last(), 'Guruhga yuborish').url);
    assert.equal(url.host + url.pathname, 't.me/share/url');
    assert.match(url.searchParams.get('url')!, new RegExp(`startapp=quiz_${quiz.id}$`));
  });

  test("guruhda bot suhbatga aralashmaydi va hisobni ko'rsatmaydi", async () => {
    const group = inChat(-100500, 'supergroup');
    const bot = makeBot();
    await sendFile(bot, 'a.txt', { where: group });
    await say(bot, 'salom hammaga', group);
    await say(bot, '/start@boshqa_bot', group);
    assert.equal(calls.length, 0);
    assert.equal(getUserQuizzes(String(USER)).length, 0);
    await say(bot, '/hisobim', group);
    assert.equal(seen(-100500).length, 1);
    assert.doesNotMatch(last(-100500).text, /Tarif:|Telegram ID/);
    await pressData(bot, 'view_status', last(-100500).id, group);
    assert.doesNotMatch(last(-100500).text, /Tarif:/);
  });

  test('birovning yopiq testi kartada ham, mashqda ham ochilmaydi; uni nashr qilib ham bo\'lmaydi', async () => {
    const closed = makeQuiz({ owner: 777002, visibility: 'private' });
    const open = makeQuiz({ owner: 777002, visibility: 'unlisted' });
    const bot = makeBot();
    await say(bot, '/start');
    const id = last().id;
    for (const data of [`b:q:${closed.id}`, `q:chat:${closed.id}`, `q:share:${closed.id}`, `q:pub:${closed.id}`]) {
      await pressData(bot, data, id);
      assert.equal(last().text, 'Test topilmadi yoki yopiq.', data);
    }
    await say(bot, `/start q_${closed.slug}`);
    assert.equal(last().text, 'Test topilmadi yoki yopiq.');
    await pressData(bot, `q:pub:${open.id}`, id);
    assert.equal(getQuiz(open.id)!.visibility, 'unlisted');
    await say(bot, `/start q_${open.slug}`);
    assert.ok(labels(last()).includes('Imtihonni boshlash'));
    assert.ok(!labels(last()).includes('Tahrirlash'));
  });
});

describe('Usta, tariflar, matn', () => {
  test("matndan test: boshidan oxirigacha bitta bot xabari qoladi", async () => {
    const bot = makeBot();
    await say(bot, '/create');
    await press(bot, last(), 'Matn');
    await say(bot, TWO);
    assert.equal(seen().length, 1);
    await say(bot, 'Mening testim');
    await press(bot, last(), 'Tibbiyot');
    await press(bot, last(), 'Savol soniga qarab');
    await press(bot, last(), 'Faqat men');
    await press(bot, last(), 'Saqlash');
    assert.equal(seen().length, 1);
    assert.match(last().text, /<b>Test tayyor<\/b>\nMening testim/);
    assert.ok(!labels(last()).includes('Guruhga yuborish'), 'yopiq testni guruhdagilar ocholmaydi');
    assert.equal(getUserQuizzes(String(USER))[0].visibility, 'private');
    assert.equal(getSession(USER).state, 'idle');
  });

  test("saqlab bo'lmasa savollar yo'qolmaydi", async () => {
    const real = QuizCreationService.publish;
    const bot = makeBot();
    await say(bot, '/create');
    await press(bot, last(), 'Matn');
    await say(bot, TWO);
    await press(bot, last(), 'Avtomatik nom');
    await press(bot, last(), 'Tibbiyot');
    await press(bot, last(), 'Vaqtsiz');
    await press(bot, last(), 'Havola orqali');
    try {
      QuizCreationService.publish = (() => ({ success: false, message: 'Joy tugadi.', quizLimit: true })) as any;
      await press(bot, last(), 'Saqlash');
    } finally { QuizCreationService.publish = real; }
    assert.match(last().text, /Joy tugadi/);
    await press(bot, last(), 'Qayta saqlash');
    assert.match(last().text, /Test tayyor/);
    assert.equal(seen().length, 1);
  });

  test("narx tarif jadvalidan, limit entitlements'dan", () => {
    const uid = String(USER);
    upsertUser({ id: uid, first_name: 'Sardor', role: 'student' });
    const plans = plansScreen();
    for (const p of Object.values(PRICING_PLANS).filter((x) => x.isActive)) {
      assert.ok(plans.text.includes(p.priceFormatted), p.name);
      assert.ok(plans.reply_markup!.inline_keyboard.flat().some((b: any) => b.callback_data === `buy_plan_${p.id}`));
    }
    const { entitlements, ai_today } = getEffectiveEntitlements(uid);
    assert.ok(accountScreen(uid).text.includes(`${ai_today} / ${entitlements.ai_daily_limit}`));
  });

  test("odamga ketgan hech bir matnda emoji ham, va'da ham yo'q", () => {
    assert.ok(everything.length > 150, `matnlar yig'ildi: ${everything.length}`);
    for (const t of everything) {
      assert.doesNotMatch(t, /\p{Extended_Pictographic}/u, t);
      assert.doesNotMatch(t, /cheksiz|100\s?%|mutlaqo/i, t);
      if (!t.includes('Salom, ')) assert.doesNotMatch(t, /!/, t);
    }
  });

  test("bot manbasida ham emoji yo'q (eski klaviatura yozuvlaridan tashqari)", () => {
    const files = [...fs.readdirSync('src/bot').map((f) => path.join('src/bot', f)), 'src/services/telegram-bot.ts', 'src/services/subscription-cron.ts', 'src/services/payments/manual.ts'];
    for (const f of files) {
      const code = fs.readFileSync(f, 'utf8').replace(/export const MENU = \{[\s\S]*?\} as const;/, '');
      assert.doesNotMatch(code, /\p{Extended_Pictographic}/u, f);
    }
  });
});
