/**
 * M19 — admin panel: karta va Stars sozlamalari, chekni tasdiqlash oqimi (sayt va bot), takror chek, qaytarish, ro'yxatlar, tushum.
 *
 * Marshrutlar shu jarayonda ko'tariladi, Telegram tarmog'iga chiqilmaydi: fetch tutib olinadi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import {
  initDatabase, getDatabase, upsertUser, getUser, createOrder, createQuiz, getOrder, getAuditLogs, getAdminStats, exportUsersCsv, exportOrdersCsv, banUser, completeOrder, createPromoCode, PRICING_PLANS,
} from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { env } from '../src/lib/env.ts';
import { getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import { loadPlansFromDb } from '../src/lib/plan-defaults.ts';
import { isStarsEnabled, paymentCard } from '../src/lib/settings.ts';
import { proofFilePath } from '../src/lib/proofs.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { createAdminRouter } from '../src/routes/admin.ts';
import { getProvider, listConfiguredProviders } from '../src/services/payments/providers.ts';
import { handleApproveManualPayment, handleRejectManualPayment, MANUAL_PAYMENT_CONFIG, receiveProof } from '../src/services/payments/manual.ts';
import { starsPrices } from '../src/services/payments/stars.ts';
import { cardLooksRight, cardText } from '../shared/card.ts';
import { tashkentDay } from '../shared/tashkent.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const OWNER = '940001';
const PARTNER = '940002';
const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, has_main_web_app: true };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JPG = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`chek ${n}`)]);

const realFetch = globalThis.fetch;
const saved = { token: env.TELEGRAM_BOT_TOKEN, ids: env.ADMIN_TELEGRAM_IDS, stars: env.STARS_ENABLED, card: env.MANUAL_PAYMENT_CARD_NUMBER, holder: env.MANUAL_PAYMENT_CARD_HOLDER };
let calls: { method: string; to: string; text: string; body: any }[] = [];
let refuse: (method: string, body: any) => object | null = () => null;
let file: Buffer = PNG;
let server: Server;
let base = '';
let seq = 5000;
let USER = 950000;

const run = (sql: string, ...a: any[]) => getDatabase().prepare(sql).run(...a);
const newUser = (first_name = 'Talaba', extra: any = {}) => { const id = String(++USER); upsertUser({ id, first_name, role: 'student', ...extra }); return id; };
const to = (id: string) => calls.filter((c) => c.to === id && /^send/.test(c.method));
const until = async (ok: () => unknown, what: string) => { for (const end = Date.now() + 3000; !ok();) { assert.ok(Date.now() < end, `kutib bo'lmadi: ${what}`); await new Promise((r) => setTimeout(r, 10)); } };

/** Bot API va fayl serveri o'rniga */
const fakeTelegram = (async (url: any, init?: any) => {
  const u = String(url);
  if (u.startsWith(base) && base) return realFetch(url, init);
  if (u.includes('/file/bot')) return new Response(new Uint8Array(file));
  const method = u.split('/').at(-1)!;
  const body = init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].filter(([, v]) => typeof v === 'string')) : JSON.parse(init?.body || '{}');
  calls.push({ method, to: String(body.chat_id ?? ''), text: String(body.text ?? body.caption ?? ''), body });
  return Response.json(refuse(method, body) ?? { ok: true, result: { message_id: ++seq } });
}) as typeof fetch;

const as = (uid: string, role = 'student') => async (method: string, path: string, body?: unknown) => {
  const r = await realFetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${createAccessToken({ uid, role } as any)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: r.status, json, text };
};
let admin: ReturnType<typeof as>;

