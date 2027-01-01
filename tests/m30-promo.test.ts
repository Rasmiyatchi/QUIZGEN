/**
 * M30 — v6/F9.1: promokodni odam ishlatadi. Uch yo'l (havola, bot, sayt) va uch tur (bepul kun, foiz, so'm).
 *
 * Bot qismidagi soxta Telegram m17 dagidek: chatni odam ko'rgandek saqlaydi, tarmoqqa chiqilmaydi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { initDatabase, getDatabase, upsertUser, getOrder, createOrder, completeOrder, PRICING_PLANS } from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { getSession, setSession } from '../src/lib/bot-state.ts';
import { activateSubscription, getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import { env } from '../src/lib/env.ts';
import { formatSom, loadPlansFromDb, PLAN_NAMES } from '../src/lib/plan-defaults.ts';
import {
  countedOffer, createPromoCode, getPromoCodes, MIN_ORDER_SOM, PROMO_ERRORS, PROMO_TRIES, promoLink, promoOffer, promoPost, promoProblem, promoTry, promoUses, redeemFreeDaysPromo, updatePromoCode,
} from '../src/lib/promos.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { handleClickComplete, handleClickPrepare, CLICK_ERRORS } from '../src/services/payments/click.ts';
import { receiveProof } from '../src/services/payments/manual.ts';
import { handlePaymeRpc } from '../src/services/payments/payme.ts';
import { createStarsLink } from '../src/services/payments/stars.ts';
import { buildInvoice, validatePreCheckout } from '../src/services/payments/telegram.ts';
import { cleanPromo, promoFromText, promoPath } from '../shared/promo.ts';
import { pathToStartParam, startParamToPath } from '../shared/start-param.ts';
import { momentText } from '../shared/tashkent.ts';
import { png } from './helpers/images.ts';
import { adminLogin, api, startTestServer, type TestServer } from './helpers/server.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const APP = 'https://app.test';
const DAY = 86_400_000;
const realFetch = globalThis.fetch;
let USER = 900000;
/** Kirgan odam: bazada bor, tarifi bepul */
const newUser = () => { const id = String(++USER); upsertUser({ id, first_name: 'Sardor', role: 'student' }); return id; };
let codeSeq = 0;
/** Kod nomi fayllar orasida takrorlanmaydi: GitHub'da hamma test bitta bazada yuradi */
const code = (type: 'percent' | 'fixed' | 'free_days', value: number, o: { plan?: string; max?: number; days?: number } = {}) =>
  createPromoCode(`M30P${++codeSeq}`, type, value, o.plan, o.max, o.days).code;
const row = (c: string) => getPromoCodes().find((p) => p.code === c)!;
const all = (sql: string, ...v: any[]) => getDatabase().prepare(sql).all(...v) as any[];
const subs = (uid: string) => all('SELECT * FROM subscriptions WHERE user_id = ?', uid);
const plan = (uid: string) => getEffectiveEntitlements(uid).plan;
const { start, pro, master } = PRICING_PLANS;
/** Stars yoqilib, narxi qo'yiladi; null: avvalgi holatiga qaytadi */
const starsPrice = (n: number | null) => { env.STARS_ENABLED = n !== null || saved.stars; getDatabase().prepare("UPDATE plans SET stars_price = ? WHERE id = 'pro'").run(n); loadPlansFromDb(getDatabase()); };
const less = (price: number, percent: number) => price - Math.round((price * percent) / 100);

const CLICK = { secret: 'click_sir', service: '77' };
function click(orderId: string, amount: number, action: 0 | 1, trans: string) {
  const sign_time = '2027-01-01 12:00:00', prepare = action ? trans : '';
  return {
    click_trans_id: trans, service_id: CLICK.service, merchant_trans_id: orderId, ...(action ? { merchant_prepare_id: trans } : {}), amount, action, error: 0, sign_time,
    sign_string: crypto.createHash('md5').update(`${trans}${CLICK.service}${CLICK.secret}${orderId}${prepare}${amount}${action}${sign_time}`).digest('hex'),
  };
}
/** Payme havolasi: manzildan keyin base64, ichida a= summa, tiyinda */
const paymeParams = (url: string) => Buffer.from(url.split('/').slice(3).join('/'), 'base64').toString().split(';');
const payme = (method: string, params: any) => handlePaymeRpc({ jsonrpc: '2.0', id: 1, method, params });

