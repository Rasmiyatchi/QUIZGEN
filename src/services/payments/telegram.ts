/**
 * M3 — Telegram invoice (Bot Payments). To'lov provayderi tokeni BotFather → Payments da olinadi.
 *
 * Oqim: sendInvoice → pre_checkout_query (server tekshiradi: buyurtma, egasi, valyuta, SUMMA TIYINDA) →
 * successful_payment (qayta tekshiruv + completeOrder). Buyurtma faqat server tomonidan "paid" bo'ladi.
 * Stars (XTR) ham shu tekshiruvdan o'tadi, summasi buyurtmaning stars_amount ustunida (stars.ts).
 */
import { env } from '../../lib/env.ts';
import { getOrder, completeOrder, recordPayment, type OrderRecord } from '../../lib/db.ts';
import { inTransaction } from '../../lib/entitlements.ts';
import { PRICING_PLANS } from '../../lib/plan-defaults.ts';
import { promoProblem } from '../../lib/promos.ts';

export function isTelegramPaymentsConfigured(): boolean {
  return Boolean(env.TELEGRAM_PAYMENT_TOKEN);
}

export interface PreCheckoutQuery {
  id: string;
  from: { id: number | string };
  currency: string;
  total_amount: number;
  invoice_payload: string;
}

export interface SuccessfulPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id?: string;
}

export function buildInvoice(order: OrderRecord) {
  const plan = PRICING_PLANS[order.plan];
  return {
    title: `QUIZGEN — ${plan?.name || order.plan}`,
    description: `${plan?.durationDays ?? ''} kunlik obuna`.trim(),
    payload: order.id,
    currency: 'UZS',
    // Telegram summani eng kichik birlikda (tiyin) kutadi: 1 so'm = 100 tiyin
    prices: [{ label: plan?.name || order.plan, amount: Math.round(order.amount * 100) }],
  };
}

export async function sendInvoice(botToken: string, chatId: number | string, orderId: string, requesterId: string): Promise<{ ok: boolean; message?: string }> {
  if (!isTelegramPaymentsConfigured()) return { ok: false, message: "Telegram to'lovlari sozlanmagan." };
  const order = getOrder(orderId);
  if (!order || order.user_id !== String(requesterId)) return { ok: false, message: 'Buyurtma topilmadi.' };
  if (order.status !== 'pending' && order.status !== 'pending_review') return { ok: false, message: "Buyurtma allaqachon yopilgan." };
  const promo = promoProblem(order);
  if (promo) return { ok: false, message: promo };
  const inv = buildInvoice(order);
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendInvoice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, provider_token: env.TELEGRAM_PAYMENT_TOKEN, start_parameter: 'pay', ...inv }),
  });
  const data: any = await res.json().catch(() => ({}));
  return data.ok ? { ok: true } : { ok: false, message: data.description || 'Invoice yuborilmadi.' };
}

/** Umumiy tekshiruv (pre_checkout va successful_payment uchun bir xil qoidalar). */
function validate(q: { from?: { id: number | string }; currency: string; total_amount: number; invoice_payload: string }, payerId: string | number) {
  const order = getOrder(String(q.invoice_payload));
  if (!order) return { ok: false as const, error: 'Buyurtma topilmadi' };
  if (order.user_id !== String(payerId)) return { ok: false as const, error: "Bu buyurtma sizniki emas" };
  if (order.status === 'cancelled' || order.status === 'refunded') return { ok: false as const, error: 'Buyurtma bekor qilingan' };
  const stars = q.currency === 'XTR' && Boolean(order.stars_amount);
  if (q.currency !== 'UZS' && !stars) return { ok: false as const, error: "Valyuta noto'g'ri" };
  if (!Number.isInteger(q.total_amount) || q.total_amount !== (stars ? order.stars_amount : Math.round(order.amount * 100))) return { ok: false as const, error: "Summa noto'g'ri" };
  return { ok: true as const, order };
}

/** answerPreCheckoutQuery uchun qaror. Allaqachon to'langan buyurtma uchun ikkinchi to'lov ruxsat etilmaydi. */
export function validatePreCheckout(q: PreCheckoutQuery): { ok: boolean; error?: string } {
  const v = validate(q, q.from.id);
  if (!v.ok) return v;
  if (v.order.status === 'completed') return { ok: false, error: "Buyurtma allaqachon to'langan" };
  const promo = promoProblem(v.order);
  return promo ? { ok: false, error: promo } : { ok: true };
}

export async function answerPreCheckout(botToken: string, q: PreCheckoutQuery) {
  const r = validatePreCheckout(q);
  await fetch(`https://api.telegram.org/bot${botToken}/answerPreCheckoutQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pre_checkout_query_id: q.id, ok: r.ok, ...(r.ok ? {} : { error_message: r.error }) }),
  }).catch(() => {});
  return r;
}

/** message.successful_payment: server qayta tekshiradi va buyurtmani yopadi (idempotent). */
export function handleSuccessfulPayment(payerId: number | string, sp: SuccessfulPayment): { success: boolean; order?: OrderRecord; message?: string; already?: boolean } {
  const v = validate(sp, payerId);
  if (!v.ok) return { success: false, message: v.error };
  if (v.order.status === 'completed') return { success: true, already: true, order: v.order };
  return inTransaction(() => {
    recordPayment({
      orderId: v.order.id, userId: v.order.user_id, provider: 'telegram',
      providerTxId: sp.telegram_payment_charge_id, amountTiyin: sp.total_amount, status: 'paid',
      raw: { provider_payment_charge_id: sp.provider_payment_charge_id, currency: sp.currency },
    });
    const r = completeOrder(v.order.id, sp.currency === 'XTR' ? 'stars' : 'telegram');
    return r.success ? { success: true, order: r.order } : { success: false, message: r.message };
  });
}