before(async () => {
  initDatabase();
  upsertUser({ id: OWNER, first_name: 'Egasi <b>', role: 'admin' });
  upsertUser({ id: PARTNER, first_name: 'Hamkor', role: 'admin' });
  run("UPDATE users SET role = 'admin' WHERE id IN (?, ?)", OWNER, PARTNER);
  Object.assign(env as any, { TELEGRAM_BOT_TOKEN: TOKEN, ADMIN_TELEGRAM_IDS: [OWNER, PARTNER], STARS_ENABLED: false, MANUAL_PAYMENT_CARD: undefined, MANUAL_PAYMENT_CARD_NUMBER: undefined, MANUAL_PAYMENT_CARD_HOLDER: undefined });
  const app = express();
  app.use(express.json());
  app.use('/api/admin', createAdminRouter({ botToken: TOKEN }));
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = fakeTelegram;
  admin = as(OWNER, 'admin');
});
beforeEach(() => { calls = []; refuse = () => null; file = PNG; });
after(async () => {
  // CI'da hamma fayl bitta bazada ketma-ket yuradi: karta qolib ketsa, m3 dagi "karta sozlanmagan" yiqiladi
  noCard();
  globalThis.fetch = realFetch;
  Object.assign(env as any, { TELEGRAM_BOT_TOKEN: saved.token, ADMIN_TELEGRAM_IDS: saved.ids, STARS_ENABLED: saved.stars, MANUAL_PAYMENT_CARD_NUMBER: saved.card, MANUAL_PAYMENT_CARD_HOLDER: saved.holder });
  await new Promise((r) => server.close(r));
});

const CARD = { number: '8600 1234 5678 9014', holder: 'ALI VALIYEV', bank: 'Sinov bank', enabled: true };
const setCard = (o: any = {}) => admin('PUT', '/api/admin/payment-settings/card', { ...CARD, ...o });
const noCard = () => run("DELETE FROM app_settings WHERE key IN ('payment_card', 'stars_enabled')");

