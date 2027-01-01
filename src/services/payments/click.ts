/**
 * M3 — Click Shop API (Prepare / Complete), MD5 imzo.
 *
 * Xavfsizlik tartibi: HAR QANDAY so'rovda avval imzo tekshiriladi (imzosiz so'rov holatni o'zgartira olmaydi),
 * keyin service_id, buyurtma, summa. Complete faqat oldin Prepare qilingan tranzaksiya uchun ishlaydi.
 * Buyurtma FAQAT shu webhook (server) orqali "to'langan" bo'ladi.
 */
import crypto from 'crypto';
import {
  getOrder,
  completeOrder,
  saveClickTransaction,
  getClickTransaction,
  updateClickTransaction,
  recordPayment,
  markPayment,
} from '../../lib/db.ts';
import { inTransaction } from '../../lib/entitlements.ts';
import { promoProblem } from '../../lib/promos.ts';

export const CLICK_ERRORS = {
  SUCCESS: 0,
  SIGN_CHECK_FAILED: -1,
  INCORRECT_AMOUNT: -2,
  ACTION_NOT_FOUND: -3,
  ALREADY_PAID: -4,
  ORDER_NOT_FOUND: -5,
  TRANSACTION_NOT_FOUND: -6,
  UPDATE_FAILED: -7,
  ERROR_IN_REQUEST: -8,
  TRANSACTION_CANCELLED: -9,
};

export interface ClickRequestBody {
  click_trans_id: string | number;
  service_id: string | number;
  click_paydoc_id?: string | number;
  merchant_trans_id: string;
  merchant_prepare_id?: string | number;
  amount: number | string;
  action: number | string;
  error: number | string;
  error_note?: string;
  sign_time: string;
  sign_string: string;
}

export interface ClickResponse {
  click_trans_id: string | number;
  merchant_trans_id: string;
  merchant_prepare_id?: string | number;
  merchant_confirm_id?: string | number;
  error: number;
  error_note: string;
}

function md5(s: string): string {
  return crypto.createHash('md5').update(s).digest('hex');
}

function safeEqHex(a: string, b: string): boolean {
  const ba = Buffer.from(String(a || '').toLowerCase());
  const bb = Buffer.from(String(b || '').toLowerCase());
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Click MD5 imzosi:
 *  Prepare : md5(click_trans_id + service_id + SECRET + merchant_trans_id + amount + action + sign_time)
 *  Complete: md5(click_trans_id + service_id + SECRET + merchant_trans_id + merchant_prepare_id + amount + action + sign_time)
 */
export function verifyClickSignature(body: ClickRequestBody, secretKey: string): boolean {
  if (!secretKey || !body) return false;
  const { click_trans_id, service_id, merchant_trans_id, merchant_prepare_id, amount, action, sign_time, sign_string } = body;
  const isComplete = Number(action) === 1;
  const raw =
    `${click_trans_id}${service_id}${secretKey}${merchant_trans_id}` +
    `${isComplete ? (merchant_prepare_id ?? '') : ''}${amount}${action}${sign_time}`;
  return safeEqHex(md5(raw), String(sign_string));
}

function fail(body: ClickRequestBody, error: number, note: string, extra: Partial<ClickResponse> = {}): ClickResponse {
  return { click_trans_id: body?.click_trans_id, merchant_trans_id: body?.merchant_trans_id, ...extra, error, error_note: note };
}

function precheck(body: ClickRequestBody, secretKey: string, expectedServiceId?: string, expectedAction?: number) {
  if (!body || body.click_trans_id === undefined || !body.merchant_trans_id || body.amount === undefined || body.sign_time === undefined) {
    return fail(body, CLICK_ERRORS.ERROR_IN_REQUEST, "So'rovda xatolik (majburiy maydon yo'q)");
  }
  if (!verifyClickSignature(body, secretKey)) return fail(body, CLICK_ERRORS.SIGN_CHECK_FAILED, 'Imzo mos kelmadi (SIGN CHECK FAILED)');
  if (expectedAction !== undefined && Number(body.action) !== expectedAction) return fail(body, CLICK_ERRORS.ACTION_NOT_FOUND, "Noma'lum amal (action)");
  if (expectedServiceId && String(body.service_id) !== String(expectedServiceId)) return fail(body, CLICK_ERRORS.ERROR_IN_REQUEST, 'service_id mos kelmadi');
  return null;
}

/** Prepare (action = 0) */
export function handleClickPrepare(body: ClickRequestBody, secretKey: string, expectedServiceId?: string): ClickResponse {
  const bad = precheck(body, secretKey, expectedServiceId, 0);
  if (bad) return bad;

  const clickTransId = String(body.click_trans_id);
  const order = getOrder(body.merchant_trans_id);
  if (!order) return fail(body, CLICK_ERRORS.ORDER_NOT_FOUND, 'Buyurtma topilmadi');

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || Math.abs(Number(order.amount) - amount) > 0.001) {
    return fail(body, CLICK_ERRORS.INCORRECT_AMOUNT, "Summa noto'g'ri");
  }

  // Takroriy Prepare (Click qayta yuborishi mumkin) — idempotent
  const existing = getClickTransaction(clickTransId);
  if (existing) {
    if (existing.status === 'cancelled') return fail(body, CLICK_ERRORS.TRANSACTION_CANCELLED, 'Tranzaksiya bekor qilingan');
    if (existing.status === 'complete') return fail(body, CLICK_ERRORS.ALREADY_PAID, "Allaqachon to'langan");
    return { click_trans_id: body.click_trans_id, merchant_trans_id: body.merchant_trans_id, merchant_prepare_id: clickTransId, error: 0, error_note: 'Success' };
  }

  if (order.status === 'completed') return fail(body, CLICK_ERRORS.ALREADY_PAID, "Buyurtma allaqachon to'langan");
  if (order.status === 'cancelled' || order.status === 'refunded') return fail(body, CLICK_ERRORS.TRANSACTION_CANCELLED, 'Buyurtma bekor qilingan');
  // Pul yechilishidan oldin: shu kod boshqa buyurtmada ishlatilgan bo'lsa, arzon narx endi amal qilmaydi
  const promo = promoProblem(order);
  if (promo) return fail(body, CLICK_ERRORS.TRANSACTION_CANCELLED, promo);

  saveClickTransaction({
    click_trans_id: clickTransId,
    service_id: Number(body.service_id),
    click_paydoc_id: body.click_paydoc_id ? String(body.click_paydoc_id) : undefined,
    merchant_trans_id: body.merchant_trans_id,
    amount,
    action: 0,
    error: 0,
    sign_time: body.sign_time,
    status: 'prepare',
  });
  recordPayment({ orderId: order.id, userId: order.user_id, provider: 'click', providerTxId: clickTransId, amountTiyin: Math.round(amount * 100), status: 'created' });

  return { click_trans_id: body.click_trans_id, merchant_trans_id: body.merchant_trans_id, merchant_prepare_id: clickTransId, error: 0, error_note: 'Success' };
}

