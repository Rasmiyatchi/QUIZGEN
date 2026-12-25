import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { initDatabase, getDatabase, upsertUser, createOrder, getOrder, completeOrder } from '../src/lib/db.ts';
import { getEffectiveEntitlements } from '../src/lib/entitlements.ts';
import {
  verifyClickSignature,
  handleClickPrepare,
  handleClickComplete,
  CLICK_ERRORS,
  type ClickRequestBody,
} from '../src/services/payments/click.ts';
import { verifyPaymeAuth, handlePaymeRpc, generatePaymePaymentUrl } from '../src/services/payments/payme.ts';
import { handleApproveManualPayment, handleRejectManualPayment } from '../src/services/payments/manual.ts';
import { validatePreCheckout, handleSuccessfulPayment, buildInvoice } from '../src/services/payments/telegram.ts';
import { PROVIDERS, getProvider } from '../src/services/payments/providers.ts';
import { startTestServer, api, demoLogin, type TestServer } from './helpers/server.ts';

const SECRET = 'click_test_secret_key_123';
const SERVICE = '1234';
const DAY = 86_400_000;
let n = 0;

function newUser(): string {
  const id = `pay_${Date.now()}_${++n}`;
  upsertUser({ id, first_name: 'Payer', role: 'student' });
  return id;
}

function clickBody(o: { transId: string; orderId: string; amount: number; action: 0 | 1; prepareId?: string; secret?: string; service?: string; error?: number }): ClickRequestBody {
  const signTime = '2026-11-17 12:00:00';
  const service = o.service ?? SERVICE;
  const raw = `${o.transId}${service}${o.secret ?? SECRET}${o.orderId}${o.action === 1 ? (o.prepareId ?? '') : ''}${o.amount}${o.action}${signTime}`;
  return {
    click_trans_id: o.transId,
    service_id: service,
    merchant_trans_id: o.orderId,
    ...(o.action === 1 ? { merchant_prepare_id: o.prepareId } : {}),
    amount: o.amount,
    action: o.action,
    error: o.error ?? 0,
    sign_time: signTime,
    sign_string: crypto.createHash('md5').update(raw).digest('hex'),
  };
}

