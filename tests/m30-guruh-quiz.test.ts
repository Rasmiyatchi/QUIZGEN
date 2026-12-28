/**
 * M30 — v6/F8.3: guruhda jonli quiz. Kutish xabari, o'yin, o'rinlar, hisobi yo'q odamlar, guruh limiti, serverning qayta yonishi.
 *
 * Soxta Telegram m29 dagidek chaqiruvlarni tutib oladi va guruhning o'z cheklovini ham tekshiradi: daqiqada 20 tadan ko'p xabar kelsa, 429.
 * Soat soxta: `wait` vaqtni suradi va server.ts dagi soniyalik taymer o'rniga runLiveTimers() ni chaqiradi.
 */
import './helpers/private-db.ts';
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HttpError } from 'grammy';
import { png } from './helpers/images.ts';
import { closeDatabase, createQuiz, deleteQuiz, getDatabase, getQuizLeaderboard, getUser, initDatabase, listAttempts, setQuizVisibility, upsertUser } from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { startChatSolve } from '../src/bot/chat-solve.ts';
import { runLiveTimers, MAX_LIVE } from '../src/bot/live-game.ts';
import { UpdateQueue } from '../src/bot/update-queue.ts';
import { cameFromLive } from '../src/bot/live-results.ts';
import { liveInviteUrl, parseLiveParam } from '../src/bot/live-cards.ts';
import { dropOldLive, getLive, GROUP_LIMIT, liveInChat, wakeLive } from '../src/lib/live-games.ts';
import { saveImage } from '../src/lib/media.ts';
import { listOpenMistakes } from '../src/lib/mistakes.ts';
import { openRoom, roomTop } from '../src/lib/rooms.ts';
import { handleBotMessage } from '../src/services/telegram-bot.ts';
import { pathToStartParam, startParamToPath } from '../shared/start-param.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, has_main_web_app: true };

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: string; text: string; html: string; keyboard: any[][]; poll?: any; images?: number; closed?: boolean }
let chat: Shown[] = [];
let calls: { method: string; body: any; at: number }[] = [];
let refuse: (method: string, body: any) => { error_code: number; description: string; parameters?: any } | 'network' | null = () => null;
let admins: number[] = [];
let seq = 9000;
let OWNER = 890_000;
let GROUP = -100_890_000;
/** Chatga oxirgi daqiqada kelgan xabarlar: haqiqiy Telegram ham serverimiz yonib-o'chishidan qat'i nazar sanaydi */
let arrived = new Map<string, number[]>();
let flooded = 0;

const plain = (s = '') => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(?:39|x27);/g, "'").replace(/&amp;/g, '&');
function telegram(method: string, body: any): any {
  calls.push({ method, body, at: Date.now() });
  const no = refuse(method, body);
  if (no === 'network') throw new HttpError(`Network request for '${method}' failed!`, new Error('ECONNRESET'));
  if (no) return { ok: false, ...no };
  const to = String(body?.chat_id);
  const cost = { sendMessage: 1, sendPhoto: 1, sendDocument: 1, sendPoll: 1, editMessageText: 1, sendMediaGroup: body?.media?.length }[method] ?? 0;
  if (cost && to.startsWith('-')) {
    const minute = (arrived.get(to) ?? []).filter((at) => at > Date.now() - 60_000);
    if (minute.length + cost > 20) { flooded++; return { ok: false, error_code: 429, description: 'Too Many Requests: retry after 30', parameters: { retry_after: 30 } }; }
    arrived.set(to, [...minute, ...Array(cost).fill(Date.now())]);
  }
  const add = (extra: Partial<Shown> = {}) => {
    const m: Shown = { id: ++seq, chat: to, html: body.text ?? body.caption ?? '', text: plain(body.text ?? body.caption), keyboard: body.reply_markup?.inline_keyboard || [], ...extra };
    chat.push(m);
    return { message_id: m.id, date: 0, chat: { id: body.chat_id, type: 'supergroup' } };
  };
  switch (method) {
    case 'sendMessage': return { ok: true, result: add() };
    case 'sendPhoto': return { ok: true, result: add({ images: 1 }) };
    case 'sendMediaGroup': return { ok: true, result: body.media.map((m: any, i: number) => add({ images: 1, text: i ? '' : plain(m.caption) })) };
    case 'sendPoll': {
      const poll = { id: `m30p${++seq}`, question: body.question, options: body.options };
      return { ok: true, result: { ...add({ text: body.question, poll: { ...body, id: poll.id } }), poll } };
    }
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
      Object.assign(m, { text: plain(body.text), html: body.text, keyboard: body.reply_markup?.inline_keyboard || [] });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: body.chat_id } } };
    }
    case 'stopPoll': { const m = chat.find((x) => x.id === body.message_id); if (m) m.closed = true; return { ok: true, result: { id: m?.poll.id } }; }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    case 'getChatAdministrators': return { ok: true, result: admins.map((id) => ({ status: 'administrator', user: { id, is_bot: false, first_name: 'A' } })) };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
let bot: ReturnType<typeof makeBot>;

