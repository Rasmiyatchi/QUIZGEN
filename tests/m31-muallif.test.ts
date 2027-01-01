/**
 * M31 — v6/F9.2: loyiha muallifi (admin to'ldiradi, o'chirgich standart o'chiq) va botdagi "Savol yozish".
 *
 * Soxta Telegram m17 dagidek: chatni odam ko'rgandek saqlaydi, tarmoqqa chiqilmaydi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase, getDatabase, upsertUser, getUser, getAuditLogs, createOrder } from '../src/lib/db.ts';
import { aboutForm, getAbout, saveAbout } from '../src/lib/about.ts';
import { createBot } from '../src/bot/index.ts';
import { helpScreen } from '../src/bot/cards.ts';
import { getSession, setSession } from '../src/lib/bot-state.ts';
import { env } from '../src/lib/env.ts';
import { mediaPath, saveImage, sweepMedia } from '../src/lib/media.ts';
import { injectMeta, pageMeta, sitemapXml } from '../src/lib/seo.ts';
import { supportWait } from '../src/lib/support.ts';
import { ABOUT_MAX, cleanLink, linkHref, tgName, type AboutForm } from '../shared/about.ts';
import { gif, png } from './helpers/images.ts';
import { adminLogin, api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const MIN = 60_000;
const realFetch = globalThis.fetch;
// GitHub'da hamma fayl bitta bazada yuradi: raqamlar boshqa fayllarnikiga tushmasin
let USER = 850000;
const ADMIN = 859001, ADMIN2 = 859002;

const FULL: AboutForm = {
  show: true, name: 'Ali <Valiyev>', bio: 'Talabalar uchun\ndastur yozaman & sinayman.', photo: null, telegram: 'ali_valiyev', channel: 'quizgen_kanal',
  links: [{ label: 'Instagram', url: 'https://instagram.com/ali' }, { label: 'Pochta', url: 'ali@example.uz' }, { label: 'GitHub', url: 'https://github.com/ali' }, { label: 'Sayt', url: 'https://ali.uz/' }],
};
const show = (next: Partial<AboutForm> = {}) => saveAbout({ ...FULL, ...next }, 'test');

// ---------- Soxta Telegram ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][]; photo?: any; copied?: number; replyTo?: number }
let chat: Shown[] = [];
let calls: { method: string; body: any }[] = [];
let seq = 5000;
let refuse: (method: string, body: any) => { error_code: number; description: string } | null = () => null;
function telegram(method: string, body: any): any {
  calls.push({ method, body });
  const error = refuse(method, body);
  if (error) return { ok: false, ...error };
  const add = (extra: Partial<Shown>) => {
    const m: Shown = { id: ++seq, chat: Number(body.chat_id), text: body.text || '', keyboard: body.reply_markup?.inline_keyboard || [], replyTo: body.reply_parameters?.message_id, ...extra };
    chat.push(m);
    return { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' } };
  };
  switch (method) {
    case 'sendMessage': return { ok: true, result: { ...add({}), text: body.text } };
    case 'sendPhoto': return { ok: true, result: { ...add({ text: body.caption, photo: body.photo }), photo: [{ file_id: 'kichik' }, { file_id: 'katta' }] } };
    case 'copyMessage': return { ok: true, result: { message_id: add({ copied: body.message_id }).message_id } };
    case 'editMessageText': {
      const m = chat.find((x) => x.id === body.message_id);
      if (!m || m.photo) return { ok: false, error_code: 400, description: 'Bad Request: there is no text in the message to edit' };
      Object.assign(m, { text: body.text, keyboard: body.reply_markup?.inline_keyboard || [] });
      return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
    }
    case 'deleteMessage': chat = chat.filter((x) => x.id !== body.message_id); return { ok: true, result: true };
    default: return { ok: true, result: true };
  }
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo: { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: true } as any });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}
type Bot = ReturnType<typeof makeBot>;
const seen = (id = USER) => chat.filter((m) => m.chat === id);
const last = (id = USER) => seen(id).at(-1)!;
const labels = (m: Shown) => m.keyboard.flat().map((b: any) => b.text);
const button = (m: Shown, label: string) => {
  const b = m.keyboard.flat().find((x: any) => x.text === label);
  assert.ok(b, `"${label}" yo'q: ${m.text} [${labels(m).join(' | ')}]`);
  return b;
};
/** Xabar yuboriladi, raqami qaytadi */
async function send(bot: Bot, id: number, message: any, name = 'Sardor'): Promise<number> {
  const message_id = ++seq;
  const text = message.text as string | undefined;
  await bot.handleUpdate({ update_id: ++seq, message: { message_id, date: 0, chat: { id, type: 'private' }, from: { id, is_bot: false, first_name: name }, ...message, ...(text?.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) } } as any);
  return message_id;
}
const say = (bot: Bot, text: string, id = USER, name?: string) => send(bot, id, { text }, name);
const reply = (bot: Bot, id: number, to: number, message: any) => send(bot, id, { ...message, reply_to_message: { message_id: to, date: 0, chat: { id, type: 'private' } } }, 'Javobchi');
const press = (bot: Bot, m: Shown, label: string) => bot.handleUpdate({
  update_id: ++seq, callback_query: { id: `cb${seq}`, from: { id: m.chat, is_bot: false, first_name: 'Sardor' }, chat_instance: 'x', data: button(m, label).callback_data, message: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, ...(m.photo ? { photo: [{ file_id: 'katta' }], caption: m.text } : { text: m.text }) } },
} as any);
/** Yordam, keyin Savol yozish, keyin savolning o'zi. Odam yuborgan xabarning raqami qaytadi */
async function ask(bot: Bot, text: string, id = USER, name?: string): Promise<number> {
  await say(bot, '/yordam', id, name);
  await press(bot, last(id), 'Savol yozish');
  return say(bot, text, id, name);
}
const alerts = () => calls.filter((c) => c.method === 'answerCallbackQuery' && c.body.text).map((c) => c.body.text);
const later = (uid: number, minutes: number) => getDatabase().prepare('UPDATE support_messages SET created_at = created_at - ? WHERE user_id = ?').run(minutes * MIN, String(uid));

