/**
 * M3 — Qo'lda to'lov (Karta orqali o'tkazma va chek yuklash)
 */
import { 
  getOrder, 
  getUser, 
  approveManualOrder, 
  rejectManualOrder, 
  submitOrderProof,
  recordPayment,
  addAuditLog
} from '../../lib/db.ts';
import { env } from '../../lib/env.ts';
import { escapeHtml } from '../../lib/security.ts';
import { PRICING_PLANS } from '../../lib/entitlements.ts';
import { proofFilePath } from '../../lib/proofs.ts';
import { sendTelegramMessage, sendTelegramPhoto } from '../telegram-bot.ts';

export const MANUAL_PAYMENT_CONFIG = {
  get cardNumber() {
    return env.MANUAL_PAYMENT_CARD || env.MANUAL_PAYMENT_CARD_NUMBER || '';
  },
  get cardHolder() {
    return env.MANUAL_PAYMENT_CARD_HOLDER || '';
  },
  get bankName() {
    return env.MANUAL_PAYMENT_BANK || '';
  }
};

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
  const userName = escapeHtml(user ? [user.first_name, user.last_name].filter(Boolean).join(' ') : 'Noma\'lum');
  const username = escapeHtml(user?.username ? `@${user.username}` : `ID: ${order.user_id}`);

  const message = `🧾 <b>Yangi to'lov cheki qabul qilindi!</b>\n\n` +
    `📦 Buyurtma: <code>${order.id}</code>\n` +
    `👤 Foydalanuvchi: <b>${userName}</b> (${username})\n` +
    `💎 Tarif: <b>${planInfo?.name || order.plan}</b>\n` +
    `💰 Summa: <b>${order.amount.toLocaleString()} so'm</b>\n\n` +
    `Bank ilovangizda summani tekshiring, so'ng tasdiqlang yoki rad eting.`;
  const proofFile = proofFilePath(proofUrl);

  const inline_keyboard = [
    [
      { text: "✅ Tasdiqlash", callback_data: `approve_order_${order.id}` },
      { text: "❌ Rad etish", callback_data: `reject_order_${order.id}` }
    ],
    [
      { text: "🌐 Veb Admin Panel", url: `${appUrl}/admin` }
    ]
  ];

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
    const msg = `🎉 <b>Tabriklaymiz! To'lovingiz muvaffaqiyatli tasdiqlandi!</b> 🚀\n\n` +
      `Sizning <b>${planInfo?.name}</b> obunangiz faollashtirildi.\n` +
      `Barcha professional imkoniyatlar: cheksiz HEMIS testlari, 3D Flashcardlar va Test Muharriri ochildi!\n\n` +
      `QUIZGEN dan foydalanganingiz uchun rahmat! 🌟`;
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
    const msg = `⚠️ <b>To'lov cheki qabul qilinmadi</b>\n\n` +
      `Buyurtma: <code>${orderId}</code>\n` +
      `Sabab: ${escapeHtml(reason || "Chekdagi summa mos kelmadi yoki to'lov tasdiqlanmadi.")}\n\n` +
      `Savollaringiz bo'lsa, qo'llab-quvvatlash xizmati bilan bog'laning.`;
    try {
      await sendTelegramMessage(botToken, order.user_id, msg);
    } catch (err) {
      console.warn("Foydalanuvchiga rad xabarini yuborishda xatolik:", err);
    }
  }

  return { success: true };
}