/** Complete (action = 1) */
export function handleClickComplete(body: ClickRequestBody, secretKey: string, expectedServiceId?: string): ClickResponse {
  const bad = precheck(body, secretKey, expectedServiceId, 1);
  if (bad) return bad;

  const clickTransId = String(body.click_trans_id);
  const tx = getClickTransaction(clickTransId);
  if (!tx) return fail(body, CLICK_ERRORS.TRANSACTION_NOT_FOUND, 'Tranzaksiya topilmadi (Prepare bajarilmagan)');
  if (String(body.merchant_prepare_id ?? '') !== clickTransId) return fail(body, CLICK_ERRORS.TRANSACTION_NOT_FOUND, 'merchant_prepare_id mos kelmadi');
  if (tx.merchant_trans_id !== body.merchant_trans_id) return fail(body, CLICK_ERRORS.ORDER_NOT_FOUND, 'Buyurtma mos kelmadi');

  const order = getOrder(body.merchant_trans_id);
  if (!order) return fail(body, CLICK_ERRORS.ORDER_NOT_FOUND, 'Buyurtma topilmadi');

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || Math.abs(Number(order.amount) - amount) > 0.001 || Math.abs(Number(tx.amount) - amount) > 0.001) {
    return fail(body, CLICK_ERRORS.INCORRECT_AMOUNT, "Summa noto'g'ri");
  }

  // Click o'zi xato bilan bekor qilmoqda (to'lov o'tmadi)
  if (Number(body.error) < 0) {
    if (tx.status !== 'complete') {
      updateClickTransaction(clickTransId, { status: 'cancelled', error: Number(body.error), error_note: body.error_note ?? null } as any);
      markPayment('click', clickTransId, 'cancelled');
    }
    return fail(body, CLICK_ERRORS.TRANSACTION_CANCELLED, body.error_note || 'Tranzaksiya bekor qilindi');
  }

  if (tx.status === 'cancelled') return fail(body, CLICK_ERRORS.TRANSACTION_CANCELLED, 'Tranzaksiya bekor qilingan');
  if (tx.status === 'complete' || order.status === 'completed') {
    // Idempotent: Click qayta yuborsa — muvaffaqiyat, obuna QAYTA uzaytirilmaydi
    return { click_trans_id: body.click_trans_id, merchant_trans_id: body.merchant_trans_id, merchant_confirm_id: clickTransId, error: CLICK_ERRORS.ALREADY_PAID, error_note: "Allaqachon to'langan" };
  }

  const done = inTransaction(() => {
    const r = completeOrder(order.id, 'click');
    if (r.success) {
      updateClickTransaction(clickTransId, { status: 'complete', action: 1, error: 0 });
      markPayment('click', clickTransId, 'paid');
    }
    return r;
  });
  if (!done.success) return fail(body, CLICK_ERRORS.UPDATE_FAILED, done.message || 'Buyurtmani yangilab bo\'lmadi');

  return { click_trans_id: body.click_trans_id, merchant_trans_id: body.merchant_trans_id, merchant_confirm_id: clickTransId, error: 0, error_note: 'Success' };
}

/** Click to'lov havolasi */
export function generateClickPaymentUrl(options: {
  serviceId: string | number;
  merchantId: string | number;
  amount: number;
  orderId: string;
  returnUrl?: string;
}): string {
  const { serviceId, merchantId, amount, orderId, returnUrl } = options;
  const url = new URL('https://my.click.uz/services/pay');
  url.searchParams.set('service_id', String(serviceId));
  url.searchParams.set('merchant_id', String(merchantId));
  url.searchParams.set('amount', String(amount));
  url.searchParams.set('transaction_param', orderId);
  if (returnUrl) url.searchParams.set('return_url', returnUrl);
  return url.toString();
}