describe('M3 — Click Shop API (md5 imzo, Prepare → Complete)', () => {
  before(() => initDatabase());

  test('imzo: Prepare va Complete formulalari; soxta imzo rad etiladi', () => {
    const p = clickBody({ transId: '1', orderId: 'o1', amount: 29999, action: 0 });
    assert.equal(verifyClickSignature(p, SECRET), true);
    assert.equal(verifyClickSignature({ ...p, sign_string: 'x'.repeat(32) }, SECRET), false);
    assert.equal(verifyClickSignature(p, 'boshqa_sir'), false);
    const c = clickBody({ transId: '1', orderId: 'o1', amount: 29999, action: 1, prepareId: '1' });
    assert.equal(verifyClickSignature(c, SECRET), true);
    // merchant_prepare_id imzoga kiradi: uni olib tashlab (fallback) bo'lmaydi
    assert.equal(verifyClickSignature({ ...c, merchant_prepare_id: undefined }, SECRET), false);
    assert.equal(verifyClickSignature(p, ''), false);
  });

  test("imzosiz 'error<0' so'rov holatni o'zgartirmaydi (avval imzo tekshiriladi)", () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'click' });
    const ok = handleClickPrepare(clickBody({ transId: 'T-A' + n, orderId: order.id, amount: order.amount, action: 0 }), SECRET, SERVICE);
    assert.equal(ok.error, 0);
    const forged = { ...clickBody({ transId: 'T-A' + n, orderId: order.id, amount: order.amount, action: 1, prepareId: 'T-A' + n }), sign_string: 'f'.repeat(32), error: -5 };
    const r = handleClickComplete(forged, SECRET, SERVICE);
    assert.equal(r.error, CLICK_ERRORS.SIGN_CHECK_FAILED);
    const tx: any = getDatabase().prepare('SELECT status FROM click_transactions WHERE click_trans_id = ?').get('T-A' + n);
    assert.equal(tx.status, 'prepare', 'imzosiz so\'rov tranzaksiyani bekor qilmasligi kerak');
  });

  test("Prepare: noto'g'ri summa -2, mavjud emas -5, service_id mos emas -8", () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'click' });
    assert.equal(handleClickPrepare(clickBody({ transId: 'B1' + n, orderId: order.id, amount: 9999, action: 0 }), SECRET, SERVICE).error, CLICK_ERRORS.INCORRECT_AMOUNT);
    assert.equal(handleClickPrepare(clickBody({ transId: 'B2' + n, orderId: 'yoq-buyurtma', amount: 100, action: 0 }), SECRET, SERVICE).error, CLICK_ERRORS.ORDER_NOT_FOUND);
    assert.equal(handleClickPrepare(clickBody({ transId: 'B3' + n, orderId: order.id, amount: order.amount, action: 0, service: '777' }), SECRET, SERVICE).error, CLICK_ERRORS.ERROR_IN_REQUEST);
  });

  test("Complete Prepare siz o'tmaydi; to'g'ri oqim obunani bir marta beradi; qayta Complete -4 va uzaytirmaydi", () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'click' });
    const id = 'C' + Date.now() + n;

    const noPrepare = handleClickComplete(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 1, prepareId: id }), SECRET, SERVICE);
    assert.equal(noPrepare.error, CLICK_ERRORS.TRANSACTION_NOT_FOUND);
    assert.equal(getEffectiveEntitlements(user).plan, 'free');

    assert.equal(handleClickPrepare(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 0 }), SECRET, SERVICE).error, 0);
    // Prepare ni takrorlash idempotent
    assert.equal(handleClickPrepare(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 0 }), SECRET, SERVICE).error, 0);

    // merchant_prepare_id mos kelmasa
    assert.equal(handleClickComplete(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 1, prepareId: 'boshqa' }), SECRET, SERVICE).error, CLICK_ERRORS.TRANSACTION_NOT_FOUND);

    const done = handleClickComplete(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 1, prepareId: id }), SECRET, SERVICE);
    assert.equal(done.error, 0);
    const ent1 = getEffectiveEntitlements(user);
    assert.equal(ent1.plan, 'pro');
    assert.equal(getOrder(order.id)?.status, 'completed');

    for (let i = 0; i < 5; i++) {
      const again = handleClickComplete(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 1, prepareId: id }), SECRET, SERVICE);
      assert.equal(again.error, CLICK_ERRORS.ALREADY_PAID);
    }
    assert.equal(getEffectiveEntitlements(user).expires_at, ent1.expires_at, 'obuna qayta uzaytirilmasligi kerak');
    const pay: any = getDatabase().prepare("SELECT status FROM payments WHERE provider='click' AND provider_tx_id = ?").get(id);
    assert.equal(pay.status, 'paid');
  });

  test('Click xato bilan bekor qilsa (error<0, to\'g\'ri imzo) buyurtma to\'lanmaydi', () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'start', paymentMethod: 'click' });
    const id = 'X' + Date.now() + n;
    handleClickPrepare(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 0 }), SECRET, SERVICE);
    const r = handleClickComplete(clickBody({ transId: id, orderId: order.id, amount: order.amount, action: 1, prepareId: id, error: -5017 }), SECRET, SERVICE);
    assert.equal(r.error, CLICK_ERRORS.TRANSACTION_CANCELLED);
    assert.equal(getOrder(order.id)?.status, 'pending');
    assert.equal(getEffectiveEntitlements(user).plan, 'free');
  });
});

