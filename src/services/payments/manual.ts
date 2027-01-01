/**
 * M3 — Qo'lda to'lov (Karta orqali o'tkazma va chek yuklash). Karta admin panelda kiritiladi (settings.ts).
 * Chek saytdan ham, botga rasm bo'lib ham keladi. Tarif faqat admin tasdiqlagach ochiladi.
 */
import { 
  getOrder, 
  getUser, 
  approveManualOrder, 
  rejectManualOrder, 
  submitOrderProof,
  ordersWithSameProof,
  recordPayment,
  markPayment,
  markOrderRefunded,
  cancelUserSubscription,
  addAuditLog,
  type OrderRecord
} from '../../lib/db.ts';
import { inTransaction } from '../../lib/entitlements.ts';
import { env } from '../../lib/env.ts';
import { promoTaken } from '../../lib/promos.ts';
import { paymentCard, type PaymentCard } from '../../lib/settings.ts';
import { checkFileMagicBytes, escapeHtml } from '../../lib/security.ts';
import { PRICING_PLANS } from '../../lib/entitlements.ts';
import { formatSom } from '../../lib/plan-defaults.ts';
import { PROOF_EXTENSIONS, proofFilePath, proofHash, saveProof } from '../../lib/proofs.ts';
import { keyboardRows, siteButton } from '../../bot/buttons.ts';
import { sendTelegramMessage, sendTelegramPhoto } from '../telegram-bot.ts';

/** Xaridorga ko'rinadigan karta. Raqam bo'sh bo'lsa (kiritilmagan yoki admin o'chirgan), usul hech qayerda chiqmaydi. */
export const MANUAL_PAYMENT_CONFIG = {
  get cardNumber() {
    const card = paymentCard();
    return card.enabled ? card.number : '';
  },
  get cardHolder() {
    return paymentCard().holder;
  },
  get bankName() {
    return paymentCard().bank;
  }
};

/** Chek keldi (sayt yoki bot): rasm tekshiriladi, buyurtma ko'rikka o'tadi, adminlarga xabar ketadi. Buyurtma egasini chaqiruvchi tekshiradi. */
export function receiveProof(
  order: OrderRecord,
  file: Buffer,
  extension: string,
  opts: { botToken: string; appUrl: string }
): { ok: true } | { ok: false; status: number; message: string } {
  const ext = extension.toLowerCase();
  if (!PROOF_EXTENSIONS.includes(ext)) return { ok: false, status: 400, message: 'Faqat rasm fayllar (.jpg, .png, .webp) qabul qilinadi.' };
  if (!checkFileMagicBytes(file, ext)) return { ok: false, status: 400, message: 'Rasm formati mos kelmadi.' };
  if (promoTaken(order)) return { ok: false, status: 409, message: "Bu promokodni oldin ishlatgansiz. Pul o'tkazgan bo'lsangiz, botda /paysupport buyrug'ini yuboring." };
  const proofUrl = saveProof(file, ext);
  if (!submitOrderProof(order.id, proofUrl, proofHash(file))) return { ok: false, status: 409, message: "Buyurtma holati o'zgargan. Sahifani yangilang." };
  // Javob adminlarga xabar ketishini kutmaydi
  notifyAdminsNewPaymentProof({ orderId: order.id, botToken: opts.botToken, adminIds: env.ADMIN_TELEGRAM_IDS, proofUrl, appUrl: opts.appUrl })
    .catch((e) => console.warn('Chek haqida adminga xabar yuborilmadi:', e?.message));
  return { ok: true };
}

/**
 * Karta o'zgarsa, hamma admin biladi: panelga begona kirib kartani almashtirsa, pul unga ketib qolmasin.
 */
export async function notifyAdminsCardChanged(card: PaymentCard, adminId: string, botToken: string, appUrl: string): Promise<void> {
  if (!botToken) return;
  const admin = getUser(adminId);
  const text = `<b>${card.enabled ? "To'lov kartasi o'zgardi" : "Karta orqali to'lov o'chirildi"}</b>\n\n` +
    (card.number ? `Karta: <code>${escapeHtml(card.number)}</code>\nEgasi: ${escapeHtml(card.holder)}\n` : '') +
    `Kim o'zgartirdi: ${escapeHtml(admin?.first_name || 'Admin')} (ID <code>${escapeHtml(adminId)}</code>)\n\n` +
    `Buni siz yoki hamkoringiz qilmagan bo'lsa, admin paneldan kartani darhol to'g'rilang.`;
  const inline_keyboard = keyboardRows<any>([[siteButton('/admin?tab=payments', "To'lov sozlamalari", appUrl)]]);
  await Promise.all(env.ADMIN_TELEGRAM_IDS.map((id) => sendTelegramMessage(botToken, id, text, { inline_keyboard })));
}

/**
 * Foydalanuvchi chek yuklaganda adminga bildirishnoma yuborish
 */