describe('M19 — karta raqami admin panelda', () => {
  test('raqam yordamchilari: guruhlash va nazorat raqami', () => {
    assert.equal(cardText('8600123456789014'), '8600 1234 5678 9014');
    assert.equal(cardText(''), '');
    assert.equal(cardLooksRight('4111 1111 1111 1111'), true);
    assert.equal(cardLooksRight('4111 1111 1111 1112'), false);
    assert.equal(cardLooksRight('4111'), false);
  });

  test("faqat admin ko'radi va o'zgartiradi", async () => {
    const student = as(newUser());
    for (const [m, p] of [['GET', '/payment-settings'], ['PUT', '/payment-settings/card'], ['PUT', '/payment-settings/stars'], ['GET', '/orders'], ['GET', '/revenue'], ['GET', '/export/orders.csv'], ['POST', '/orders/x/refund'], ['POST', '/orders/x/reopen'], ['GET', '/users'], ['GET', `/users/${OWNER}`], ['GET', '/audit']])
      assert.equal((await student(m, `/api/admin${p}`, m === 'GET' ? undefined : CARD)).status, 403, p);
    assert.equal((await realFetch(`${base}/api/admin/payment-settings`)).status, 401);
    assert.equal(paymentCard().source, null);
  });

  test("QABUL: admin kiritgan karta darhol xaridorga chiqadi, o'chirilsa yo'qoladi", async () => {
    noCard();
    assert.equal(getProvider('manual')!.isConfigured(), false);
    const r = await setCard({ number: '8600-1234 56789014' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.card.number, r.json.card.source], ['8600 1234 5678 9014', 'panel']);
    assert.ok(listConfiguredProviders().some((p) => p.id === 'manual'));
    assert.deepEqual([MANUAL_PAYMENT_CONFIG.cardNumber, MANUAL_PAYMENT_CONFIG.cardHolder, MANUAL_PAYMENT_CONFIG.bankName], ['8600 1234 5678 9014', 'ALI VALIYEV', 'Sinov bank']);

    await setCard({ enabled: false });
    assert.equal(getProvider('manual')!.isConfigured(), false);
    assert.equal(paymentCard().number, '8600 1234 5678 9014', "o'chirilganda raqam esda qoladi");
  });

  test("noto'g'ri karta saqlanmaydi", async () => {
    await setCard();
    for (const bad of [{ number: '8600 1234' }, { number: '8600 1234 5678 90ab' }, { number: '' }, { holder: '' }, { holder: 'A' }, { enabled: 'ha' }])
      assert.equal((await setCard(bad)).status, 400, JSON.stringify(bad));
    assert.equal(paymentCard().holder, 'ALI VALIYEV');
  });

  test('.env dagi karta zaxira: panelda kiritilgani ustun turadi', async () => {
    noCard();
    (env as any).MANUAL_PAYMENT_CARD_NUMBER = '9860111122223333';
    (env as any).MANUAL_PAYMENT_CARD_HOLDER = 'ENV EGASI';
    try {
      assert.deepEqual([paymentCard().number, paymentCard().source, MANUAL_PAYMENT_CONFIG.cardNumber], ['9860 1111 2222 3333', 'env', '9860 1111 2222 3333']);
      await setCard();
      assert.equal(MANUAL_PAYMENT_CONFIG.cardNumber, '8600 1234 5678 9014');
      await setCard({ enabled: false });
      assert.equal(MANUAL_PAYMENT_CONFIG.cardNumber, '', "panelda o'chirilsa .env dagisi qaytib chiqmaydi");
    } finally { (env as any).MANUAL_PAYMENT_CARD_NUMBER = (env as any).MANUAL_PAYMENT_CARD_HOLDER = undefined; }
  });

  test("karta o'zgarsa hamma adminga xabar boradi, auditda raqamning faqat oxiri qoladi", async () => {
    await setCard();
    calls = [];
    await setCard();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(calls.length, 0, "o'zgarish bo'lmasa xabar ketmaydi");
    await setCard({ number: '9860 0000 1111 2222' });
    await until(() => to(OWNER).length && to(PARTNER).length, 'adminlarga xabar');
    const { text, body } = to(PARTNER)[0];
    assert.ok(text.includes('9860 0000 1111 2222') && text.includes('Egasi &lt;b&gt;') && text.includes(OWNER));
    assert.equal(body.reply_markup.inline_keyboard[0][0].url, `${APP_URL()}/admin?tab=payments`);
    const log = getAuditLogs(1)[0];
    assert.deepEqual([log.action, log.details.from, log.details.to, log.actor_name], ['payment_card_update', '9014', '2222', 'Egasi <b>']);
    assert.doesNotMatch(JSON.stringify(log), /9860|8600/);
  });
});
/** Mahalliy manzilda tugma chiqmaydi: test davomida HTTPS manzil */
const APP_URL = () => env.APP_URL.replace(/\/+$/, '');
const localUrl = env.APP_URL;
before(() => { (env as any).APP_URL = APP; });
after(() => { (env as any).APP_URL = localUrl; });

describe('M19 — Stars admin panelda', () => {
  const put = (enabled: boolean, prices: any) => admin('PUT', '/api/admin/payment-settings/stars', { enabled, prices });
  after(() => { run('UPDATE plans SET stars_price = NULL'); loadPlansFromDb(getDatabase()); noCard(); });

  test("QABUL: narx va o'chirgich .env ga tegmasdan ishlaydi", async () => {
    noCard();
    assert.equal(isStarsEnabled(), false);
    const r = await put(true, { start: 50, pro: 190 });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.stars.plans.map((p: any) => [p.id, p.starsPrice, p.priceSom]), (['start', 'pro', 'master'] as const).map((id) => [id, { start: 50, pro: 190, master: null }[id], PRICING_PLANS[id].price]));
    assert.deepEqual(starsPrices(), { start: 50, pro: 190 });
    await put(true, { start: null });
    assert.deepEqual(starsPrices(), { pro: 190 }, "berilmagan tarif o'zgarmaydi, null narxni olib tashlaydi");
    await put(false, {});
    assert.equal(starsPrices(), null);
    assert.equal(PRICING_PLANS.pro.starsPrice, 190, "o'chirilganda narx esda qoladi");
    (env as any).STARS_ENABLED = true;
    try { assert.equal(starsPrices(), null, "panelda o'chirilgani .env dan ustun"); } finally { (env as any).STARS_ENABLED = false; }
    assert.equal(getAuditLogs(1)[0].action, 'stars_update');
  });

  test("noto'g'ri narx rad etiladi", async () => {
    for (const prices of [{ start: 0 }, { pro: 1.5 }, { pro: -5 }, { free: 10 }, { pro: '50' }, { master: 100_001 }]) assert.equal((await put(true, prices)).status, 400, JSON.stringify(prices));
  });
});

