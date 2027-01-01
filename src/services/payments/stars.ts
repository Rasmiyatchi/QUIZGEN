/**
 * v5/F8.4 — Telegram Stars (XTR). https://core.telegram.org/bots/payments-stars
 *
 * Oqim: buyurtma → createInvoiceLink → Mini App'da openInvoice → pre_checkout_query → successful_payment → completeOrder.
 * Tekshiruv va yakunlash telegram.ts dagi bilan bitta. Narx plans.stars_price ustunida: bo'sh bo'lsa (E3 hal bo'lmagan) usul ko'rinmaydi.
 * Stars soni buyurtmada alohida turadi (stars_amount): orders.amount doim so'mda, aks holda boshqa usulda arzonga to'lab ketish mumkin edi.
 */
import { env } from '../../lib/env.ts';
import { cancelUserSubscription, getDatabase, getOrder, markOrderRefunded, markPayment, setOrderStars, type OrderRecord } from '../../lib/db.ts';
import { inTransaction } from '../../lib/entitlements.ts';
import { PRICING_PLANS } from '../../lib/plan-defaults.ts';
import { isStarsEnabled } from '../../lib/settings.ts';

/** null — Stars o'chiq yoki bu tarifga Stars narxi qo'yilmagan */
export function starsPrice(plan: OrderRecord['plan']): number | null {
  const p = PRICING_PLANS[plan];
  return env.TELEGRAM_BOT_TOKEN && p?.isActive && p.starsPrice && isStarsEnabled() ? p.starsPrice : null;
}

/** Tarif bo'yicha Stars narxlari; hech biri sotilmasa null */
export function starsPrices(): Partial<Record<OrderRecord['plan'], number>> | null {
  const list = (Object.keys(PRICING_PLANS) as OrderRecord['plan'][]).flatMap((id) => { const n = starsPrice(id); return n ? [[id, n] as const] : []; });
  return list.length ? Object.fromEntries(list) : null;
}

async function call(method: string, body: object): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data: any = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

/** To'lov havolasi. Narx buyurtmaga yoziladi: keyin o'zgarsa ham shu havoladagi summa amal qiladi. */
export async function createStarsLink(order: OrderRecord): Promise<string> {
  const stars = starsPrice(order.plan);
  if (!stars) throw new Error("Bu tarif Stars bilan sotilmaydi.");
  // Stars narxi alohida maydonda, chegirma unga qo'llanmaydi: chegirmali buyurtmani to'liq narxda sotib qo'ymaymiz
  if (order.promo_code) throw new Error("Promokod Stars to'loviga qo'llanmaydi.");
  const { name, durationDays } = PRICING_PLANS[order.plan];
  setOrderStars(order.id, stars);
  return call('createInvoiceLink', {
    title: name.slice(0, 32),
    description: `QUIZGEN, ${durationDays} kunlik tarif`,
    payload: order.id,
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: name, amount: stars }],
  });
}

/** Stars'ni qaytaradi va tarifni yopadi: admin panel yoki botda /refund <buyurtma raqami> */
export async function refundStars(orderId: string, actorId: string): Promise<{ ok: boolean; message: string }> {
  const order = getOrder(orderId);
  const paid = getDatabase().prepare("SELECT provider_tx_id AS id FROM payments WHERE order_id = ? AND provider = 'telegram' AND status = 'paid'").get(orderId) as any;
  if (!order || order.payment_method !== 'stars' || !paid) return { ok: false, message: "Stars bilan to'langan bunday buyurtma yo'q." };
  if (order.status !== 'completed') return { ok: false, message: 'Bu buyurtma puli allaqachon qaytarilgan.' };
  try {
    await call('refundStarPayment', { user_id: Number(order.user_id), telegram_payment_charge_id: paid.id });
  } catch (e: any) {
    // Oldingi urinishda Telegram qaytargan, lekin javobi yetib kelmagan
    if (!/CHARGE_ALREADY_REFUNDED/i.test(e.message)) return { ok: false, message: `Telegram qaytarmadi: ${e.message}` };
  }
  inTransaction(() => {
    markPayment('telegram', paid.id, 'refunded');
    if (markOrderRefunded(order.id)) cancelUserSubscription(order.user_id, `Stars qaytarildi (${actorId})`);
  });
  return { ok: true, message: `${order.stars_amount} Stars qaytarildi, tarif yopildi.` };
}