const seen = (id: number | string = GROUP) => chat.filter((m) => m.chat === String(id));
const last = (id: number | string = GROUP) => seen(id).at(-1)!;
const polls = (id = GROUP) => seen(id).filter((m) => m.poll);
const labels = (m: Shown) => m.keyboard.flat().map((b) => b.text as string);
const button = (m: Shown, label: RegExp | string) => {
  const b = m.keyboard.flat().find((x) => (typeof label === 'string' ? x.text === label : label.test(x.text)));
  assert.ok(b, `"${label}" tugmasi yo'q: ${labels(m).join(' | ')}`);
  return b;
};
const times = (method: string) => calls.filter((c) => c.method === method).length;
const toast = () => calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)?.body.text as string | undefined;
const names: Record<number, string> = {};
const person = (id: number) => ({ id, is_bot: false, first_name: names[id] ?? `Odam${id % 100}` });
const place = (id: number) => ({ id, type: id < 0 ? 'supergroup' : 'private', ...(id < 0 && { title: 'Guruh' }) });
const pressData = (data: string, by: number, where = GROUP, messageId = 1) => bot.handleUpdate({
  update_id: ++seq, callback_query: { id: `cb${seq}`, from: person(by), chat_instance: 'x', data, message: { message_id: messageId, date: 0, chat: place(where), text: 'x' } },
} as any);
const press = (label: RegExp | string, by: number, m = last()) => pressData(button(m, label).callback_data, by, Number(m.chat), m.id);
const write = (text: string, by: number, where = GROUP, extra: any = {}) => bot.handleUpdate({
  update_id: ++seq,
  message: { message_id: ++seq, date: 0, chat: place(where), from: person(by), text, ...(text.startsWith('/') && { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] }), ...extra },
} as any);
const voteOn = (pollId: string, option: number, by: number) => bot.handleUpdate({ update_id: ++seq, poll_answer: { poll_id: pollId, user: person(by), option_ids: [option] } } as any);
/** Guruhdagi oxirgi savolga javob */
const vote = (by: number, right = true, m = polls().at(-1)!) => voteOn(m.poll.id, right ? m.poll.correct_option_ids[0] : (m.poll.correct_option_ids[0] + 1) % m.poll.options.length, by);
const tick = () => runLiveTimers({ api: bot.api, token: TOKEN, appUrl: APP, username: 'qbot' });
async function wait(seconds: number) {
  for (let i = 0; i < seconds; i++) { mock.timers.tick(1000); await tick(); }
}

const question = (n: number, extra: any = {}) => ({ question: `Savol ${n}?`, options: [`to'g'ri ${n}`, `ikki ${n}`, `uch ${n}`, `to'rt ${n}`], correctAnswer: 0, ...extra });
let quizSeq = 0;
function makeQuiz(questions: number | any[], extra: any = {}) {
  if (!getUser(String(OWNER))) upsertUser({ id: String(OWNER), first_name: 'Sardor', role: 'student' });
  const list = Array.isArray(questions) ? questions : Array.from({ length: questions }, (_, i) => question(i + 1));
  const id = `m30-${++quizSeq}`;
  return createQuiz(
    { id, slug: `${id}-slug`, user_id: String(OWNER), title: `Tarix <${quizSeq}>`, source_type: 'manual', visibility: 'unlisted', is_public: 0, status: 'published', total_questions: list.length, time_limit_minutes: 20, ...extra } as any,
    list.map((q, i) => ({ id: `${id}-${i}`, ...q })),
  );
}
const lobby = (quizId: string, count = 10, seconds = 30, tail = '') => write(`/start@qbot live_${quizId}__${count}_${seconds}${tail}`, OWNER);
const game = () => liveInChat(GROUP)!;
/** Kutish xabari, `players` tayyor, birinchi savol guruhda */
async function begin(quizId: string, players: number[], count = 10, seconds = 30) {
  await lobby(quizId, count, seconds);
  const m = last();
  for (const p of players) await press(/^Tayyorman/, p, m);
  await press('Boshlash', OWNER, m);
  const { id } = game();
  await wait(4);
  assert.equal(polls().length, 1, 'birinchi savol keldi');
  return id;
}
/** Hamma javob beradi va keyingi savol keladi */
async function round(players: number[], right: (p: number) => boolean = () => true) {
  const now = polls().length;
  for (const p of players) await vote(p, right(p));
  await wait(3);
  return polls().length > now;
}
/** O'yin oxirigacha */
async function playOut(players: number[], right?: (p: number) => boolean) {
  for (let i = 0; i < 200 && game(); i++) await round(players, right);
  assert.equal(game(), undefined, 'o\'yin tugadi');
}
const attemptsOf = (id: number) => listAttempts(String(id)).attempts;
const eventsOf = (name: string) => (getDatabase().prepare('SELECT user_id, props FROM events WHERE name = ? ORDER BY id').all(name) as any[]).map((r) => ({ user: r.user_id, ...JSON.parse(r.props) }));
const account = (id: number, first_name = `Odam${id % 100}`) => { names[id] = first_name; upsertUser({ id: String(id), first_name, role: 'student' }); return id; };

before(() => initDatabase());
beforeEach(() => {
  OWNER += 20; GROUP--; chat = []; calls = []; refuse = () => null; admins = []; arrived = new Map(); flooded = 0; bot = makeBot();
  names[OWNER] = 'Sardor';
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
});
afterEach(() => {
  mock.timers.reset();
  // Tugamay qolgan o'yin keyingi testning navbatiga aralashmasin
  getDatabase().prepare("UPDATE live_games SET status = 'done', next_at = NULL, redraw_at = NULL").run();
});
after(() => mock.reset());