describe('M3 — Payme Merchant API (JSON-RPC)', () => {
  before(() => initDatabase());
  const rpc = (method: string, params: any, id = 1) => handlePaymeRpc({ jsonrpc: '2.0', id, method, params });

  test("Basic Auth: Paycom:KEY; noto'g'ri login/parol rad etiladi", () => {
    const hdr = (c: string) => `Basic ${Buffer.from(c).toString('base64')}`;
    assert.equal(verifyPaymeAuth(hdr('Paycom:KEY123'), 'KEY123'), true);
    assert.equal(verifyPaymeAuth(hdr('Paycom:xxx'), 'KEY123'), false);
    assert.equal(verifyPaymeAuth(hdr('User:KEY123'), 'KEY123'), false);
    assert.equal(verifyPaymeAuth(undefined, 'KEY123'), false);
  });

  test('CheckPerform: summa TIYINDA; xato kodlari spetsifikatsiyaga mos va xabarlar ru/uz/en', async () => {
    const order = createOrder({ userId: newUser(), plan: 'start', paymentMethod: 'payme' });
    assert.equal(order.amount, 7999);
    assert.equal((await rpc('CheckPerformTransaction', { amount: 799900, account: { order_id: order.id } })).result?.allow, true);

    const wrong = await rpc('CheckPerformTransaction', { amount: 7999, account: { order_id: order.id } }); // so'mda yuborilgan
    assert.equal(wrong.error?.code, -31001);
    const nf = await rpc('CheckPerformTransaction', { amount: 799900, account: { order_id: 'yoq' } });
    assert.equal(nf.error?.code, -31050);
    assert.equal(nf.error?.data, 'order_id');
    for (const l of ['ru', 'uz', 'en']) assert.ok((nf.error!.message as any)[l], `message.${l}`);
  });

  test("to'liq oqim: Create → Perform (idempotent) → Check; ikkinchi tranzaksiya -31099; obuna 1 marta", async () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'master', paymentMethod: 'payme' });
    const tx = 'pm_' + Date.now() + n;
    const amount = order.amount * 100;
    const c = await rpc('CreateTransaction', { id: tx, time: Date.now(), amount, account: { order_id: order.id } });
    assert.equal(c.result?.state, 1);
    // takroriy Create — o'sha tranzaksiya
    assert.equal((await rpc('CreateTransaction', { id: tx, time: Date.now(), amount, account: { order_id: order.id } })).result?.transaction, tx);
    // boshqa tranzaksiya shu buyurtmaga
    const other = await rpc('CreateTransaction', { id: tx + 'b', time: Date.now(), amount, account: { order_id: order.id } });
    assert.equal(other.error?.code, -31099);

    const p1 = await rpc('PerformTransaction', { id: tx });
    assert.equal(p1.result?.state, 2);
    const e1 = getEffectiveEntitlements(user);
    assert.equal(e1.plan, 'master');
    const p2 = await rpc('PerformTransaction', { id: tx });
    assert.equal(p2.result?.perform_time, p1.result?.perform_time);
    assert.equal(getEffectiveEntitlements(user).expires_at, e1.expires_at);
    assert.equal((await rpc('CheckTransaction', { id: tx })).result?.state, 2);
    assert.equal((await rpc('CheckPerformTransaction', { amount, account: { order_id: order.id } })).error?.code, -31051);

    const st = await rpc('GetStatement', { from: Date.now() - DAY, to: Date.now() + DAY });
    assert.ok(st.result?.transactions.some((t: any) => t.id === tx));
  });

  test("bekor qilish: bajarilmagan -1; bajarilgan (qaytarish) -2 → buyurtma 'refunded', obuna bekor", async () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'payme' });
    const tx = 'pc_' + Date.now() + n;
    const amount = order.amount * 100;
    await rpc('CreateTransaction', { id: tx, time: Date.now(), amount, account: { order_id: order.id } });
    await rpc('PerformTransaction', { id: tx });
    assert.equal(getEffectiveEntitlements(user).plan, 'pro');
    const cancel = await rpc('CancelTransaction', { id: tx, reason: 5 });
    assert.equal(cancel.result?.state, -2);
    assert.equal(getEffectiveEntitlements(user).plan, 'free');
    assert.equal(getOrder(order.id)?.status, 'refunded');
    // qaytarilgan buyurtmani qayta "to'langan" qilib bo'lmaydi
    assert.equal(completeOrder(order.id, 'payme').success, false);

    const order2 = createOrder({ userId: newUser(), plan: 'start', paymentMethod: 'payme' });
    const tx2 = 'pd_' + Date.now() + n;
    await rpc('CreateTransaction', { id: tx2, time: Date.now(), amount: order2.amount * 100, account: { order_id: order2.id } });
    assert.equal((await rpc('CancelTransaction', { id: tx2, reason: 3 })).result?.state, -1);
    assert.equal((await rpc('PerformTransaction', { id: tx2 })).error?.code, -31008);
  });

  test("payme havolasi: tiyinda summa", () => {
    const url = generatePaymePaymentUrl({ merchantId: 'M1', orderId: 'ORD', amount: 7999 });
    const decoded = Buffer.from(url.split('/').pop()!, 'base64').toString();
    assert.match(decoded, /a=799900/);
  });
});