const saved = { token: env.TELEGRAM_BOT_TOKEN, name: env.TELEGRAM_BOT_USERNAME, app: env.APP_URL, stars: env.STARS_ENABLED };
before(() => {
  initDatabase();
  Object.assign(env, { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_USERNAME: 'qbot', APP_URL: APP });
});
after(() => { Object.assign(env, { TELEGRAM_BOT_TOKEN: saved.token, TELEGRAM_BOT_USERNAME: saved.name, APP_URL: saved.app }); globalThis.fetch = realFetch; });

describe('Kod va havola', () => {
  test("katta-kichik harf va bo'sh joy farq qilmaydi, butun havola ham kod bo'lib o'qiladi", () => {
    assert.equal(cleanPromo(' talaba 2027\n'), 'TALABA2027');
    for (const text of ['talaba2027', 'https://t.me/qbot?start=promo_TALABA2027', 't.me/qbot?startapp=promo_talaba2027', 'https://quizgen.uz/pricing?plan=pro&promo=TALABA2027']) assert.equal(promoFromText(text), 'TALABA2027', text);
    const c = code('percent', 10);
    assert.equal(promoOffer(` ${c.toLowerCase().split('').join(' ')} `).valid, true);
  });

  test('promo_<KOD> Mini App havolasi tariflar sahifasini kod bilan ochadi', () => {
    assert.equal(startParamToPath('promo_TALABA2027'), '/pricing?promo=TALABA2027');
    assert.equal(pathToStartParam(promoPath('TALABA2027')), 'promo_TALABA2027');
    assert.equal(startParamToPath('promo_'), null);
    assert.equal(startParamToPath('pay_pro'), '/pricing?plan=pro');
  });

  test('admin nusxalaydigan havola va post matni', () => {
    const c = code('free_days', 7, { max: 50, days: 9 });
    env.TELEGRAM_BOT_TOKEN = '';
    assert.equal(promoLink(c), `${APP}/pricing?promo=${c}`, "bot ulanmagan bo'lsa sayt havolasi");
    env.TELEGRAM_BOT_TOKEN = TOKEN;
    assert.equal(promoLink(c), `https://t.me/qbot?start=promo_${c}`);
    const post = promoPost(row(c));
    for (const part of [c, `«${PLAN_NAMES.start}» tarifi 7 kunga`, 'Birinchi 50 kishi uchun.', `Muddati: ${momentText(row(c).expires_at)} gacha.`, promoLink(c)]) assert.ok(post.includes(part), `${part}\n---\n${post}`);
    const forever = promoPost(row(code('percent', 20, { plan: 'pro', max: 0, days: 0 })));
    assert.ok(forever.includes(`«${PLAN_NAMES.pro}» tarifiga 20% chegirma.`), forever);
    assert.doesNotMatch(forever, /Muddati|Birinchi|0 kishi/);
  });
});

describe('Kod nima beradi', () => {
  test("foiz va so'm: hamma tarif narxi, bittasiga tegishli kodda faqat o'shaniki", () => {
    assert.deepEqual(promoOffer(code('percent', 20)), { valid: true, kind: 'discount', code: `M30P${codeSeq}`, text: '20% chegirma', planId: null, planName: '', prices: { start: less(start.price, 20), pro: less(pro.price, 20), master: less(master.price, 20) } });
    const one = promoOffer(code('fixed', 3000, { plan: 'pro' }));
    assert.deepEqual(one.valid && one.kind === 'discount' && [one.planId, one.planName, one.prices], ['pro', PLAN_NAMES.pro, { pro: pro.price - 3000 }]);
  });

  test("100% va narxdan katta chegirmada ham to'lov tizimi oladigan summa qoladi", () => {
    for (const c of [code('percent', 100), code('fixed', 10_000_000)]) {
      const o = promoOffer(c);
      assert.deepEqual(o.valid && o.kind === 'discount' && Object.values(o.prices), [MIN_ORDER_SOM, MIN_ORDER_SOM, MIN_ORDER_SOM]);
      assert.equal(createOrder({ userId: newUser(), plan: 'start', paymentMethod: 'click', promoCode: c }).amount, MIN_ORDER_SOM);
    }
  });

  test('xato matnlari sababini aytadi', () => {
    const uid = newUser();
    const message = (c: string, who?: string) => { const o = promoOffer(c, who); return o.valid === false ? o.message : 'yaroqli'; };
    assert.equal(message('M30YOQ'), "Bunday promokod yo'q. Harflarini tekshiring.");
    const late = code('percent', 10);
    updatePromoCode(row(late).id, { expiresAt: Date.now() - 1 });
    assert.equal(message(late), 'Promokod muddati tugagan.');
    const last = code('free_days', 3, { max: 1 });
    assert.equal(redeemFreeDaysPromo(uid, last).success, true);
    assert.equal(message(last, newUser()), "Promokodni boshqalar ishlatib bo'lgan.");
    assert.equal(message(last, uid), 'Bu promokodni oldin ishlatgansiz.', "o'zi ishlatgan odamga boshqalar haqida aytilmaydi");
    assert.equal(redeemFreeDaysPromo(uid, last).message, PROMO_ERRORS.used);
  });

  test("bor kod qayta yaratilmaydi: eskisi, hisobi va ro'yxati joyida qoladi", () => {
    const uid = newUser(), c = code('free_days', 5);
    redeemFreeDaysPromo(uid, c);
    const old = row(c);
    assert.throws(() => createPromoCode(c.toLowerCase(), 'percent', 50), /UNIQUE/);
    assert.deepEqual(row(c), old);
    assert.equal(promoUses(old.id).uses[0].user_id, uid);
  });
});