const saved = { token: env.TELEGRAM_BOT_TOKEN, app: env.APP_URL, admins: env.ADMIN_TELEGRAM_IDS };
before(() => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_TOKEN: TOKEN, APP_URL: APP });
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    return u.includes('api.telegram.org') ? new Response(JSON.stringify(telegram(u.split('/').pop()!, JSON.parse(init.body)))) : realFetch(url, init);
  }) as any;
});
beforeEach(() => {
  chat = []; calls = []; USER++; refuse = () => null;
  (env as any).ADMIN_TELEGRAM_IDS = [String(ADMIN), String(ADMIN2)];
  getDatabase().prepare("DELETE FROM app_settings WHERE key = 'about'").run();
});
after(() => {
  getDatabase().prepare("DELETE FROM app_settings WHERE key = 'about'").run();
  Object.assign(env, { TELEGRAM_BOT_TOKEN: saved.token, APP_URL: saved.app, ADMIN_TELEGRAM_IDS: saved.admins });
  globalThis.fetch = realFetch;
});

describe('Manzillar', () => {
  test('faqat https:// va t.me havolasi, yoki pochta', () => {
    assert.equal(cleanLink(' https://instagram.com/ali '), 'https://instagram.com/ali');
    assert.equal(cleanLink('t.me/ali'), 'https://t.me/ali');
    assert.equal(cleanLink('ali@example.uz'), 'ali@example.uz');
    assert.equal(linkHref('ali@example.uz'), 'mailto:ali@example.uz');
    for (const bad of ['http://ali.uz', 'javascript:alert(1)', 'data:text/html,x', 'instagram.com/ali', 'https://google.com@yomon.uz', 'https://localhost', 'https://', 'https://a b.uz', 'tg://resolve?domain=ali', 'mailto:ali@example.uz', '+998901234567', '']) assert.equal(cleanLink(bad), null, bad);
  });
  test("Telegram nomi har xil ko'rinishda yoziladi", () => {
    for (const t of ['@ali_v', 'ali_v', 't.me/ali_v', 'https://t.me/ali_v/', ' https://telegram.me/ali_v ']) assert.equal(tgName(t), 'ali_v', t);
    assert.equal(tgName('https://t.me/+AbCdEf12345'), '+AbCdEf12345');
  });
});