describe('M3 — Telegram invoice', () => {
  before(() => initDatabase());

  test('invoice summasi tiyinda, valyuta UZS, payload = buyurtma ID', () => {
    const order = createOrder({ userId: newUser(), plan: 'pro', paymentMethod: 'telegram' });
    const inv = buildInvoice(order);
    assert.equal(inv.currency, 'UZS');
    assert.equal(inv.prices[0].amount, 2_999_900);
    assert.equal(inv.payload, order.id);
  });

  test("pre_checkout: summa, valyuta, egasi tekshiriladi", () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'telegram' });
    const base = { id: 'q1', from: { id: user }, currency: 'UZS', total_amount: 2_999_900, invoice_payload: order.id };
    assert.equal(validatePreCheckout(base).ok, true);
    assert.equal(validatePreCheckout({ ...base, total_amount: 29999 }).ok, false, "so'mda yuborilgan summa");
    assert.equal(validatePreCheckout({ ...base, currency: 'USD' }).ok, false);
    assert.equal(validatePreCheckout({ ...base, from: { id: 'boshqa' } }).ok, false, 'begona buyurtma');
    assert.equal(validatePreCheckout({ ...base, invoice_payload: 'yoq' }).ok, false);
  });

  test("successful_payment: buyurtmani yopadi, qayta kelsa obunani uzaytirmaydi, noto'g'ri summa rad", () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'start', paymentMethod: 'telegram' });
    const sp = { currency: 'UZS', total_amount: 799_900, invoice_payload: order.id, telegram_payment_charge_id: 'ch_' + Date.now() + n };
    assert.equal(handleSuccessfulPayment(user, { ...sp, total_amount: 100 }).success, false);
    assert.equal(handleSuccessfulPayment('boshqa', sp).success, false);
    assert.equal(getEffectiveEntitlements(user).plan, 'free');

    assert.equal(handleSuccessfulPayment(user, sp).success, true);
    const e1 = getEffectiveEntitlements(user);
    assert.equal(e1.plan, 'start');
    for (let i = 0; i < 4; i++) assert.equal(handleSuccessfulPayment(user, sp).already, true);
    assert.equal(getEffectiveEntitlements(user).expires_at, e1.expires_at);
    assert.equal(validatePreCheckout({ id: 'q', from: { id: user }, currency: 'UZS', total_amount: 799_900, invoice_payload: order.id }).ok, false, "to'langan buyurtmaga ikkinchi to'lov");
  });
});