export async function notifyAdminsNewPaymentProof(options: {
  orderId: string;
  botToken: string;
  adminIds: string[];
  proofUrl: string;
  appUrl: string;
}) {
  const { orderId, botToken, adminIds, proofUrl, appUrl } = options;
  if (!botToken || adminIds.length === 0) return;

  const order = getOrder(orderId);
  if (!order) return;

  const user = getUser(order.user_id);
  const planInfo = PRICING_PLANS[order.plan];
  const repeated = ordersWithSameProof(orderId)[0];
  const userName = escapeHtml(user ? [user.first_name, user.last_name].filter(Boolean).join(' ') : 'Noma\'lum');
  const username = escapeHtml(user?.username ? `@${user.username}` : `ID: ${order.user_id}`);

  const message = `<b>Yangi to'lov cheki</b>\n\n` +
    `Buyurtma: <code>${order.id}</code>\n` +
    `Foydalanuvchi: <b>${userName}</b> (${username})\n` +
    `Tarif: ${escapeHtml(planInfo?.name || order.plan)}\n` +
    `Summa: <b>${formatSom(order.amount)}</b>\n` +
    (order.promo_code ? `Promokod: ${escapeHtml(order.promo_code)}, chegirma ${formatSom(order.discount || 0)}\n` : '') +
    `\n` +
    (repeated ? `<b>Diqqat:</b> aynan shu rasm avval ham yuborilgan (buyurtma <code>${repeated.id}</code>).\n\n` : '') +
    `Bank ilovangizda summani tekshiring, so'ng tasdiqlang yoki rad eting.`;
  const proofFile = proofFilePath(proofUrl);

  const inline_keyboard = keyboardRows<any>([
    [
      { text: 'Tasdiqlash', callback_data: `approve_order_${order.id}` },
      { text: 'Rad etish', callback_data: `reject_order_${order.id}` }
    ],
    [siteButton(`/admin?tab=orders&order=${order.id}`, 'Admin panelda ochish', appUrl)]
  ]);

  for (const adminId of adminIds) {
    try {
      const sent = proofFile ? await sendTelegramPhoto(botToken, adminId, proofFile, message, { inline_keyboard }) : null;
      // Rasm ketmasa ham admin xabarsiz qolmasin: chek admin panelda ko'rinadi
      if (!sent?.ok) await sendTelegramMessage(botToken, adminId, `${message}\n\nChek rasmi admin panelda.`, { inline_keyboard });
    } catch (err) {
      console.warn(`Admin ${adminId} ga chek xabarnomasini yuborishda xatolik:`, err);
    }
  }
}

/**
 * Buyurtmani admin tomonidan tasdiqlash va foydalanuvchiga xabar berish
 */
export async function handleApproveManualPayment(
  orderId: string, 
  adminId: string, 
  note?: string,
  botToken?: string
): Promise<{ success: boolean; message?: string }> {
  const order = getOrder(orderId);
  if (!order) return { success: false, message: "Buyurtma topilmadi." };

  const res = approveManualOrder(orderId, adminId, note);
  if (!res.success) return res;

  // Audit log + to'lov yozuvi
  addAuditLog(adminId, 'approve_manual_payment', 'order', orderId, { note });
  recordPayment({ orderId, userId: order.user_id, provider: 'manual', providerTxId: orderId, amountTiyin: Math.round(order.amount * 100), status: 'paid', raw: { approvedBy: adminId } });

  // Foydalanuvchiga xushxabar yuborish
  if (botToken && !order.user_id.startsWith('demo_')) {
    const planInfo = PRICING_PLANS[order.plan];
    const msg = `<b>To'lovingiz tasdiqlandi, obuna ochildi.</b>\n\n` +
      `Tarif: <b>${escapeHtml(planInfo?.name || order.plan)}</b>` + (planInfo ? `, ${planInfo.durationDays} kun\n\n` + planInfo.features.map((f) => `• ${escapeHtml(f)}`).join('\n') : '');
    try {
      await sendTelegramMessage(botToken, order.user_id, msg);
    } catch (err) {
      console.warn("Foydalanuvchiga tasdiq xabarini yuborishda xatolik:", err);
    }
  }

  return { success: true };
}

/**
 * Buyurtmani rad etish va foydalanuvchiga sababini bildirish
 */
export async function handleRejectManualPayment(
  orderId: string, 
  adminId: string, 
  reason?: string,
  botToken?: string
): Promise<{ success: boolean; message?: string }> {
  const order = getOrder(orderId);
  if (!order) return { success: false, message: "Buyurtma topilmadi." };

  const res = rejectManualOrder(orderId, adminId, reason);
  if (!res.success) return res;

  // Audit log
  addAuditLog(adminId, 'reject_manual_payment', 'order', orderId, { reason });

  // Foydalanuvchiga bildirish
  if (botToken && !order.user_id.startsWith('demo_')) {
    const msg = `<b>To'lov cheki qabul qilinmadi</b>\n\n` +
      `Buyurtma: <code>${orderId}</code>\n` +
      `Sabab: ${escapeHtml(reason || "Chekdagi summa mos kelmadi yoki to'lov tasdiqlanmadi.")}\n\n` +
      `Biz bilan bog'lanish: /yordam`;
    try {
      await sendTelegramMessage(botToken, order.user_id, msg);
    } catch (err) {
      console.warn("Foydalanuvchiga rad xabarini yuborishda xatolik:", err);
    }
  }

  return { success: true };
}

/**
 * Kartaga qaytarilgan to'lov. Pulni admin o'z bank ilovasidan qaytaradi, bu yerda buyurtma "qaytarilgan" bo'ladi va tarif yopiladi.
 */
export function refundManual(orderId: string, adminId: string): { ok: boolean; message: string } {
  const order = getOrder(orderId);
  if (!order || order.payment_method !== 'manual') return { ok: false, message: "Kartaga to'langan bunday buyurtma yo'q." };
  if (order.status !== 'completed') return { ok: false, message: "Faqat to'langan buyurtma qaytariladi." };
  const done = inTransaction(() => {
    if (!markOrderRefunded(orderId)) return false;
    markPayment('manual', orderId, 'refunded');
    cancelUserSubscription(order.user_id, `Karta to'lovi qaytarildi (${adminId})`);
    return true;
  });
  return done ? { ok: true, message: 'Buyurtma qaytarilgan deb belgilandi, tarif yopildi.' } : { ok: false, message: 'Bu buyurtma allaqachon qaytarilgan.' };
}