describe('Bepul kun', () => {
  test("so'ralganda sarflanmaydi, tasdiqdan keyin ochiladi va muddati aytiladi", () => {
    const uid = newUser(), c = code('free_days', 7);
    assert.deepEqual(promoOffer(c, uid), { valid: true, kind: 'days', code: c, planId: 'start', planName: PLAN_NAMES.start, days: 7, later: false });
    assert.equal(row(c).current_uses, 0);
    assert.equal(plan(uid), 'free');
    const r = redeemFreeDaysPromo(uid, c);
    assert.ok(Math.abs(r.until! - (Date.now() + 7 * DAY)) < 60_000);
    assert.equal(r.message, `Ochildi. ${momentText(r.until!)} gacha.`);
    assert.equal(plan(uid), 'start');
  });

  test("yuqoriroq tarifi bor odamda kunlar o'sha tugagach boshlanadi, bu oldindan aytiladi", () => {
    const uid = newUser(), c = code('free_days', 7);
    activateSubscription(uid, 'pro', { source: 'admin_grant', customDays: 10 });
    const o = promoOffer(c, uid);
    assert.equal(o.valid && o.kind === 'days' && o.later, true);
    const r = redeemFreeDaysPromo(uid, c);
    assert.match(r.message, /^Qo'shildi\. Hozirgi tarifingiz tugagach, .+ da boshlanadi\.$/);
    assert.ok(Math.abs(r.starts! - (Date.now() + 10 * DAY)) < 60_000);
    assert.equal(plan(uid), 'pro');
  });
});

describe('Chegirmali buyurtma', () => {
  test("to'lanmagan buyurtma kodni sarflamaydi, to'langani sarflaydi, ikkinchisi arzonga o'tmaydi", async () => {
    const uid = newUser(), c = code('percent', 50);
    const order = (method: any) => createOrder({ userId: uid, plan: 'pro', paymentMethod: method, promoCode: c.toLowerCase() });
    const first = order('click'), second = order('payme'), third = order('manual');
    assert.deepEqual([first.amount, first.discount, first.promo_code], [less(pro.price, 50), pro.price - less(pro.price, 50), c]);
    assert.equal(row(c).current_uses, 0);
    assert.equal(promoOffer(c, uid).valid, true);
    for (const o of [first, second, third]) assert.equal(promoProblem(getOrder(o.id)!), null);

    // Payme ikkinchi buyurtma uchun pulni band qildi, ammo birinchisi oldin to'landi
    const pay = { id: `p${uid}`, time: Date.now(), amount: second.amount * 100, account: { order_id: second.id } };
    assert.equal((await payme('CreateTransaction', pay)).result.state, 1);
    assert.equal(handleClickPrepare(click(first.id, first.amount, 0, `c${uid}`) as any, CLICK.secret, CLICK.service).error, 0);
    assert.equal(handleClickComplete(click(first.id, first.amount, 1, `c${uid}`) as any, CLICK.secret, CLICK.service).error, 0);
    assert.equal(row(c).current_uses, 1);
    assert.equal(plan(uid), 'pro');
    assert.deepEqual(promoUses(row(c).id).uses.map((u) => [u.first_name, u.order_id, u.amount, u.status]), [['Sardor', first.id, first.amount, 'completed']]);

    assert.ok((await payme('PerformTransaction', { id: pay.id })).error, 'Payme pulni qaytaradi');
    assert.ok((await payme('CheckPerformTransaction', pay)).error);
    assert.equal(handleClickPrepare(click(second.id, second.amount, 0, `d${uid}`) as any, CLICK.secret, CLICK.service).error, CLICK_ERRORS.TRANSACTION_CANCELLED);
    const proof = receiveProof(getOrder(third.id)!, png(4, 4), 'png', { botToken: '', appUrl: APP });
    assert.equal(proof.ok === false && proof.status, 409);
    assert.match((proof as any).message, /oldin ishlatgansiz.*paysupport/);
    assert.equal(subs(uid).length, 1);
    assert.equal(row(c).current_uses, 1);
    assert.throws(() => order('click'), /oldin ishlatgansiz/);
  });

  test("cheki ko'rikda turgan kod bilan yana buyurtma ochilmaydi", () => {
    const uid = newUser(), c = code('fixed', 2000);
    const o = createOrder({ userId: uid, plan: 'start', paymentMethod: 'manual', promoCode: c });
    assert.equal(receiveProof(getOrder(o.id)!, png(3, 5), 'png', { botToken: '', appUrl: APP }).ok, true);
    assert.throws(() => createOrder({ userId: uid, plan: 'start', paymentMethod: 'click', promoCode: c }), /chekingiz tekshirilyapti/);
    assert.equal(row(c).current_uses, 0);
    assert.equal(completeOrder(o.id, 'manual').success, true);
    assert.equal(row(c).current_uses, 1);
  });

  test("Telegram hisobi chegirmali summada, Stars esa promokod bilan sotilmaydi", async () => {
    const uid = newUser(), c = code('percent', 25);
    const o = createOrder({ userId: uid, plan: 'pro', paymentMethod: 'telegram', promoCode: c });
    assert.equal(buildInvoice(getOrder(o.id)!).prices[0].amount, less(pro.price, 25) * 100);
    const q = (total_amount: number) => validatePreCheckout({ id: 'q', from: { id: uid }, currency: 'UZS', total_amount, invoice_payload: o.id });
    assert.equal(q(less(pro.price, 25) * 100).ok, true);
    assert.equal(q(pro.price * 100).ok, false);
    getDatabase().prepare('UPDATE promo_codes SET max_uses = 1, current_uses = 1 WHERE code = ?').run(c);
    assert.equal(q(less(pro.price, 25) * 100).error, "Promokodni boshqalar ishlatib bo'lgan.");

    starsPrice(250);
    try { await assert.rejects(createStarsLink(getOrder(o.id)!), /Stars to'loviga qo'llanmaydi/); } finally { starsPrice(null); }
    assert.equal(getOrder(o.id)!.stars_amount ?? null, null);
  });

  test("yaroqsiz kod bilan buyurtma ochilmaydi: odam to'liq narxni bilmay to'lab qo'ymaydi", () => {
    const uid = newUser();
    const buy = (promoCode: string, planId: any = 'start') => () => createOrder({ userId: uid, plan: planId, paymentMethod: 'click', promoCode });
    assert.throws(buy('M30YOQ'), /Bunday promokod yo'q/);
    assert.throws(buy(code('percent', 10, { plan: 'master' })), /tarifi uchun\.$/);
    assert.throws(buy(code('free_days', 7)), /bepul kun beradi/);
    assert.equal(all('SELECT id FROM orders WHERE user_id = ?', uid).length, 0);
  });
});

describe('Kodni tanlab topishga qarshi', () => {
  test('soatiga cheklangan, keyingi soatda yana ochiladi', () => {
    const now = Date.now(), key = `m30:${now}`;
    for (let i = 0; i < 3; i++) assert.equal(promoTry(key, 3, { now }), true);
    assert.equal(promoTry(key, 3, { now }), false);
    assert.equal(promoTry(key, 3, { now: now + 3_600_001 }), true);
  });

  test("bot: yozilgan kod sanaladi, tugmadagi to'g'ri kod sanalmaydi, noto'g'risi sanaladi", () => {
    const c = code('percent', 10), uid = newUser();
    for (let i = 0; i < 50; i++) assert.equal(countedOffer(uid, c, false).valid, true);
    for (let i = 0; i < PROMO_TRIES.user; i++) assert.equal(countedOffer(uid, `M30YOQ${i}`, i % 2 === 0).valid, false);
    for (const typed of [true, false]) { const o = countedOffer(uid, c, typed); assert.equal(o.valid === false && o.reason, 'tries'); }
  });
});

describe('HTTP', () => {
  let srv: TestServer, GUEST: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>;
  const as = (uid: string, url = srv.url) => api(url, createAccessToken({ uid, role: 'student', plan: 'free' }));
  before(async () => {
    srv = await startTestServer({
      JWT_SECRET: env.JWT_SECRET, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_USERNAME: 'qbot',
      CLICK_SERVICE_ID: CLICK.service, CLICK_MERCHANT_ID: '5', CLICK_SECRET_KEY: CLICK.secret, PAYME_MERCHANT_ID: 'kassa', PAYME_KEY: 'payme_sir', PAYME_SECRET_KEY: 'payme_sir',
    });
    GUEST = api(srv.url);
    ADMIN = api(srv.url, (await adminLogin(srv.url)).token);
  });
  after(() => srv?.stop());

  test("mehmon ham kod nima berishini ko'radi; planId bilan javob avvalgidek", async () => {
    const c = code('percent', 20, { plan: 'pro' });
    assert.deepEqual((await GUEST('POST', '/api/promos/validate', { code: c.toLowerCase() })).json.prices, { pro: less(pro.price, 20) });
    const old = (await GUEST('POST', '/api/promos/validate', { code: c, planId: 'pro' })).json;
    assert.deepEqual([old.valid, old.discountAmount, old.freeDays], [true, pro.price - less(pro.price, 20), 0]);
    assert.equal((await GUEST('POST', '/api/promos/validate', { code: c, planId: 'start' })).json.valid, false);
    assert.equal((await GUEST('POST', '/api/promos/redeem', { code: c })).status, 401);
  });

  test("bir vaqtda 10 so'rov bitta obuna beradi", async () => {
    const uid = newUser(), c = code('free_days', 7), me = as(uid);
    const list = await Promise.all(Array.from({ length: 10 }, () => me('POST', '/api/promos/redeem', { code: c })));
    const ok = list.filter((r) => r.status === 200);
    assert.equal(ok.length, 1);
    assert.match(ok[0].json.message, /^Ochildi\. \d+-\w+, \d\d:\d\d gacha\.$/);
    assert.equal(ok[0].json.entitlements.plan, 'start');
    for (const r of list) if (r !== ok[0]) assert.deepEqual([r.status, r.json.error], [400, PROMO_ERRORS.used]);
    assert.equal(subs(uid).length, 1);
    assert.ok(Math.abs(subs(uid)[0].expires_at - (Date.now() + 7 * DAY)) < 60_000);
    assert.equal(row(c).current_uses, 1);
  });

  test('soni bitta kodni 10 kishi bir vaqtda so\'rasa, bittasi oladi', async () => {
    const c = code('free_days', 7, { max: 1 }), people = Array.from({ length: 10 }, newUser);
    const list = await Promise.all(people.map((uid) => as(uid)('POST', '/api/promos/redeem', { code: c })));
    assert.equal(list.filter((r) => r.status === 200).length, 1);
    assert.equal(people.flatMap(subs).length, 1);
  });

  test("Click va Payme havolasida chegirmali summa; ishlatilgan kodli buyurtma to'lovga o'tmaydi", async () => {
    const uid = newUser(), c = code('fixed', 5000, { plan: 'pro' }), me = as(uid), sum = pro.price - 5000;
    const order = async (paymentMethod: string) => (await me('POST', '/api/subscriptions/order', { plan: 'pro', paymentMethod, promoCode: ` ${c.toLowerCase()} ` })).json.order;
    const a = await order('click'), b = await order('payme');
    assert.deepEqual([a.amount, b.amount], [sum, sum]);
    const url = (await me('POST', '/api/payments/checkout/click', { orderId: a.id })).json.redirectUrl;
    assert.equal(new URL(url).searchParams.get('amount'), String(sum));
    const paymeUrl = (await me('POST', '/api/payments/checkout/payme', { orderId: b.id })).json.redirectUrl;
    assert.ok(paymeParams(paymeUrl).includes(`a=${sum * 100}`), paymeUrl);
    completeOrder(a.id, 'click');
    assert.deepEqual(await me('POST', '/api/payments/checkout/payme', { orderId: b.id }), { status: 409, json: { error: PROMO_ERRORS.used } });
    const again = await me('POST', '/api/subscriptions/order', { plan: 'pro', paymentMethod: 'click', promoCode: c });
    assert.deepEqual([again.status, again.json.error], [400, PROMO_ERRORS.used]);
    // Kodsiz buyurtma avvalgidek, to'liq narxda
    assert.equal((await me('POST', '/api/subscriptions/order', { plan: 'pro', paymentMethod: 'click' })).json.order.amount, pro.price);
  });

  test('admin: havola, post matni, bor kod xatosi va kimlar ishlatgani', async () => {
    const made = await ADMIN('POST', '/api/admin/promo-codes', { code: 'm30admin', type: 'free_days', value: 7 });
    assert.equal(made.json.promo.code, 'M30ADMIN');
    const uid = newUser();
    await as(uid)('POST', '/api/promos/redeem', { code: 'M30ADMIN' });
    const twice = await ADMIN('POST', '/api/admin/promo-codes', { code: 'M30Admin', type: 'percent', value: 90 });
    assert.equal(twice.status, 409);
    assert.match(twice.json.error, /^Bu kod bor\./);

    const list = (await ADMIN('GET', '/api/admin/promo-codes')).json;
    const mine = list.promos.find((p: any) => p.code === 'M30ADMIN');
    assert.deepEqual([mine.type, mine.current_uses, mine.link, list.minPrice], ['free_days', 1, 'https://t.me/qbot?start=promo_M30ADMIN', MIN_ORDER_SOM]);
    assert.ok(mine.post.includes(mine.link));

    const uses = (await ADMIN('GET', `/api/admin/promo-codes/${mine.id}/uses`)).json;
    assert.deepEqual([uses.total, uses.uses[0].user_id, uses.uses[0].first_name, uses.uses[0].order_id], [1, uid, 'Sardor', null]);
    assert.equal((await as(uid)('GET', `/api/admin/promo-codes/${mine.id}/uses`)).status, 403);
    assert.equal((await ADMIN('GET', '/api/admin/promo-codes/yoq/uses')).status, 404);
  });
});

test("haqiqiy rejimda urinishlar tugaydi: tekshirish, ishlatish va kodli buyurtma bitta hisobda", async () => {
  const srv = await startTestServer({ NODE_ENV: 'production', ENABLE_DEMO_AUTH: 'false', JWT_SECRET: env.JWT_SECRET, JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'), DISABLE_JOBS: '1' });
  try {
    const c = code('percent', 10), uid = newUser();
    const me = api(srv.url, createAccessToken({ uid, role: 'student', plan: 'free' })), guest = api(srv.url);
    const turns: [string, any][] = [['/api/promos/validate', { code: 'M30YOQ' }], ['/api/promos/redeem', { code: 'M30YOQ' }], ['/api/subscriptions/order', { plan: 'pro', promoCode: 'M30YOQ' }]];
    for (let i = 0; i < PROMO_TRIES.user; i++) assert.notEqual((await me('POST', ...turns[i % 3])).status, 429, `${i + 1}-urinish`);
    for (const [path, body] of turns) assert.equal((await me('POST', path, { ...body, [path.endsWith('order') ? 'promoCode' : 'code']: c })).status, 429, path);
    // Kodsiz buyurtma va mehmonlar bunga bog'liq emas
    assert.equal((await me('POST', '/api/subscriptions/order', { plan: 'pro', paymentMethod: 'click' })).status, 200);
    const codes = await Promise.all(Array.from({ length: PROMO_TRIES.guest + 5 }, () => guest('POST', '/api/promos/validate', { code: c }).then((r) => r.status)));
    assert.deepEqual([codes.filter((s) => s === 200).length, codes.filter((s) => s === 429).length], [PROMO_TRIES.guest, 5]);
  } finally { await srv.stop(); }
});

// ---------- Bot ----------
interface Shown { id: number; chat: number; text: string; keyboard: any[][] }
let chat: Shown[] = [], calls: { method: string; body: any }[] = [], seq = 1000;
function telegram(method: string, body: any): any {
  calls.push({ method, body });
  if (method === 'createInvoiceLink') return { ok: true, result: 'https://t.me/$hisob' };
  const keyboard = body?.reply_markup?.inline_keyboard || [];
  for (const b of keyboard.flat()) if (b.callback_data) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
  if (method === 'sendMessage') {
    const m = { id: ++seq, chat: Number(body.chat_id), text: body.text, keyboard };
    chat.push(m);
    return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
  }
  if (method === 'editMessageText') {
    const m = chat.find((x) => x.id === body.message_id);
    if (!m) return { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' };
    Object.assign(m, { text: body.text, keyboard });
    return { ok: true, result: { message_id: m.id, date: 0, chat: { id: m.chat, type: 'private' }, text: m.text } };
  }
  if (method === 'deleteMessage') chat = chat.filter((x) => x.id !== body.message_id);
  return { ok: true, result: true };
}
function makeBot() {
  const bot = createBot({ token: TOKEN, appUrl: APP, botInfo: { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, can_connect_to_business: false, has_main_web_app: false } as any });
  bot.api.config.use(async (_prev, method, payload) => telegram(method, payload));
  return bot;
}

describe('Bot', () => {
  const methods = { CLICK_SERVICE_ID: env.CLICK_SERVICE_ID, CLICK_MERCHANT_ID: env.CLICK_MERCHANT_ID, CLICK_SECRET_KEY: env.CLICK_SECRET_KEY, PAYME_MERCHANT_ID: env.PAYME_MERCHANT_ID, PAYME_KEY: env.PAYME_KEY };
  let bot: ReturnType<typeof makeBot>;
  const from = () => ({ id: USER, is_bot: false, first_name: 'Sardor' });
  const say = (text: string, where: any = { id: USER, type: 'private' }) => bot.handleUpdate({
    update_id: ++seq, message: { message_id: ++seq, date: 0, chat: where, from: from(), text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) },
  } as any);
  const buttons = () => chat.at(-1)!.keyboard.flat() as any[];
  const labels = () => buttons().map((b) => b.text as string);
  const pressData = (data: string, id = chat.at(-1)!.id) => bot.handleUpdate({ update_id: ++seq, callback_query: { id: `cb${seq}`, from: from(), chat_instance: 'x', data, message: { message_id: id, date: 0, chat: { id: USER, type: 'private' }, text: 'x' } } } as any);
  const press = (label: string | RegExp) => {
    const b = buttons().find((x) => (typeof label === 'string' ? x.text === label : label.test(x.text)));
    assert.ok(b?.callback_data, `"${label}" tugmasi yo'q: ${labels().join(' | ')}`);
    return pressData(b.callback_data);
  };
  const alerts = () => calls.filter((c) => c.method === 'answerCallbackQuery' && c.body.text).map((c) => c.body.text);

  before(() => {
    Object.assign(env, { TELEGRAM_BOT_TOKEN: TOKEN, CLICK_SERVICE_ID: CLICK.service, CLICK_MERCHANT_ID: '5', CLICK_SECRET_KEY: CLICK.secret, PAYME_MERCHANT_ID: 'kassa', PAYME_KEY: 'payme_sir' });
    globalThis.fetch = (async (url: any, init: any) => (String(url).includes('api.telegram.org')
      ? new Response(JSON.stringify(telegram(String(url).split('/').pop()!, JSON.parse(init.body))), { headers: { 'Content-Type': 'application/json' } })
      : realFetch(url, init))) as any;
    bot = makeBot();
  });
  beforeEach(() => { chat = []; calls = []; USER++; });
  after(() => { Object.assign(env, methods); globalThis.fetch = realFetch; });

  test("havola → so'raladi → «Ha, ochish» → ochildi, hammasi bitta xabarda", async () => {
    const c = code('free_days', 7);
    await say(`/start promo_${c}`);
    assert.match(chat[0].text, /Start tarifi 7 kunga ochiladi\. Ishlataymi\?/);
    assert.deepEqual(labels(), ['Ha, ochish', 'Hozir emas']);
    assert.equal(row(c).current_uses, 0, 'havola bosilishining o\'zi kodni sarflamaydi');
    assert.equal(plan(String(USER)), 'free');

    const use = buttons()[0].callback_data, id = chat[0].id;
    await press('Ha, ochish');
    assert.match(chat[0].text, /^<b>Ochildi\. \d+-\w+, \d\d:\d\d gacha\.<\/b>$/);
    assert.equal(plan(String(USER)), 'start');
    // Ikkinchi bosish: xabar buzilmaydi, sabab oynachada
    await pressData(use, id);
    assert.match(chat[0].text, /Ochildi/);
    assert.deepEqual(alerts(), [PROMO_ERRORS.used]);
    assert.equal(chat.length, 1);
    assert.equal(subs(String(USER)).length, 1);
    // Ishlatgan havolasini yana bossa
    await say(`/start promo_${c}`);
    assert.match(chat.at(-1)!.text, /Bu promokodni oldin ishlatgansiz\./);
  });

  test("/promokod KOD va /promokod, keyin kod: noto'g'risi so'raladi, to'g'risi qabul qilinadi", async () => {
    const c = code('percent', 20);
    await say(`/promokod ${c.toLowerCase()}`);
    assert.match(chat[0].text, new RegExp(`Promokod <b>${c}</b>: 20% chegirma`));
    chat = [];
    await say('/promokod');
    assert.match(chat[0].text, /Promokodni shu yerga yozing/);
    await say('m30 yoq');
    assert.equal(chat.length, 1, "savol o'chib, o'rniga sababi chiqadi");
    assert.match(chat[0].text, /Bunday promokod yo'q\. Harflarini tekshiring\./);
    await say(`https://t.me/qbot?start=promo_${c}`);
    assert.equal(chat.length, 1);
    assert.match(chat[0].text, /20% chegirma/);
    // Endi oddiy gap kod deb o'qilmaydi
    await say('salom');
    assert.match(chat.at(-1)!.text, /Test faylini shu yerga yuboring/);
  });

  test("tariflar va hisobda «Promokodim bor»; boshqa tugma bosilsa keyingi gap kod emas", async () => {
    for (const command of ['/tariflar', '/hisobim']) {
      await say(command);
      await press('Promokodim bor');
      assert.match(chat.at(-1)!.text, /Promokodni shu yerga yozing/);
      await press('Tariflar');
      await say('salom');
      assert.match(chat.at(-1)!.text, /Test faylini shu yerga yuboring/, command);
    }
  });

  test("chala test va fonda tuzilayotgan AI testi promokod so'ralganda yo'qolmaydi", async () => {
    const c = code('free_days', 3);
    setSession(USER, 'ai_wait', { jobId: 'x' });
    await say('/promokod');
    await say(c);
    await press('Ha, ochish');
    assert.deepEqual(getSession(USER), { state: 'ai_wait', data: { jobId: 'x' } });
  });

  test("chegirma: eski narx ustidan chizilgan, Click va Payme summasi yangisi, Stars yo'q", async () => {
    const c = code('percent', 20, { plan: 'pro' }), sum = less(pro.price, 20);
    starsPrice(250);
    try {
      await say(`/start promo_${c}`);
      assert.ok(chat[0].text.includes(`<s>${formatSom(pro.price)}</s> ${formatSom(sum)}`), chat[0].text);
      assert.ok(chat[0].text.includes(`${formatSom(start.price)}, ${start.durationDays} kun\nPromokod faqat «${PLAN_NAMES.pro}» tarifi uchun`), chat[0].text);
      assert.ok(labels().some((l) => l.endsWith(`: ${formatSom(sum)}`)) && labels().some((l) => l.endsWith(`: ${formatSom(start.price)}`)), labels().join(' | '));
      await press(new RegExp(`: ${formatSom(sum)}$`));
      assert.ok(chat[0].text.includes(`<s>${formatSom(pro.price)}</s> ${formatSom(sum)}`));
      assert.ok(chat[0].text.includes(`Promokod: ${c}`));
      assert.ok(!labels().some((l) => /Stars/.test(l)), labels().join(' | '));
      const url = (name: string) => buttons().find((b) => b.text === name).url as string;
      assert.equal(new URL(url('Click')).searchParams.get('amount'), String(sum));
      assert.ok(paymeParams(url('Payme')).includes(`a=${sum * 100}`));
      await press('Orqaga');
      assert.match(chat[0].text, /20% chegirma/);
      // Kod tegishli bo'lmagan tarif to'liq narxda sotilaveradi
      await press(new RegExp(`: ${formatSom(start.price)}$`));
      assert.equal(all('SELECT amount, promo_code FROM orders WHERE user_id = ? ORDER BY rowid DESC LIMIT 1', String(USER))[0].amount, start.price);
      // Promokodsiz Stars avvalgidek taklif qilinadi
      await say('/tariflar');
      await press(new RegExp(`: ${pro.priceFormatted}$`));
      assert.ok(labels().some((l) => /Stars: 250/.test(l)), labels().join(' | '));
    } finally { starsPrice(null); }
  });

  test("tugmadagi kod eskirgan bo'lsa, buyurtma ochilmaydi va sababi aytiladi", async () => {
    const c = code('percent', 20);
    await say(`/start promo_${c}`);
    updatePromoCode(row(c).id, { isActive: false });
    await press(new RegExp(`: ${formatSom(less(pro.price, 20))}$`));
    assert.deepEqual(alerts(), ['Promokod muddati tugagan.']);
    assert.equal(all('SELECT id FROM orders WHERE user_id = ?', String(USER)).length, 0);
  });

  test("urinishlar tugasa, kod so'ralmaydi; guruhda promokod ko'rsatilmaydi", async () => {
    for (let i = 0; i < PROMO_TRIES.user; i++) await say(`/promokod M30YOQ${i}`);
    const c = code('free_days', 7);
    await say(`/promokod ${c}`);
    assert.equal(chat.at(-1)!.text, PROMO_ERRORS.tries);
    USER++;
    chat = [];
    await say(`/promokod ${c}`, { id: -100900, type: 'supergroup', title: 'Guruh' });
    assert.match(chat[0].text, /shaxsiy chatda/);
  });
});