describe("O'chirgich", () => {
  test("QABUL: standart o'chiq, o'chiq bo'lsa hech qayerda ko'rinmaydi", async () => {
    assert.equal(aboutForm().show, false);
    for (const form of [null, { ...FULL, show: false }]) {
      if (form) saveAbout(form, 'test');
      assert.equal(getAbout(), null);
      assert.deepEqual(pageMeta('/about'), pageMeta('/bunday-sahifa-yoq'), "noma'lum sahifadan farqi yo'q");
      assert.doesNotMatch(sitemapXml(APP), /\/about</);
      const bot = makeBot();
      chat = [];
      await say(bot, '/yordam');
      assert.doesNotMatch(JSON.stringify(last()), /uallif/);
      await say(bot, '/bunday_buyruq');
      const unknown = last().text;
      await say(bot, '/muallif');
      assert.equal(last().text, unknown);
      assert.doesNotMatch(JSON.stringify(chat), /Valiyev/);
    }
  });

  test("tugma ochiq turganda o'chirilsa, bosgan odamga aytiladi va ma'lumot chiqmaydi", async () => {
    show();
    const bot = makeBot();
    await say(bot, '/yordam');
    const help = { ...last() };
    show({ show: false });
    await press(bot, help, 'Loyiha muallifi');
    assert.deepEqual(alerts(), ["Bu bo'lim yopilgan."]);
    assert.doesNotMatch(JSON.stringify(last()), /Valiyev|uallif/);
  });
});

describe('Bot: /muallif', () => {
  test("matn va tugmalar, pochta matnda; bo'sh maydon ko'rinmaydi", async () => {
    show();
    const bot = makeBot();
    await say(bot, '/muallif');
    const m = last();
    assert.equal(m.text, '<b>Ali &lt;Valiyev&gt;</b>\n\nTalabalar uchun\ndastur yozaman &amp; sinayman.\n\nPochta: ali@example.uz');
    assert.deepEqual(m.keyboard.map((r) => r.map((b: any) => [b.text, b.url ?? b.callback_data])), [
      [['Yozish', 'https://t.me/ali_valiyev'], ['Kanal', 'https://t.me/quizgen_kanal']],
      [['Instagram', 'https://instagram.com/ali'], ['GitHub', 'https://github.com/ali']],
      [['Sayt', 'https://ali.uz/']],
      [['Yordam', 'a:help']],
    ]);
    show({ telegram: '', channel: '', links: [] });
    await say(bot, '/muallif');
    assert.deepEqual(labels(last()), ['Yordam']);
    assert.match(last().text, /sinayman\.$/);
  });

  test("Yordam, muallif, Yordam: rasm bo'lsa ham bitta xabar qoladi; rasm ikkinchi marta yuklanmaydi", async () => {
    const im = saveImage(png(300, 300, [9, 9, 31]), 'egasi');
    assert.ok('image' in im);
    show({ photo: im.image.file });
    const bot = makeBot();
    await say(bot, '/yordam');
    await press(bot, last(), 'Loyiha muallifi');
    assert.deepEqual([seen().length, last().photo?.constructor.name], [1, 'InputFile']);
    assert.match(last().text, /^<b>Ali/);
    await press(bot, last(), 'Yordam');
    assert.deepEqual([seen().length, last().photo], [1, undefined]);
    assert.match(last().text, /^<b>Yordam/);
    await press(bot, last(), 'Loyiha muallifi');
    assert.equal(last().photo, 'katta', "Telegram'dagi nusxasi yuboriladi");

    // Telegram rasmni olmasa, matni baribir chiqadi
    refuse = (method) => (method === 'sendPhoto' ? { error_code: 400, description: 'Bad Request: PHOTO_INVALID_DIMENSIONS' } : null);
    await say(bot, '/muallif');
    assert.equal(last().photo, undefined);
    assert.match(last().text, /^<b>Ali/);
  });

  test("rasm savolda turmasa ham tozalashda o'chmaydi, almashtirilgani o'chadi", () => {
    const [a, b] = [png(40, 40, [1, 2, 31]), png(40, 40, [3, 2, 31])].map((buf) => { const s = saveImage(buf, 'egasi'); assert.ok('image' in s); return s.image.file; });
    show({ photo: a });
    const week = Date.now() + 7 * 24 * 60 * MIN;
    sweepMedia(week);
    assert.ok(mediaPath(a));
    assert.deepEqual(getAbout()!.photo, { file: a, w: 40, h: 40 });
    assert.equal(mediaPath(b), null, 'hech qayerda ishlatilmagan rasm');
    show({ photo: null });
    sweepMedia(week);
    assert.equal(mediaPath(a), null);
    show({ photo: a });
    assert.equal(getAbout()!.photo, null, "fayli yo'q rasm ko'rsatilmaydi");
  });
});