describe('Boshlash', () => {
  test("sozlash shaxsiy chatda: soni, vaqti, keyin guruh so'raladi", async () => {
    const quiz = makeQuiz(25);
    await pressData(`b:q:${quiz.id}`, OWNER, OWNER);
    await press("Guruhda o'ynash", OWNER, last(OWNER));
    assert.deepEqual(labels(last(OWNER)), ['✓ 10 savol', '20 savol', '15 s', '✓ 30 s', '60 s', 'Guruhni tanlash', 'Orqaga'], '25 savolli testda 30 taligi yo\'q');
    await press('20 savol', OWNER, last(OWNER));
    await press('60 s', OWNER, last(OWNER));
    assert.match(last(OWNER).text, /20 savol, har biriga 60 soniya/);
    const { url } = button(last(OWNER), 'Guruhni tanlash');
    assert.equal(url, `https://t.me/qbot?startgroup=live_${quiz.id}__20_60`);
    assert.equal(seen(OWNER).length, 1, 'bitta ish, bitta xabar');
    assert.ok(new URL(liveInviteUrl('0'.repeat(36), { count: 30, seconds: 60, agreed: true })).searchParams.get('startgroup')!.length <= 64);
    assert.deepEqual(parseLiveParam(`live_${quiz.id}__20_60`), { quizId: quiz.id, count: 20, seconds: 60, agreed: false });
    assert.deepEqual(parseLiveParam('live_abc__999_7'), { quizId: 'abc', count: 10, seconds: 30, agreed: false }, "noma'lum son o'rniga standart");
    for (const bad of ['live_', 'live_abc', 'quiz_abc__20_60', 'live_a b__10_30']) assert.equal(parseLiveParam(bad), null, bad);
  });

  test('kutish xabari: nomi, soni, vaqti, ogohlantirish; "Tayyorman" soni yangilanadi; ikki kishisiz boshlanmaydi', async () => {
    const quiz = makeQuiz(12);
    await lobby(quiz.id);
    const m = last();
    assert.match(m.text, /Tarix <\d+>\n10 savol, har biriga 30 soniya/);
    assert.match(m.text, /Javobingizni guruhdagilar ko'rishi mumkin\./);
    assert.match(m.text, /Sardor «Boshlash» ni bosadi/);
    assert.deepEqual(labels(m), ['Tayyorman (0)', 'Boshlash', 'Bekor qilish']);
    await press(/^Tayyorman/, OWNER);
    assert.match(toast()!, /^Tayyorsiz/);
    await press(/^Tayyorman/, OWNER);
    assert.match(toast()!, /ro'yxatdasiz/);
    await press('Boshlash', OWNER);
    assert.match(toast()!, /Kamida 2 kishi/);
    await press(/^Tayyorman/, OWNER + 1);
    await press('Boshlash', OWNER + 1);
    assert.match(toast()!, /Sardor boshlaydi/, 'boshqasi boshlay olmaydi');
    await wait(6);
    assert.deepEqual(labels(last())[0], 'Tayyorman (2)');
    assert.equal(seen().length, 1, 'yangi xabar emas, o\'sha xabar yangilanadi');
    await press('Boshlash', OWNER);
    await wait(4);
    assert.match(m.text, /O'yin boshlandi/);
    assert.equal(polls()[0].poll.open_period, 30);
    assert.equal(polls()[0].poll.is_anonymous, false);
    assert.equal(polls()[0].poll.type, 'quiz');
    assert.equal(eventsOf('live_start').at(-1).people, 2);
  });

  test("ko'p odam birdan bossa ham xabar har 5 soniyada bir martadan ko'p tahrirlanmaydi", async () => {
    await lobby(makeQuiz(10).id);
    for (let i = 1; i <= 15; i++) { await press(/^Tayyorman/, OWNER + i); await wait(1); }
    await wait(5);
    assert.ok(times('editMessageText') <= 4, String(times('editMessageText')));
    assert.equal(labels(last())[0], 'Tayyorman (15)');
  });

  test("10 daqiqada boshlanmasa bekor bo'ladi, guruh bo'shaydi; bekor qilishni boshlagan odam yoki admin qiladi", async () => {
    const quiz = makeQuiz(10);
    await lobby(quiz.id);
    await wait(601);
    assert.match(last().text, /10 daqiqada boshlanmagani uchun/);
    assert.deepEqual(labels(last()), []);
    assert.equal(game(), undefined);
    await lobby(quiz.id);
    admins = [OWNER + 5];
    await press('Bekor qilish', OWNER + 1);
    assert.match(toast()!, /guruh admini/);
    assert.ok(game());
    await press('Bekor qilish', OWNER + 5);
    await wait(1);
    assert.match(last().text, /bekor qilindi/);
    assert.equal(game(), undefined);
  });

  test("bitta guruhda bitta o'yin: boshqa odamniki ochilmaydi, o'zi qayta ochsa eskisi almashadi", async () => {
    const quiz = makeQuiz(30);
    await lobby(quiz.id, 10);
    const first = last();
    await lobby(quiz.id, 20, 60);
    assert.ok(!chat.includes(first), 'eski kutish xabari o\'chdi');
    assert.match(last().text, /20 savol, har biriga 60 soniya/);
    await write(`/start@qbot live_${quiz.id}__10_30`, OWNER + 1);
    assert.match(last().text, /Bu guruhda o'yin bor/);
    assert.equal(game().question_order.length, 20);
  });

  test("yopiq test: egasidan rozilik so'raladi, begona va roziliksiz havola ochilmaydi, natijada ilova tugmalari yo'q", async () => {
    const quiz = makeQuiz(10, { visibility: 'private' });
    await pressData(`l:s:${quiz.id}`, OWNER, OWNER);
    assert.match(last(OWNER).text, /savollar guruhga ko'rinadi/);
    assert.deepEqual(labels(last(OWNER)), ['Roziman', 'Orqaga']);
    await press('Roziman', OWNER, last(OWNER));
    assert.match(button(last(OWNER), 'Guruhni tanlash').url, /__10_30_1$/);
    await pressData(`l:s:${quiz.id}`, OWNER + 1, OWNER + 1);
    assert.match(last(OWNER + 1).text, /topilmadi yoki yopiq/);

    await lobby(quiz.id);
    assert.match(last().text, /o'ynab bo'lmaydi/);
    await write(`/start@qbot live_${quiz.id}__10_30_1`, OWNER + 1);
    assert.match(last().text, /o'ynab bo'lmaydi/);
    assert.ok(!seen().some((m) => m.text.includes('Tarix')), 'yopiq test nomi guruhga chiqmaydi');
    await lobby(quiz.id, 10, 30, '_1');
    const m = last();
    for (const p of [OWNER, OWNER + 1]) await press(/^Tayyorman/, p, m);
    await press('Boshlash', OWNER, m);
    await wait(4);
    await vote(OWNER + 1);
    await write('/stop', OWNER);
    await wait(1);
    assert.deepEqual(labels(last()), ["Yana o'ynash"]);
    await press("Yana o'ynash", OWNER + 1);
    assert.match(toast()!, /o'ynab bo'lmaydi/, 'yopiq testni begona qayta boshlay olmaydi');
  });

  test("yozishga ruxsat yo'q guruh: sababi boshlagan odamning o'ziga yoziladi, o'yin osilib qolmaydi", async () => {
    refuse = (method, b) => (method === 'sendMessage' && String(b.chat_id) === String(GROUP) ? { error_code: 400, description: 'Bad Request: not enough rights to send text messages to the chat' } : null);
    await lobby(makeQuiz(10).id);
    assert.match(last(OWNER).text, /Guruhga yoza olmadim/);
    assert.equal(game(), undefined);
  });

  test("guruhning yashirin admini ham boshlaydi; bot guruhdagi begona gap va buyruqqa javob bermaydi", async () => {
    const quiz = makeQuiz(10);
    const anonymous = { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' };
    await write(`/start@qbot live_${quiz.id}__10_30`, 0, GROUP, { from: anonymous, sender_chat: { id: GROUP, type: 'supergroup', title: 'Guruh' } });
    assert.match(last().text, /guruh admini «Boshlash» ni bosadi/);
    admins = [OWNER + 3];
    for (const p of [OWNER + 1, OWNER + 2]) await press(/^Tayyorman/, p);
    await press('Boshlash', OWNER + 1);
    assert.match(toast()!, /guruh admini boshlaydi/);
    await press('Boshlash', OWNER + 3);
    await wait(4);
    assert.equal(polls().length, 1);
    const before = seen().length;
    await write('/stop', OWNER + 1);
    await write('salom', OWNER + 1);
    assert.equal(seen().length, before);
    assert.equal(game().status, 'running');
    await write('/stop', 0, GROUP, { from: anonymous, sender_chat: { id: GROUP, type: 'supergroup', title: 'Guruh' } });
    await wait(1);
    assert.match(last().text, /To'xtatildi: 1\/10/);
  });
});

describe("O'yin", () => {
  test("QABUL: guruhda 5 kishi. O'rinlar to'g'ri, ikkinchi javob hisoblanmaydi, kechikkan javob olinmaydi", async () => {
    const quiz = makeQuiz(40);
    const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((i) => account(OWNER + i, ['Ali', 'Vali <b>', 'Guli', 'Hasan', 'Zuhra'][i - 1]));
    const id = await begin(quiz.id, [a, b, c, d], 10);
    // a: 10 ta, b: 9 ta, c va d: 5 tadan (d sekinroq), e "Tayyorman" bosmagan: 3-savoldan qo'shiladi
    for (let i = 0; i < 10; i++) {
      const now = polls().at(-1)!;
      assert.match(now.text, new RegExp(`^${i + 1}/10\\. `));
      await vote(a);
      await vote(a, false);
      await vote(b, i !== 4);
      await vote(c, i < 5);
      if (i >= 2) await vote(e, i === 2);
      await wait(2);
      await vote(d, i < 5);
      await wait(3);
      if (i < 9) assert.equal(polls().length, i + 2, "tayyorlarning hammasi javob berdi: vaqt tugashi kutilmaydi");
      assert.ok(now.closed, 'muddatidan oldin tugagan savol yopiladi');
      await vote(e, true, now); // kechikdi
    }
    const m = last();
    assert.match(m.text, /^Guruh quizi tugadi\nTarix <\d+>\n10 savol, 5 kishi o'ynadi/);
    const lines = m.text.split('\n').filter((l) => /^\d+\. /.test(l));
    assert.deepEqual(lines.map((l) => l.replace(/, \d+ soniya$/, '')), ['1. Ali: 10 ta', '2. Vali <b>: 9 ta', '3. Guli: 5 ta', '4. Hasan: 5 ta', '5. Zuhra: 1 ta']);
    assert.match(m.html, /Vali &lt;b&gt;/);
    // 1–2-savollarda e yo'q edi. 6-savoldan boshlab c, d, e xato qiladi
    assert.match(m.text, /Eng qiyin savol: 6-savol, 5 kishidan 2 tasi topdi/);
    assert.deepEqual(labels(m), ["Yana o'ynash", 'Xatolarimni yechish', 'Testni ochish']);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS n FROM live_answers WHERE game_id = ? AND user_id = ?').get(id, String(a)).n, 10);
    assert.equal(getLive(id)!.status, 'done');
    assert.equal(flooded, 0);
  });

  test("savol va variantlar tartibi hammaga bir xil va aralash; savollar takrorlanmaydi", async () => {
    const quiz = makeQuiz(40);
    const players = [OWNER, OWNER + 1];
    await begin(quiz.id, players, 20);
    await playOut(players);
    const asked = polls().map((p) => p.text.replace(/^\d+\/20\. /, ''));
    assert.equal(new Set(asked).size, 20);
    assert.notDeepEqual(asked, [...asked].sort((x, y) => Number(/\d+/.exec(x)) - Number(/\d+/.exec(y))));
    assert.ok(new Set(polls().map((p) => p.poll.correct_option_ids[0])).size > 1);
    for (const p of polls()) assert.match(p.poll.options[p.poll.correct_option_ids[0]].text, /^to'g'ri/);
  });

  test("hamma javob bermasa vaqt oxirigacha kutiladi; so'rovnomani Telegram'ning o'zi yopadi", async () => {
    await begin(makeQuiz(10).id, [OWNER, OWNER + 1]);
    await vote(OWNER);
    await wait(29);
    assert.equal(polls().length, 1);
    await wait(4);
    assert.equal(polls().length, 2);
    assert.equal(times('stopPoll'), 0);
  });

  test("har 10 savolda oraliq birinchi uchlik, guruhda doim bitta xabarda", async () => {
    const players = [1, 2, 3, 4].map((i) => account(OWNER + i));
    await begin(makeQuiz(40).id, players, 30, 60);
    const boards = () => seen().filter((m) => /savoldan keyin/.test(m.text));
    for (let i = 0; i < 9; i++) await round(players, (p) => p !== players[3]);
    assert.equal(boards().length, 0);
    for (const p of players) await vote(p);
    await wait(8);
    assert.match(boards()[0].text, /^10 savoldan keyin\n1\. .+\n2\. .+\n3\. [^\n]+$/);
    assert.ok(polls().at(-1)!.text.startsWith('11/30'));
    while (polls().length < 25) await round(players);
    assert.match(boards()[0].text, /^20 savoldan keyin/);
    assert.equal(boards().length, 1);
    await playOut(players);
    assert.equal(calls.filter((c) => c.method === 'sendMessage' && /savoldan keyin/.test(c.body.text)).length, 2);
    assert.equal(boards().length, 0, 'yakuniy natija chiqqach oraliq natija kerak emas');
  });

  test("ketma-ket 3 savolga hech kim javob bermasa to'xtaydi; bitta javob sanoqni qaytadan boshlaydi", async () => {
    await begin(makeQuiz(20).id, [OWNER, OWNER + 1], 20, 15);
    await wait(36); // 1- va 2-savol javobsiz
    assert.equal(polls().length, 3);
    await vote(OWNER);
    await wait(18 * 4 + 2);
    assert.equal(polls().length, 6);
    assert.match(last().text, /Ketma-ket 3 savolga hech kim javob bermagani uchun to'xtadi: 6\/20, 1 kishi o'ynadi/);
    assert.equal(game(), undefined);
  });

  test("hech kim javob bermagan o'yin: natija yo'qligi aytiladi, urinish yozilmaydi", async () => {
    await begin(makeQuiz(10).id, [OWNER, OWNER + 1], 10, 15);
    await wait(60);
    assert.match(last().text, /Javob berilmagani uchun natija yo'q/);
    assert.deepEqual(labels(last()), ["Yana o'ynash", 'Testni ochish']);
    assert.equal(attemptsOf(OWNER).length, 0);
  });

  test("to'xtatish: boshlagan odam yoki admin; ochiq savol yopiladi; yakunda yechilgani sanaladi", async () => {
    const players = [account(OWNER + 1), account(OWNER + 2)];
    await begin(makeQuiz(10).id, players);
    await round(players);
    await press("To'xtatish", OWNER + 1, seen()[0]);
    assert.match(toast()!, /guruh admini qila oladi/);
    admins = [OWNER + 9];
    bot = makeBot();
    mock.timers.tick(61_000); // adminlar ro'yxati bir daqiqa eslab qolinadi
    await wait(1);
    const open = polls().at(-1)!;
    await press("To'xtatish", OWNER + 9, seen()[0]);
    await wait(2);
    assert.ok(open.closed);
    assert.match(last().text, /To'xtatildi: 3\/10, 2 kishi o'ynadi/);
    assert.match(seen()[0].text, /O'yin tugadi/);
    assert.deepEqual(labels(seen()[0]), []);
    await vote(OWNER + 1, true, open);
    assert.equal(attemptsOf(OWNER + 1)[0].score, 1, 'yopilgan savolga javob olinmaydi');
  });

  test("`Yana o'ynash` shu guruhda yangi kutish xabarini ochadi, har kim bosa oladi", async () => {
    const quiz = makeQuiz(7);
    await begin(quiz.id, [OWNER, OWNER + 1]);
    await playOut([OWNER, OWNER + 1]);
    assert.match(last().text, /\n7 savol, 2 kishi/, '10 tadan kam savolli test butunicha o\'ynaladi');
    await press("Yana o'ynash", OWNER + 1);
    assert.match(last().text, /7 savol, har biriga 30 soniya/);
    assert.equal(game().started_by, String(OWNER + 1));
    assert.equal(getUser(String(OWNER + 1)), null, 'tugma bosgan odamga hisob ochilmaydi');
  });
});

describe('Kimning javobi qayerda qoladi', () => {
  test("QABUL: hisobi yo'q odam uchun users da yozuv paydo bo'lmaydi, hisobi borniki tarixiga va Xatolarim'ga tushadi", async () => {
    const quiz = makeQuiz(10);
    const known = account(OWNER + 1), stranger = OWNER + 2;
    await begin(quiz.id, [known, stranger]);
    for (let i = 0; i < 10; i++) await round([known, stranger], () => i >= 3);
    assert.equal(getUser(String(stranger)), null);
    assert.equal(attemptsOf(stranger).length, 0);
    const [a] = attemptsOf(known);
    assert.deepEqual([a.score, a.total, a.mode, a.scope, a.status], [7, 10, 'study', 'bot', 'completed']);
    assert.equal(listOpenMistakes(getDatabase(), String(known), { quizId: quiz.id }).length, 3);
    assert.match(last().text, /Odam\d+: 7 ta/, 'natijada ikkalasi ham bor');
    const e = eventsOf('live_finish').at(-1);
    assert.deepEqual([e.people, e.known, e.asked, e.how], [2, 1, 10, 'done']);
    // Oddiy gap ham hisob ochmaydi, botga yozilgan buyruq esa ochadi
    await write('salom hammaga', stranger);
    assert.equal(getUser(String(stranger)), null);
    await write('/start', stranger, stranger);
    assert.ok(getUser(String(stranger)));
  });

  test("begona odam «Xatolarimni yechish»ni bosib kirsa, o'z javoblari tarixiga o'tadi, ikkinchi marta yozilmaydi", async () => {
    const quiz = makeQuiz(10);
    const stranger = OWNER + 2;
    await begin(quiz.id, [OWNER, stranger]);
    for (let i = 0; i < 10; i++) await round([OWNER, stranger], () => i >= 4);
    const urls = last().keyboard.flat().filter((b) => b.url).map((b) => new URL(b.url).searchParams.get('startapp'));
    assert.deepEqual(urls, [`livex_${quiz.id}`, `liveq_${quiz.id}`]);
    assert.equal(startParamToPath(urls[0]), `/quiz/${quiz.id}?mode=retry_wrong&from=live`);
    assert.equal(startParamToPath(urls[1]), `/quiz/${quiz.id}?from=live`);
    for (const p of urls) assert.equal(pathToStartParam(startParamToPath(p)!), p);

    account(stranger); // Mini App'ga kirganda hisob ochiladi (server.ts, /api/auth/tma)
    cameFromLive(TOKEN, String(stranger), urls[1]);
    assert.equal(attemptsOf(stranger).length, 0, '"Testni ochish" javoblarni ko\'chirmaydi');
    cameFromLive(TOKEN, String(stranger), urls[0]);
    cameFromLive(TOKEN, String(stranger), urls[0]);
    assert.deepEqual(attemptsOf(stranger).map((a) => a.score), [6]);
    assert.equal(listOpenMistakes(getDatabase(), String(stranger), { quizId: quiz.id }).length, 4);
    assert.deepEqual(eventsOf('live_to_app').filter((e) => e.user === String(stranger)), [{ user: String(stranger), quiz: quiz.id, button: 'quiz' }], 'kuniga bir marta sanaladi');
    for (const bad of [null, undefined, '', 'livex_', 'quiz_abc', 'livex_yoq-test']) cameFromLive(TOKEN, String(stranger), bad);
    assert.equal(attemptsOf(stranger).length, 1);
  });

  test("Mini App havolasi sozlanmagan botda tugma bot chatiga olib keladi va test kartasi chiqadi", async () => {
    const quiz = makeQuiz(10);
    const real = globalThis.fetch;
    const texts: string[] = [];
    globalThis.fetch = (async (_url: any, init: any) => { texts.push(JSON.parse(init.body).text); return Response.json({ ok: true, result: { message_id: 1 } }); }) as any;
    try {
      const id = account(OWNER + 1);
      await handleBotMessage(TOKEN, APP, { chat: { id, type: 'private' }, from: person(id), text: `/start liveq_${quiz.id}` });
      assert.match(texts[0], /Tarix/);
      assert.equal(eventsOf('live_to_app').at(-1).user, String(id));
    } finally { globalThis.fetch = real; }
  });

  test("QABUL: reyting, xona va imtihon natijalari o'zgarmaydi", async () => {
    const quiz = makeQuiz(10);
    const known = account(OWNER + 1);
    const room = openRoom(quiz.id, GROUP, String(OWNER), {});
    await begin(quiz.id, [OWNER, known]);
    await playOut([OWNER, known]);
    assert.equal(attemptsOf(known).length, 1);
    assert.equal(getQuizLeaderboard(quiz.id).length, 0);
    assert.equal(roomTop(room.id, 5).people, 0);
  });

  test("bloklangan odamning javobi olinmaydi; guruhda o'ynash botni bloklagan degan belgini o'chirmaydi", async () => {
    const banned = account(OWNER + 1), blocked = account(OWNER + 2);
    getDatabase().prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(String(banned));
    getDatabase().prepare("UPDATE users SET bot_blocked_at = datetime('now') WHERE id = ?").run(String(blocked));
    const id = await begin(makeQuiz(10).id, [OWNER, blocked]);
    await vote(banned);
    await vote(blocked);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS n FROM live_answers WHERE game_id = ?').get(id).n, 1);
    assert.ok((getUser(String(blocked)) as any).bot_blocked_at);
  });

  test("30 kundan eski o'yin javoblari bilan o'chadi, hisobi bor odamning tarixi qoladi", async () => {
    const known = account(OWNER + 1);
    const id = await begin(makeQuiz(10).id, [known, OWNER + 2]);
    await playOut([known, OWNER + 2]);
    mock.timers.tick(29 * 24 * 3600_000);
    dropOldLive();
    assert.ok(getLive(id));
    mock.timers.tick(2 * 24 * 3600_000);
    dropOldLive();
    assert.equal(getLive(id), undefined);
    for (const [table, column] of [['live_answers', 'game_id'], ['live_players', 'game_id'], ['bot_polls', 'game_id']]) {
      assert.equal((getDatabase().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(id) as any).n, 0, table);
    }
    assert.equal(attemptsOf(known).length, 1);
  });
});

describe('Uzilish va chegaralar', () => {
  test("server o'yin o'rtasida qayta yonadi: o'sha savol davom etadi, o'chiq paytdagi javob olinadi", async () => {
    const players = [account(OWNER + 1), account(OWNER + 2)];
    await begin(makeQuiz(10).id, players);
    await round(players);
    const open = polls().at(-1)!;
    closeDatabase();
    mock.timers.tick(40_000); // savol vaqti server o'chiq turganda tugadi
    initDatabase();
    bot = makeBot();
    wakeLive();
    await wait(1);
    assert.equal(polls().length, 2, 'kechikib kelayotgan javoblar kutiladi');
    await vote(players[0], true, open);
    await wait(3);
    assert.equal(polls().length, 3);
    await playOut(players);
    assert.match(last().text, /10 savol, 2 kishi o'ynadi/);
    assert.deepEqual(players.map((p) => attemptsOf(p)[0].score), [10, 9]);
  });

  test("server uzoq o'chiq tursa, o'yin davom ettirilmaydi, natijasi chiqadi; kutish xabari esa ishlayveradi", async () => {
    const players = [OWNER + 1, OWNER + 2];
    await begin(makeQuiz(10).id, players);
    await round(players);
    mock.timers.tick(3 * 3600_000);
    wakeLive();
    await wait(1);
    assert.equal(polls().length, 2, 'uch soatdan keyin savol ketmaydi');
    assert.match(last().text, /Server uzoq o'chiq turgani uchun o'yin to'xtadi: 2\/10/);
  });

  test("QABUL: 429 dan keyin o'yin davom etadi, savol ham yo'qolmaydi, uzun matn ham takrorlanmaydi", async () => {
    const long = (n: number) => question(n, { question: `Uzun ${n} ${'matn '.repeat(80)}oxiri?` });
    const players = [OWNER, OWNER + 1];
    await begin(makeQuiz(Array.from({ length: 10 }, (_, i) => long(i))).id, players);
    let left = 2;
    refuse = (method) => (method === 'sendPoll' && left-- > 0 ? { error_code: 429, description: 'Too Many Requests: retry after 7', parameters: { retry_after: 7 } } : null);
    await round(players);
    assert.equal(polls().length, 1);
    await wait(11);
    assert.equal(polls().length, 1);
    await wait(4);
    assert.equal(polls().length, 2);
    assert.equal(seen().filter((m) => m.text.startsWith('2/10\n')).length, 1);
    await playOut(players);
    assert.match(last().text, /10 savol, 2 kishi o'ynadi/);
    assert.equal(new Set(polls().map((p) => p.id)).size, 10);
  });

  test("QABUL: daqiqada 20 xabardan oshmaydi: 15 soniyalik, ikki xabarli savollar, darrov javob", async () => {
    const quiz = makeQuiz(Array.from({ length: 30 }, (_, i) => question(i, { options: [`to'g'ri ${'uzun '.repeat(25)}${i}`, `ikki ${i}`, `uch ${i}`] })));
    const players = [OWNER, OWNER + 1];
    await begin(quiz.id, players, 30, 15);
    for (let i = 0; i < 400 && game(); i++) {
      const p = polls().at(-1)!;
      if (!p.closed) for (const id of players) await vote(id, true, p);
      await wait(1);
    }
    assert.match(last().text, /30 savol, 2 kishi o'ynadi/);
    assert.equal(flooded, 0, 'Telegram bir marta ham 429 bermadi');
    const sent = calls.filter((c) => /^(send|editMessageText)/.test(c.method) && String(c.body.chat_id) === String(GROUP)).map((c) => c.at);
    const busiest = Math.max(...sent.map((at) => sent.filter((x) => x >= at && x < at + 60_000).length));
    assert.ok(busiest <= GROUP_LIMIT, `eng band daqiqada ${busiest} ta`);
    assert.ok(busiest >= GROUP_LIMIT - 2, 'limit behuda pastga tushirilmagan');
    // To'liq matn va uning so'rovnomasi orasida limit kutilmaydi
    for (const p of polls()) {
      const poll = calls.find((c) => c.method === 'sendPoll' && c.body.question === p.poll.question)!;
      const text = calls.filter((c) => c.method === 'sendMessage' && c.at <= poll.at && /^<b>\d+\/30/.test(c.body.text)).at(-1)!;
      assert.equal(poll.at, text.at);
    }
  });

  test("rasmli savol guruhda ham chiqadi va to'g'ri baholanadi", async () => {
    upsertUser({ id: String(OWNER), first_name: 'Sardor', role: 'student' });
    const r = saveImage(png(40, 20, [30, 30, 30]), String(OWNER));
    assert.ok('image' in r);
    const players = [account(OWNER + 1), account(OWNER + 2)];
    await begin(makeQuiz([question(1, { images: [r.image] }), question(2, { optionImages: [[r.image], [], [], []] })]).id, players);
    await playOut(players);
    assert.equal(calls.filter((c) => c.method === 'sendPoll' && c.body.media).length, 1);
    assert.equal(times('sendPhoto'), 1);
    assert.deepEqual(players.map((p) => attemptsOf(p)[0].score), [2, 2]);
  });

  test("bir odamga savol sekin yuborilayotganda boshqalarning javobi navbatda turib qolmaydi", async () => {
    await begin(makeQuiz(10).id, [OWNER, OWNER + 1]);
    const slow = createBot({ token: TOKEN, appUrl: APP, botInfo, queue: new UpdateQueue({ concurrency: 8 }) });
    let release = () => {};
    slow.api.config.use(async (_prev, method, payload: any) => {
      if (method === 'sendPoll' && Number(payload.chat_id) > 0) await new Promise<void>((r) => { release = r; });
      return telegram(method, payload);
    });
    // Shaxsiy quizdagi odam: javobidan keyin unga navbatdagi savol ketadi va Telegram sekin javob beradi
    const alone = account(OWNER + 5);
    await startChatSolve({ api: bot.api, token: TOKEN, appUrl: APP }, String(alone), makeQuiz(10).id);
    const own = polls(alone).at(-1)!, shared = polls().at(-1)!;
    await slow.handleUpdate({ update_id: ++seq, poll_answer: { poll_id: own.poll.id, user: person(alone), option_ids: [0] } } as any);
    await slow.handleUpdate({ update_id: ++seq, poll_answer: { poll_id: shared.poll.id, user: person(OWNER + 1), option_ids: [0] } } as any);
    await new Promise((r) => setImmediate(r));
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS n FROM live_answers WHERE game_id = ?').get(game().id).n, 1);
    assert.equal(polls(alone).length, 1, 'birinchi odamga savol hali ketyapti');
    release();
  });

  test("tarmoq uzilsa savol 5 soniyadan keyin qayta yuboriladi", async () => {
    await begin(makeQuiz(10).id, [OWNER, OWNER + 1]);
    refuse = (method) => (method === 'sendPoll' ? 'network' : null);
    await round([OWNER, OWNER + 1]);
    refuse = () => null;
    await wait(6);
    assert.equal(polls().length, 2);
  });

  test("guruhda so'rovnoma taqiqlangan: uchta raddan keyin sababi aytilib to'xtaydi", async () => {
    refuse = (method) => (method === 'sendPoll' ? { error_code: 400, description: 'Bad Request: not enough rights to send polls to the chat' } : null);
    await lobby(makeQuiz(10).id);
    for (const p of [OWNER, OWNER + 1]) await press(/^Tayyorman/, p);
    await press('Boshlash', OWNER);
    await wait(6);
    assert.equal(times('sendPoll'), 3);
    assert.match(last().text, /so'rovnoma va rasm yuborishga ruxsat borligini tekshiring/);
  });

  test("bot guruhdan chiqarilsa o'yin jim yakunlanadi, javoblar yo'qolmaydi", async () => {
    const players = [account(OWNER + 1), account(OWNER + 2)];
    await begin(makeQuiz(10).id, players);
    for (const p of players) await vote(p);
    refuse = (_m, b) => (String(b?.chat_id) === String(GROUP) ? { error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' } : null);
    await wait(5);
    assert.equal(game(), undefined);
    assert.deepEqual(players.map((p) => attemptsOf(p)[0].score), [1, 1]);
  });

  test("guruh superguruhga aylansa o'yin yangi raqamda davom etadi", async () => {
    const id = await begin(makeQuiz(10).id, [OWNER, OWNER + 1]);
    const old = String(GROUP), next = GROUP - 5_000_000;
    refuse = (method, b) => (method === 'sendPoll' && String(b.chat_id) === old ? { error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: next } } : null);
    for (const p of [OWNER, OWNER + 1]) await vote(p);
    await wait(4);
    assert.equal(getLive(id)!.chat_id, String(next));
    assert.equal(seen(next).filter((m) => m.poll).length, 1);
    assert.equal(getLive(id)!.app_only, 0);
  });

  test("test o'yin paytida o'chirilsa: bor javoblar bilan yakunlanadi, tugmasiz", async () => {
    const quiz = makeQuiz(10);
    const players = [OWNER + 1, OWNER + 2];
    await begin(quiz.id, players);
    await round(players);
    deleteQuiz(quiz.id, String(OWNER));
    for (const p of players) await vote(p);
    await wait(4);
    assert.match(last().text, /2 savol, 2 kishi o'ynadi/);
    assert.deepEqual(labels(last()), []);
  });

  test("o'yindan keyin test yopilsa, natija tugmasi begonaga uni ochmaydi", async () => {
    const quiz = makeQuiz(10);
    await begin(quiz.id, [OWNER, OWNER + 1]);
    await vote(OWNER + 1);
    setQuizVisibility(quiz.id, 'private');
    await write('/stop', OWNER);
    await wait(1);
    assert.deepEqual(labels(last()), ["Yana o'ynash"]);
  });

  test(`serverda bir vaqtda ${MAX_LIVE} ta o'yin: keyingisi navbatda turadi va joy bo'shashi bilan boshlanadi`, async () => {
    const quiz = makeQuiz(10);
    const home = GROUP;
    for (let i = 0; i < MAX_LIVE; i++) {
      getDatabase().prepare("INSERT INTO live_games (chat_id, quiz_id, title, status, question_order, seconds, next_at, created_at) VALUES (?, ?, 'x', 'running', '[]', 30, ?, ?)").run(`band-${home}-${i}`, quiz.id, Date.now() + 3600_000, Date.now());
    }
    await lobby(quiz.id);
    for (const p of [OWNER, OWNER + 1]) await press(/^Tayyorman/, p);
    await press('Boshlash', OWNER);
    assert.match(toast()!, /Navbatga/);
    await wait(5);
    assert.match(last().text, /siz navbatdasiz/);
    assert.equal(polls().length, 0);
    getDatabase().prepare("UPDATE live_games SET status = 'done', next_at = NULL WHERE chat_id = ?").run(`band-${home}-0`);
    await wait(5);
    assert.equal(polls().length, 1);
    assert.match(seen()[0].text, /O'yin boshlandi/);
  });

  test("ikki guruhdagi o'yin bir-biriga xalal bermaydi, boshqa guruhdan kelgan tugma ishlamaydi", async () => {
    const quiz = makeQuiz(20);
    const players = [OWNER, OWNER + 1];
    const first = GROUP;
    await begin(quiz.id, players);
    GROUP -= 7_000_000;
    await begin(quiz.id, players);
    const second = GROUP;
    await pressData(`l:stop:${liveInChat(first)!.id}`, OWNER, second);
    assert.match(toast()!, /tugagan/);
    for (const p of players) await vote(p);
    await wait(4);
    assert.deepEqual([polls(first).length, polls(second).length], [1, 2]);
  });
});

test("guruh matnlarida emoji, undov va va'da yo'q; tugma ma'lumoti 64 baytdan oshmaydi", () => {
  // Manba kodidagi matnlar ko'riladi: birorta holat yuqoridagi testlarga tushmay qolishi mumkin
  const source = ['live-cards.ts', 'live-game.ts'].map((f) => fs.readFileSync(new URL(`../src/bot/${f}`, import.meta.url), 'utf8')).join('\n');
  const texts = [...source.matchAll(/"([^"\n]{12,})"|`([^`\n]{12,})`/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, '')).filter((t) => t.includes(' '));
  assert.ok(texts.length > 25);
  for (const t of texts) assert.doesNotMatch(t, /\p{Extended_Pictographic}|!|cheksiz|100%|mutlaqo/u, t);
  assert.ok(Buffer.byteLength(`l:re:${'0'.repeat(36)}:30:60:1`) <= 64);
});