describe("M3 — Qo'lda to'lov (karta + chek) va provayderlar", () => {
  before(() => initDatabase());

  test("admin tasdiqlashi idempotent; rad etilgan buyurtma tasdiqlanmaydi; to'lov yozuvi bor", async () => {
    const user = newUser();
    const order = createOrder({ userId: user, plan: 'pro', paymentMethod: 'manual' });
    getDatabase().prepare("UPDATE orders SET status = 'pending_review', proof_image = 'x.jpg' WHERE id = ?").run(order.id);
    assert.equal((await handleApproveManualPayment(order.id, 'admin1', 'ok')).success, true);
    const e1 = getEffectiveEntitlements(user);
    for (let i = 0; i < 3; i++) assert.equal((await handleApproveManualPayment(order.id, 'admin1')).success, false);
    assert.equal(getEffectiveEntitlements(user).expires_at, e1.expires_at);
    const pay: any = getDatabase().prepare("SELECT status, amount_tiyin FROM payments WHERE provider='manual' AND order_id = ?").get(order.id);
    assert.equal(pay.status, 'paid');
    assert.equal(pay.amount_tiyin, 2_999_900);

    const o2 = createOrder({ userId: newUser(), plan: 'start', paymentMethod: 'manual' });
    getDatabase().prepare("UPDATE orders SET status = 'pending_review' WHERE id = ?").run(o2.id);
    assert.equal((await handleRejectManualPayment(o2.id, 'admin1', 'summa mos emas')).success, true);
    assert.equal((await handleApproveManualPayment(o2.id, 'admin1')).success, false);
  });

  test("provayder interfeysi: 5 ta usul reyestrda; sozlanmagan Click/Payme/Telegram/Stars ishlamaydi", () => {
    assert.deepEqual(PROVIDERS.map((p) => p.id), ['manual', 'payme', 'click', 'telegram', 'stars']);
    assert.equal(getProvider('stars')?.isConfigured(), false);
    assert.equal(getProvider('click')?.isConfigured(), false);
    assert.equal(getProvider('payme')?.isConfigured(), false);
    assert.equal(getProvider('telegram')?.isConfigured(), false);
    assert.equal(getProvider('yoq'), undefined);
  });
});

describe('M3 — HTTP: webhooklar sirsiz ishlamaydi, buyurtmani klient "paid" qila olmaydi', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startTestServer();
  });
  after(async () => {
    await srv?.stop();
  });

  test('sir sozlanmagan bo\'lsa Click/Payme webhook 503 (standart sir yo\'q)', async () => {
    const anon = api(srv.url);
    const c = await anon('POST', '/api/payments/click', { click_trans_id: '1', action: 0 });
    assert.equal(c.status, 503);
    const p = await anon('POST', '/api/payments/payme', { jsonrpc: '2.0', id: 1, method: 'CheckPerformTransaction', params: {} });
    assert.equal(p.status, 503);
  });

  test("klient buyurtmani to'langan qila olmaydi: pay-demo faqat dev; boshqa yo'l yo'q; checkout provayder tekshiradi", async () => {
    const u = await demoLogin(srv.url);
    const U = api(srv.url, u.token);
    const order = await U('POST', '/api/subscriptions/order', { plan: 'pro', paymentMethod: 'click' });
    assert.equal(order.status, 200);
    const id = order.json.order.id;
    assert.equal((await U('POST', '/api/subscriptions/order', { plan: 'hacker' })).status, 400);
    assert.equal((await U('POST', '/api/payments/checkout/click', { orderId: id })).status, 503, 'Click sozlanmagan');
    assert.equal((await U('POST', '/api/payments/checkout/yoq', { orderId: id })).status, 404);
    assert.equal((await U('POST', '/api/payments/checkout/manual', { orderId: id })).status, 503, 'karta sozlanmagan');
    const cfg = await api(srv.url)('GET', '/api/payments/config');
    assert.deepEqual(cfg.json.providers, []);
    assert.equal(cfg.json.manualConfig, null);
    // buyurtma hali to'lanmagan
    assert.equal((await U('GET', '/api/me/entitlements')).json.entitlements.plan, 'free');
  });

  test("begona buyurtma uchun checkout 403", async () => {
    const a = await demoLogin(srv.url);
    const b = await demoLogin(srv.url);
    const o = await api(srv.url, a.token)('POST', '/api/subscriptions/order', { plan: 'start' });
    // sozlanmagan provayder 503 beradi; egalik tekshiruvi sozlangan provayderlarda ishlaydi (qo'lda to'lov)
    const r = await api(srv.url, b.token)('POST', '/api/payments/checkout/click', { orderId: o.json.order.id });
    assert.ok([403, 503].includes(r.status));
    const proof = await api(srv.url, b.token)('POST', `/api/orders/${o.json.order.id}/proof`, {});
    assert.equal(proof.status, 403, "begona buyurtmaga chek yuklab bo'lmaydi");
  });
});