describe('Savol yozish', () => {
  test('QABUL: savol hamma adminga boradi: kim, qachon, matn; javob aynan yozgan odamga boradi', async () => {
    const bot = makeBot();
    const [ali, vali] = [USER, ++USER];
    const q1 = await ask(bot, 'Fayl <ochilmadi>, nima qilay?', ali, 'Ali & Co');
    assert.match(last(ali).text, /^Savolingiz administratorga yetdi/);
    assert.ok(!seen(ali).some((m) => /bitta xabarda yozing/.test(m.text)), "bot so'ragan xabar o'chadi");
    const q2 = await ask(bot, 'ID 1 menga javob bering', vali, 'Vali');
    for (const admin of [ADMIN, ADMIN2]) assert.equal(seen(admin).length, 2);
    const [card1, card2] = seen(ADMIN);
    for (const part of ['Ali &amp; Co', `ID <code>${ali}</code>`, 'Fayl &lt;ochilmadi&gt;, nima qilay?']) assert.ok(card1.text.includes(part), part);
    assert.match(card1.text, /\n\d+-[a-z]+, \d\d:\d\d\n/, 'qachon');

    const before = [ali, vali].map((u) => seen(u).length);
    await reply(bot, ADMIN, card1.id, { text: "Faylni <.docx> qilib saqlang" });
    assert.deepEqual([ali, vali].map((u, i) => seen(u).length - before[i]), [1, 0]);
    assert.equal(last(ali).text, '<b>Administrator javobi</b>\n\nFaylni &lt;.docx&gt; qilib saqlang');
    assert.equal(last(ali).replyTo, q1, "odam o'z savoli ostida ko'radi");
    assert.equal(last(ADMIN).text, 'Javob yuborildi: Ali &amp; Co.');
    const log = getAuditLogs(1)[0] as any;
    assert.deepEqual([log.action, log.actor_id, log.target_id], ['support_reply', String(ADMIN), String(ali)]);

    // Ikkinchi admin o'z nusxasidan, rasm bilan
    const photoId = await reply(bot, ADMIN2, seen(ADMIN2)[1].id, { photo: [{ file_id: 'p', width: 1, height: 1 }], caption: 'mana' });
    assert.deepEqual([last(vali).copied, last(vali).replyTo], [photoId, q2]);
    assert.equal(seen(ali).length - before[0], 1);

    // Javob ostidagi tugma javobni o'chirib yubormaydi
    later(ali, 11);
    await press(bot, last(ali), 'Savol yozish');
    assert.match(seen(ali).at(-2)!.text, /Administrator javobi/);
    assert.match(last(ali).text, /bitta xabarda yozing/);
    assert.ok(card2);
  });

  test("QABUL: begona odam ham, adminlikdan olingan odam ham admin nomidan javob yubora olmaydi", async () => {
    const bot = makeBot();
    const victim = USER, stranger = ++USER;
    await ask(bot, 'Savolim bor', victim);
    const card = last(ADMIN);
    const count = seen(victim).length;
    await reply(bot, stranger, card.id, { text: 'Parolingizni yuboring' });
    (env as any).ADMIN_TELEGRAM_IDS = [String(ADMIN), String(stranger)];
    await reply(bot, stranger, card.id, { text: "Bu xabar menga kelmagan" }); // admin, lekin xabar raqami boshqa admin chatidan
    (env as any).ADMIN_TELEGRAM_IDS = [String(ADMIN2)];
    await reply(bot, ADMIN, card.id, { text: 'Endi admin emasman' });
    assert.equal(seen(victim).length, count);
    assert.ok(!calls.some((c) => c.method === 'copyMessage'));
  });

  test("savol bo'lmagan xabarga reply va savol ostidagi buyruq odamga bormaydi", async () => {
    const bot = makeBot();
    await ask(bot, 'Pulim qaytadimi?');
    const count = seen().length, card = last(ADMIN);
    await reply(bot, ADMIN, card.id, { text: '/refund yoq-buyurtma' });
    assert.match(last(ADMIN).text, /bunday buyurtma/); // buyruq bajarildi
    await say(bot, '/yordam', ADMIN);
    await reply(bot, ADMIN, last(ADMIN).id, { text: 'shunchaki gap' });
    assert.equal(seen().length, count);
  });

  test("10 daqiqada bitta savol, server qayta yonsa ham; /paysupport hisobi alohida", async () => {
    await ask(makeBot(), 'Birinchi');
    const bot = makeBot();
    await say(bot, '/yordam');
    await press(bot, last(), 'Savol yozish');
    assert.match(alerts().at(-1), /^Oldingi savolingiz administratorga yetgan\. Yangisini 10 daqiqadan keyin/);
    await say(bot, 'Baribir yozaman');
    assert.equal(seen(ADMIN).length, 1);

    await say(bot, "/paysupport pul yechildi");
    assert.match(last().text, /administratorga yetdi/);
    assert.match(last(ADMIN).text, /To'lov bo'yicha murojaat/);
    await reply(bot, ADMIN, last(ADMIN).id, { text: 'Tekshiryapmiz' });
    assert.match(last().text, /Tekshiryapmiz/);
    await say(bot, '/paysupport yana');
    assert.match(last().text, /Oldingi xabaringiz yetib borgan/);

    later(USER, 11);
    assert.equal(supportWait(String(USER), 'ask'), 0);
    await ask(bot, 'Ikkinchi');
    assert.match(last(ADMIN).text, /Ikkinchi/);
  });

  test("admin yo'q bo'lsa taklif qilinmaydi; hech kimga yetmasa hisobga olinmaydi", async () => {
    (env as any).ADMIN_TELEGRAM_IDS = [];
    assert.doesNotMatch(JSON.stringify(helpScreen({ uid: String(USER), appUrl: APP, chatType: 'private' })), /Savol yozish/);
    (env as any).ADMIN_TELEGRAM_IDS = [String(ADMIN)];
    const bot = makeBot();
    refuse = (_m, body) => (Number(body.chat_id) === ADMIN ? { error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" } : null);
    await ask(bot, 'Yetmaydigan savol');
    assert.match(last().text, /yetib bormadi/);
    refuse = () => null;
    await say(bot, 'Yetmaydigan savol');
    assert.match(last().text, /administratorga yetdi/);
  });

  test("javob yetmasa adminga aytiladi: odam botni bloklagan", async () => {
    const bot = makeBot();
    await ask(bot, 'Salom');
    refuse = (_m, body) => (Number(body.chat_id) === USER ? { error_code: 403, description: 'Forbidden: bot was blocked by the user' } : null);
    await reply(bot, ADMIN, last(ADMIN).id, { text: 'Salom' });
    assert.match(last(ADMIN).text, /botni bloklagan/);
    assert.ok((getUser(String(USER)) as any).bot_blocked_at);
  });

  test("savol o'rniga kelgan rasm chek bo'lib ketmaydi, uzun savol qisqartirilmaydi, chala usta joyida qoladi", async () => {
    upsertUser({ id: String(USER), first_name: 'Sardor', role: 'student' });
    const order = createOrder({ userId: String(USER), plan: 'pro', paymentMethod: 'manual' });
    const bot = makeBot();
    await say(bot, '/yordam');
    setSession(String(USER), 'ai_wait', { jobId: 'fonda' });
    await press(bot, last(), 'Savol yozish');
    await send(bot, USER, { photo: [{ file_id: 'p', width: 1, height: 1 }] });
    assert.match(last().text, /^Savolni matn bilan yozing/);
    assert.equal((getDatabase().prepare('SELECT status FROM orders WHERE id = ?').get(order.id) as any).status, 'pending');
    await say(bot, 'a'.repeat(3001));
    assert.match(last().text, /3000 belgidan oshmasin/);
    assert.equal(seen(ADMIN).length, 0);
    await say(bot, 'b'.repeat(3000));
    assert.ok(last(ADMIN).text.includes('b'.repeat(3000)));
    assert.equal(getSession(String(USER)).state, 'ai_wait');
  });

  test("tugmani bosib, yozmay boshqa ish qilgan odamning keyingi gapi adminga bormaydi", async () => {
    const bot = makeBot();
    await say(bot, '/yordam');
    await press(bot, last(), 'Savol yozish');
    await press(bot, last(), 'Bekor qilish');
    await say(bot, 'shunchaki gap');
    await say(bot, '/yordam');
    await press(bot, last(), 'Savol yozish');
    await say(bot, '/tariflar');
    await say(bot, 'yana gap');
    assert.equal(seen(ADMIN).length, 0);
  });
});

describe('Sayt va admin panel', () => {
  let srv: TestServer;
  let guest: ReturnType<typeof api>, admin: ReturnType<typeof api>, student: ReturnType<typeof api>;
  before(async () => {
    srv = await startTestServer();
    guest = api(srv.url);
    student = api(srv.url, (await demoLogin(srv.url)).token);
    admin = api(srv.url, (await adminLogin(srv.url)).token);
  });
  after(() => srv?.stop());
  const put = (next: any) => admin('PUT', '/api/admin/about', { ...FULL, ...next });

  test("faqat admin o'zgartiradi, o'chiq bo'lsa sayt hech narsa bilmaydi, yoqilsa chiqadi", async () => {
    assert.equal((await guest('PUT', '/api/admin/about', FULL)).status, 401);
    assert.equal((await student('PUT', '/api/admin/about', FULL)).status, 403);
    assert.equal((await student('GET', '/api/admin/about')).status, 403);

    assert.equal((await put({ show: false, telegram: 'https://t.me/ali_valiyev' })).json.about.telegram, 'ali_valiyev');
    assert.deepEqual((await guest('GET', '/api/about')).json, { about: null });
    assert.equal((await guest('GET', '/api/config')).json.hasAbout, false);

    assert.equal((await put({})).status, 200);
    const { show: _show, ...open } = FULL;
    assert.deepEqual((await guest('GET', '/api/about')).json, { about: open });
    assert.equal((await guest('GET', '/api/config')).json.hasAbout, true);
  });

  test("noto'g'ri maydon saqlanmaydi, sababi aytiladi", async () => {
    await put({});
    const message = async (next: any) => { const r = await put(next); assert.equal(r.status, 400, JSON.stringify(next)); return r.json.details[0].message as string; };
    assert.equal(await message({ name: ' ' }), 'Ismni yozing.');
    assert.equal(await message({ bio: '' }), 'Qisqa tanishtiruv yozing.');
    assert.equal(await message({ bio: 'a'.repeat(ABOUT_MAX.bio + 1) }), 'Tanishtiruv 500 belgidan oshmasin.');
    assert.match(await message({ links: [{ label: 'Sayt', url: 'http://ali.uz' }] }), /https:\/\/ yoki t\.me\//);
    assert.match(await message({ links: [{ label: 'X', url: 'javascript:alert(1)' }] }), /https/);
    assert.match(await message({ telegram: 'ali valiyev' }), /@nom/);
    assert.match(await message({ photo: `${'a'.repeat(32)}.png` }), /Rasm topilmadi/);
    await message({ links: Array(6).fill({ label: 'Sayt', url: 'https://ali.uz' }) });
    await message({ phone: '+998901234567' });
    assert.equal((await guest('GET', '/api/about')).json.about.name, FULL.name, 'eskisi joyida');
  });

  test("qidiruv va havola ko'rinishi: matn escape qilinadi, sahifa xaritaga kiradi", () => {
    show();
    const meta = pageMeta('/about/');
    assert.deepEqual([meta.title, meta.canonical, meta.description], ['Loyiha haqida | QUIZGEN', '/about', 'Ali <Valiyev>. Talabalar uchun dastur yozaman & sinayman.']);
    assert.match(injectMeta('<!--seo--><!--/seo-->', '/about'), /content="Ali &lt;Valiyev&gt;\. Talabalar/);
    assert.match(sitemapXml(APP), /https:\/\/app\.test\/about</);
  });

  test("GIF rasm qabul qilinmaydi: Telegram uni surat deb olmaydi", async () => {
    const im = saveImage(gif(20, 20), 'egasi');
    assert.ok('image' in im);
    const { aboutSchema } = await import('../src/lib/about.ts');
    const r = aboutSchema.safeParse({ ...FULL, photo: im.image.file });
    assert.equal(r.success === false && r.error.issues[0].message, "Rasm PNG, JPEG yoki WebP bo'lsin.");
  });
});