describe('M19 — chek va tasdiqlash', () => {
  before(async () => { await setCard(); });
  const order = (uid: string, plan: any = 'pro') => createOrder({ userId: uid, plan, paymentMethod: 'manual' });
  const send = (o: any, img: Buffer = PNG, ext = 'png') => receiveProof(o, img, ext, { botToken: TOKEN, appUrl: APP });

  test("QABUL: chekning o'zi tarif ochmaydi, faqat admin tasdig'i ochadi", async () => {
    const uid = newUser();
    const o = order(uid);
    assert.deepEqual(send(o, JPG(1), 'jpg'), { ok: true });
    assert.equal(getOrder(o.id)!.status, 'pending_review');
    assert.equal(getEffectiveEntitlements(uid).plan, 'free');
    await until(() => to(OWNER).length && to(PARTNER).length, 'adminlarga chek');
    assert.equal(to(OWNER)[0].method, 'sendPhoto');
    const kb = JSON.parse(to(OWNER)[0].body.reply_markup).inline_keyboard;
    assert.equal(kb.at(-1)[0].url, `${APP}/admin?tab=orders&order=${o.id}`);
    assert.doesNotMatch(to(OWNER)[0].text, /Diqqat/);
    assert.equal((await handleApproveManualPayment(o.id, OWNER, undefined, TOKEN)).success, true);
    assert.equal((await handleApproveManualPayment(o.id, PARTNER, undefined, TOKEN)).success, false, 'ikkinchi admin yana ochmaydi');
    assert.equal(getEffectiveEntitlements(uid).days_left, PRICING_PLANS.pro.durationDays);
    assert.equal(to(uid).length, 1);
  });

  test('rasm emas fayl va ikkinchi chek olinmaydi', () => {
    const o = order(newUser());
    assert.deepEqual([(send(o, Buffer.from('salom dunyo'), 'png') as any).status, (send(o, PNG, 'pdf') as any).status], [400, 400]);
    assert.equal(getOrder(o.id)!.status, 'pending');
    assert.equal(send(o, JPG(2), 'jpg').ok, true);
    assert.equal((send(o, JPG(3), 'jpg') as any).status, 409);
  });

  test("takror chek: admin ogohlantiriladi, to'lov o'zi rad etilmaydi", async () => {
    const [a, b] = [newUser('Birinchi'), newUser('Ikkinchi')];
    const [o1, o2] = [order(a), order(b, 'master')];
    send(o1, JPG(77), 'jpg');
    await until(() => to(OWNER).length === 1, 'birinchi chek');
    send(o2, JPG(77), 'jpg');
    await until(() => to(OWNER).length === 2, 'ikkinchi chek');
    assert.ok(to(OWNER)[1].text.includes('Diqqat') && to(OWNER)[1].text.includes(o1.id));
    assert.ok(to(OWNER)[1].text.length <= 1024, 'rasm izohi chegarasi');
    const r = await admin('GET', `/api/admin/orders/${o2.id}`);
    assert.deepEqual([r.json.order.same_proof, r.json.sameProof.map((s: any) => [s.id, s.first_name])], [1, [[o1.id, 'Birinchi']]]);
    assert.equal(getOrder(o2.id)!.status, 'pending_review');
  });

  test("rad etish bir marta: ikkinchi bosish xabar yubormaydi; adashib rad etilgani ko'rikka qaytadi", async () => {
    const uid = newUser();
    const o = order(uid);
    send(o, JPG(4), 'jpg');
    assert.equal((await handleRejectManualPayment(o.id, OWNER, 'Summa <kam>', TOKEN)).success, true);
    assert.equal((await handleRejectManualPayment(o.id, PARTNER, 'yana', TOKEN)).success, false);
    assert.equal(to(uid).length, 1);
    assert.ok(to(uid)[0].text.includes('Summa &lt;kam&gt;'));
    assert.equal((await admin('POST', `/api/admin/orders/${o.id}/reopen`)).status, 200);
    assert.deepEqual([getOrder(o.id)!.status, getOrder(o.id)!.admin_note], ['pending_review', null]);
    assert.equal((await handleApproveManualPayment(o.id, OWNER, undefined, TOKEN)).success, true);
    assert.equal((await admin('POST', `/api/admin/orders/${o.id}/reopen`)).status, 409);
    assert.equal((await handleRejectManualPayment(o.id, OWNER, 'kech', TOKEN)).success, false);
    assert.equal((await admin('POST', `/api/admin/orders/${order(uid).id}/reopen`)).status, 409, "cheki yo'q buyurtma");
  });

  test("kartaga qaytarish: buyurtma belgilanadi, tarif yopiladi, tushumdan chiqadi; boshqa usul va ikkinchi marta rad", async () => {
    const uid = newUser();
    const o = order(uid);
    send(o, JPG(5), 'jpg');
    assert.equal((await admin('POST', `/api/admin/orders/${o.id}/refund`)).status, 400, "to'lanmagan");
    await handleApproveManualPayment(o.id, OWNER, undefined, TOKEN);
    const before = getAdminStats().totalRevenue;
    calls = [];
    assert.equal((await admin('POST', `/api/admin/orders/${o.id}/refund`)).status, 200);
    assert.deepEqual([getOrder(o.id)!.status, getEffectiveEntitlements(uid).plan, before - getAdminStats().totalRevenue], ['refunded', 'free', o.amount]);
    assert.equal((getDatabase().prepare("SELECT status FROM payments WHERE order_id = ?").get(o.id) as any).status, 'refunded');
    assert.match(to(uid)[0].text, /qaytarildi/);
    assert.equal(calls.some((c) => c.method === 'refundStarPayment'), false);
    assert.equal((await admin('POST', `/api/admin/orders/${o.id}/refund`)).status, 400);
    assert.equal((await handleRejectManualPayment(o.id, OWNER, 'x', TOKEN)).success, false, "qaytarilgan buyurtma 'bekor' bo'lib qolmaydi");
    const click = createOrder({ userId: uid, plan: 'pro', paymentMethod: 'click' });
    completeOrder(click.id, 'click');
    assert.equal((await admin('POST', `/api/admin/orders/${click.id}/refund`)).status, 400);
    assert.equal(getOrder(click.id)!.status, 'completed');
  });
});

describe('M19 — chekni botning o\'ziga yuborish', () => {
  const makeBot = () => {
    const bot = createBot({ token: TOKEN, appUrl: APP, botInfo });
    bot.api.config.use(async (_prev, method, payload: any) => {
      calls.push({ method, to: String(payload.chat_id ?? ''), text: String(payload.text ?? ''), body: payload });
      return (method === 'getFile' ? { ok: true, result: { file_id: payload.file_id, file_path: 'photos/1.jpg' } } : { ok: true, result: { message_id: ++seq, date: 0, chat: { id: payload.chat_id }, text: payload.text } }) as any;
    });
    return bot;
  };
  type Bot = ReturnType<typeof makeBot>;
  const msg = (uid: string, extra: any, chat: any = { id: Number(uid), type: 'private' }) => ({ update_id: ++seq, message: { message_id: ++seq, date: 0, chat, from: { id: Number(uid), is_bot: false, first_name: 'Talaba' }, ...extra } }) as any;
  const photo = (bot: Bot, uid: string, chat?: any) => bot.handleUpdate(msg(uid, { photo: [{ file_id: 'kichik', file_unique_id: 'k', width: 1, height: 1 }, { file_id: 'katta', file_unique_id: 'K', width: 9, height: 9, file_size: 2000 }] }, chat));
  const press = (bot: Bot, uid: string, data: string) => bot.handleUpdate({ update_id: ++seq, callback_query: { id: String(++seq), from: { id: Number(uid), is_bot: false, first_name: 'Talaba' }, chat_instance: '1', data, message: { message_id: ++seq, date: 0, chat: { id: Number(uid), type: 'private' }, text: 'x' } } } as any);
  const orders = (uid: string) => getDatabase().prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY rowid').all(uid) as any[];
  before(async () => { await setCard(); });

  test("QABUL: tarif, karta, rasm; adminga boradi, tasdiqlansa ochiladi", async () => {
    const bot = makeBot();
    const uid = newUser();
    file = JPG(100);
    await press(bot, uid, 'buy_plan_pro');
    const o = orders(uid)[0];
    await press(bot, uid, `manual_pay_${o.id}`);
    const shown = calls.filter((c) => /^(send|edit)Message/.test(c.method) && c.to === uid).at(-1)!;
    assert.ok(shown.text.includes('8600 1234 5678 9014') && shown.text.includes('shu chatga yuboring'));
    calls = [];
    await photo(bot, uid);
    assert.equal(calls.find((c) => c.method === 'getFile')!.body.file_id, 'katta');
    assert.match(to(uid).at(-1)!.text, /Chek qabul qilindi/);
    const now = getOrder(o.id)!;
    assert.deepEqual([now.status, now.payment_method], ['pending_review', 'manual']);
    assert.ok(proofFilePath(now.proof_image!), 'rasm diskda');
    await until(() => to(OWNER).some((c) => c.method === 'sendPhoto'), 'adminga chek');
    // Yana rasm yuborsa: yangi buyurtma ham, ikkinchi chek ham yo'q
    await photo(bot, uid);
    assert.match(to(uid).at(-1)!.text, /tekshirilmoqda/);
    assert.equal(orders(uid).length, 1);
    await press(bot, OWNER, `approve_order_${o.id}`);
    assert.equal(getEffectiveEntitlements(uid).plan, 'pro');
  });

  test("tarif almashtirilsa chek oxirgi tanlanganiga tushadi", async () => {
    const bot = makeBot();
    const uid = newUser();
    file = JPG(101);
    for (const plan of ['start', 'master']) await press(bot, uid, `buy_plan_${plan}`);
    const [start, master] = orders(uid);
    await press(bot, uid, `manual_pay_${master.id}`);
    await press(bot, uid, `manual_pay_${start.id}`);
    await photo(bot, uid);
    assert.deepEqual([getOrder(start.id)!.status, getOrder(master.id)!.status], ['pending_review', 'pending']);
    await press(bot, uid, `manual_pay_${start.id}`);
    assert.match(calls.at(-1)!.body.text, /tekshirilmoqda/);
  });

  test("karta tanlanmagan bo'lsa rasm chek emas; guruhdagi rasmga javob yo'q; begona buyurtmani tanlab bo'lmaydi", async () => {
    const bot = makeBot();
    const uid = newUser();
    await press(bot, uid, 'buy_plan_pro');
    await photo(bot, uid);
    assert.match(to(uid).at(-1)!.text, /Rasmdan test tuzib bo'lmaydi/);
    assert.equal(orders(uid)[0].status, 'pending');
    const other = newUser();
    await press(bot, other, `manual_pay_${orders(uid)[0].id}`);
    await photo(bot, other);
    assert.equal(orders(uid)[0].status, 'pending');
    await press(bot, uid, `manual_pay_${orders(uid)[0].id}`);
    calls = [];
    await photo(bot, uid, { id: -100777, type: 'supergroup', title: 'guruh' });
    assert.equal(orders(uid)[0].status, 'pending');
    run("UPDATE orders SET created_at = datetime('now', '-3 days') WHERE user_id = ?", uid);
    await photo(bot, uid);
    assert.equal(orders(uid)[0].status, 'pending', 'uch kunlik buyurtmaga tasodifiy rasm tushmaydi');
  });

  test("rasm fayl qilib yuborilsa ham chek, .docx esa test bo'lib qoladi", async () => {
    const bot = makeBot();
    const uid = newUser();
    await press(bot, uid, 'buy_plan_start');
    await press(bot, uid, `manual_pay_${orders(uid)[0].id}`);
    file = Buffer.from('bu rasm emas');
    await bot.handleUpdate(msg(uid, { document: { file_id: 'd', file_unique_id: 'd', file_name: 'chek.png', file_size: 900 } }));
    assert.match(to(uid).at(-1)!.text, /formati mos kelmadi/);
    file = PNG;
    await bot.handleUpdate(msg(uid, { document: { file_id: 'd', file_unique_id: 'd', file_name: 'Chek.PNG', file_size: 900 } }));
    assert.equal(orders(uid)[0].status, 'pending_review');
  });
});

describe('M19 — ro\'yxatlar va tushum', () => {
  test("foydalanuvchilar: bloklangani ko'rinadi, filtr va @username ishlaydi", async () => {
    const uid = newUser('Bloklangan Odam', { username: 'blok_odam' });
    banUser(uid, 'spam', OWNER);
    const r = await admin('GET', '/api/admin/users?q=@blok_odam');
    assert.deepEqual([r.json.total, r.json.users[0].is_banned, r.json.users[0].ban_reason], [1, 1, 'spam']);
    const banned = await admin('GET', '/api/admin/users?segment=banned');
    assert.ok(banned.json.users.every((u: any) => u.is_banned) && banned.json.users.some((u: any) => u.id === uid));
    assert.equal((await admin('GET', '/api/admin/users?q=%25')).json.total, 0, '% belgisi hammani topmaydi');
    const page = await admin('GET', '/api/admin/users?limit=2&offset=1');
    assert.equal(page.json.users.length, 2);
    assert.ok(page.json.total > 2);
  });

  test("foydalanuvchi kartasi: to'lovlari bor, savollar va javoblar yo'q", async () => {
    const uid = newUser('Karta');
    createQuiz({ id: `m19-${uid}`, slug: `m19-${uid}`, user_id: uid, title: 'Maxfiy', source_type: 'manual', visibility: 'private', is_public: 0, status: 'published', total_questions: 1, time_limit_minutes: 5 } as any, [{ question: 'Savol?', options: ['a', 'b'], correctAnswer: 1 }] as any);
    createOrder({ userId: uid, plan: 'start' });
    const r = await admin('GET', `/api/admin/users/${uid}`);
    assert.deepEqual([r.json.user.first_name, r.json.orders.length, r.json.quizCount, r.json.quizzes[0].title, r.json.entitlements.plan], ['Karta', 1, 1, 'Maxfiy', 'free']);
    assert.doesNotMatch(r.text, /correct|Savol\?/i);
    assert.equal((await admin('GET', '/api/admin/users/yoq')).status, 404);
  });

  test("odamga xabar: yetgani va yetmagani to'g'ri aytiladi", async () => {
    const uid = newUser();
    const send = (text: any) => admin('POST', `/api/admin/users/${uid}/message`, { text });
    assert.equal((await send('Salom <b>')).status, 200);
    assert.equal(to(uid)[0].text, 'Salom &lt;b&gt;');
    refuse = () => ({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' });
    assert.equal((await send('Yana')).status, 502);
    assert.ok((getUser(uid) as any).bot_blocked_at);
    assert.equal((await send('   ')).status, 400);
    assert.equal((await admin('POST', '/api/admin/users/yoq/message', { text: 'x' })).status, 404);
  });

  test("buyurtmalar: holat bo'yicha sonlar, qidiruv, sahifa; obunalar filtri", async () => {
    const uid = newUser('Buyurtmachi_X');
    const [a, b] = [createOrder({ userId: uid, plan: 'start' }), createOrder({ userId: uid, plan: 'pro' })];
    completeOrder(a.id, 'click');
    const get = async (q: string) => (await admin('GET', `/api/admin/orders?q=Buyurtmachi_X${q}`)).json;
    assert.deepEqual([(await get('')).total, (await get('')).counts], [2, { completed: 1, pending: 1 }]);
    const pending = await get('&status=pending');
    assert.deepEqual([pending.total, pending.orders[0].id, pending.counts.completed], [1, b.id, 1]);
    assert.equal((await get('&limit=1&offset=1')).orders.length, 1);
    assert.equal((await admin('GET', `/api/admin/orders?q=${a.id}`)).json.total, 1);
    assert.equal((await admin('GET', '/api/admin/orders/yoq')).status, 404);
    const subs = (await admin('GET', '/api/admin/subscriptions?q=Buyurtmachi_X&status=active')).json;
    assert.deepEqual([subs.total, subs.subscriptions[0].plan_id], [1, 'start']);
    assert.equal((await admin('GET', '/api/admin/subscriptions?q=Buyurtmachi_X&status=cancelled')).json.total, 0);
  });

  test("tushum: Toshkent kuni bo'yicha, bo'sh kunlar 0, Stars so'mga qo'shilmaydi", async () => {
    run('DELETE FROM orders');
    const uid = newUser();
    const som = createOrder({ userId: uid, plan: 'pro' });
    completeOrder(som.id, 'manual');
    const stars = createOrder({ userId: uid, plan: 'pro' });
    run('UPDATE orders SET stars_amount = 190 WHERE id = ?', stars.id);
    completeOrder(stars.id, 'stars');
    const r = (await admin('GET', '/api/admin/revenue?days=7')).json;
    assert.equal(r.days.length, 7);
    const today = r.days.at(-1);
    assert.deepEqual([today.day, today.som, today.stars, today.count], [tashkentDay(), som.amount, 190, 2]);
    assert.ok(r.days.slice(0, -1).every((d: any) => d.count === 0 && d.som === 0));
    assert.deepEqual(r.methods.map((m: any) => [m.key, m.som, m.stars]).sort(), [['manual', som.amount, 0], ['stars', 0, 190]]);
    // Toshkentda yarim tundan keyin to'langan (UTC 19:30) ertangi kunga tushadi
    run("UPDATE orders SET completed_at = ? WHERE id = ?", `${r.days[2].day} 19:30:00`, som.id);
    assert.equal((await admin('GET', '/api/admin/revenue?days=7')).json.days[3].som, som.amount);
    assert.equal((await admin('GET', '/api/admin/revenue?days=99999')).json.days.length, 30);
  });

  test("jurnal: tarifda faqat o'zgargani, eski qiymati bilan; promokodning kodi ham yoziladi", async () => {
    const last = async () => (await admin('GET', '/api/admin/audit?limit=1')).json.logs[0];
    const before = (await admin('GET', '/api/admin/plans')).json.plans.find((p: any) => p.id === 'pro');
    assert.equal((await admin('PUT', '/api/admin/plans/pro', { name: before.name, priceSom: before.priceSom, features: before.features, entitlements: { ...before.entitlements, max_questions: before.entitlements.max_questions + 1 } })).status, 200);
    const log = await last();
    assert.equal(log.action, 'plan_update');
    assert.deepEqual(log.details, { max_questions: `${before.entitlements.max_questions} → ${before.entitlements.max_questions + 1}` });
    await admin('POST', '/api/admin/plans/pro/reset');

    const promo = createPromoCode('JURNAL1', 'percent', 10);
    await admin('PUT', `/api/admin/promo-codes/${promo.id}`, { isActive: false });
    assert.deepEqual((await last()).details, { code: 'JURNAL1', isActive: false });
  });

  test("CSV: ism formulaga aylanmaydi", async () => {
    const uid = newUser('=HYPERLINK("http://x","y")');
    createOrder({ userId: uid, plan: 'pro' });
    assert.ok(exportUsersCsv().includes(`"'=HYPERLINK(""http://x"",""y"")"`));
    assert.ok(exportOrdersCsv().includes(`"'=HYPERLINK(`));
    const r = await admin('GET', '/api/admin/export/orders.csv');
    assert.ok(r.text.startsWith('id,created_at,'));
  });
});
