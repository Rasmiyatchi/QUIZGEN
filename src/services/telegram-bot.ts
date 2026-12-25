import fs from 'fs';
import path from 'path';
import { 
  upsertUser, 
  PRICING_PLANS, 
  createOrder, 
  completeOrder, 
  getOrder, 
  authorizeAuthToken, 
  rejectAuthToken,
  getAuthTokenByStartCode, 
  getUserSubscription,
  getAdminStats,
  addAuditLog,
  getDatabase,
  cancelUserSubscription,
  searchPublicQuizzes,
  getQuizBySlug,
  getQuiz,
  getAllOrders,
  searchUsers,
  getUser
} from '../lib/db.ts';
import { escapeHtml } from '../lib/security.ts';
import { PLAN_ENTITLEMENTS, PLAN_NAMES } from '../lib/plan-defaults.ts';
import { keyboardRows, miniAppButton, siteButton } from '../bot/buttons.ts';
import { startBroadcast } from './broadcast.ts';
import { canViewQuiz } from '../lib/access.ts';
import { env } from '../lib/env.ts';
import { getEffectiveEntitlements, activateSubscription, clearEntitlementsCache } from '../lib/entitlements.ts';
import { 
  handleApproveManualPayment, 
  handleRejectManualPayment, 
  MANUAL_PAYMENT_CONFIG 
} from './payments/manual.ts';
import { generateClickPaymentUrl } from './payments/click.ts';
import { generatePaymePaymentUrl } from './payments/payme.ts';
import { handleSuccessfulPayment, sendInvoice, isTelegramPaymentsConfigured } from './payments/telegram.ts';


export async function sendTelegramMessage(botToken: string, chatId: number | string, text: string, replyMarkup?: any) {
  if (!botToken) return;
  try {
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      })
    });
    const data = await res.json();
    if (!data.ok) {
      console.warn(`[Telegram Error] Chat ${chatId} ga xabar yuborishda xatolik:`, data.description);
    } else {
      console.log(`[Telegram Log] Chat ${chatId} ga xabar yetkazildi.`);
    }
    return data;
  } catch (err: any) {
    console.warn("Telegram sendMessage error:", err.message);
  }
}

/** Mini App `shareMessage` uchun xabar (Bot API 8.0). Shu odam uni o'zi tanlagan chatga yuboradi. null: Telegram rad etdi. */
export async function savePreparedMessage(botToken: string, userId: string, result: object): Promise<string | null> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/savePreparedInlineMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: Number(userId), result, allow_user_chats: true, allow_group_chats: true, allow_channel_chats: true }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!data.ok) console.warn('[Telegram] savePreparedInlineMessage:', data.description);
    return data.result?.id ?? null;
  } catch (err: any) {
    console.warn('[Telegram] savePreparedInlineMessage:', err.message);
    return null;
  }
}

/** Diskdagi rasmni chatga yuboradi (caption: HTML, ko'pi bilan 1024 belgi). */
export async function sendTelegramPhoto(botToken: string, chatId: number | string, filePath: string, caption: string, replyMarkup?: any) {
  if (!botToken) return;
  try {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', caption);
    form.append('parse_mode', 'HTML');
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    form.append('photo', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, { method: 'POST', body: form });
    const data = await res.json();
    if (!data.ok) console.warn(`[Telegram Error] Chat ${chatId} ga rasm yuborishda xatolik:`, data.description);
    return data;
  } catch (err: any) {
    console.warn('Telegram sendPhoto error:', err.message);
  }
}

export async function answerCallbackQuery(botToken: string, callbackQueryId: string, text?: string, showAlert = false) {
  if (!botToken) return;
  try {
    const url = `https://api.telegram.org/bot${botToken}/answerCallbackQuery`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text: text || '',
        show_alert: showAlert
      })
    });
  } catch (err: any) {
    console.warn("Telegram answerCallbackQuery error:", err.message);
  }
}

export async function answerInlineQuery(botToken: string, inlineQueryId: string, results: any[]) {
  if (!botToken) return;
  try {
    const url = `https://api.telegram.org/bot${botToken}/answerInlineQuery`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inline_query_id: inlineQueryId,
        results,
        cache_time: 10
      })
    });
  } catch (err: any) {
    console.warn("Telegram answerInlineQuery error:", err.message);
  }
}

export async function downloadTelegramFile(botToken: string, fileId: string): Promise<Buffer | null> {
  try {
    const getFileUrl = `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`;
    const res = await fetch(getFileUrl);
    const data = await res.json();
    if (!data.ok || !data.result.file_path) return null;

    const downloadUrl = `https://api.telegram.org/file/bot${botToken}/${data.result.file_path}`;
    const fileRes = await fetch(downloadUrl);
    const arrayBuf = await fileRes.arrayBuffer();
    return Buffer.from(arrayBuf);
  } catch (err: any) {
    console.error("downloadTelegramFile error:", err.message);
    return null;
  }
}

/** Sinov to'lovi faqat development'da va ENABLE_DEMO_AUTH=true bo'lsa. */
function isDemoPaymentEnabled(): boolean {
  return env.isDev && env.ENABLE_DEMO_AUTH;
}

/** Botda taklif qilsa bo'ladigan kamida bitta to'lov usuli bormi. */
function hasPaymentMethod(): boolean {
  return Boolean(
    (env.CLICK_SERVICE_ID && env.CLICK_MERCHANT_ID && env.CLICK_SECRET_KEY) ||
    (env.PAYME_MERCHANT_ID && env.PAYME_KEY) ||
    isTelegramPaymentsConfigured() ||
    MANUAL_PAYMENT_CONFIG.cardNumber ||
    isDemoPaymentEnabled()
  );
}

export async function handleCallbackQuery(botToken: string, appUrl: string, query: any) {
  const queryId = query.id;
  const data = query.data || '';
  const chatId = query.message?.chat?.id;
  const user = query.from;
  const site = (path: string, text: string) => siteButton(path, text, appUrl);

  if (!chatId || !user) {
    return answerCallbackQuery(botToken, queryId);
  }

  // 1. Obuna tarifini tanlash
  if (data.startsWith('buy_plan_')) {
    const planKey = data.replace('buy_plan_', '') as 'start' | 'pro' | 'master';
    const planInfo = PRICING_PLANS[planKey];

    if (!planInfo?.isActive) {
      return answerCallbackQuery(botToken, queryId, "Tarif topilmadi", true);
    }
    // Birorta usul sozlanmagan bo'lsa buyurtma ochilmaydi: odam to'lay olmaydigan buyurtma qoladi
    if (!hasPaymentMethod()) {
      return answerCallbackQuery(botToken, queryId, "Hozircha to'lov usuli ulanmagan. Keyinroq qayta urinib ko'ring.", true);
    }

    const order = createOrder({
      userId: String(user.id),
      plan: planKey,
      paymentMethod: 'pending' as any
    });

    await answerCallbackQuery(botToken, queryId);

    const invoiceText = `🧾 <b>Buyurtma rasmiylashtirildi!</b>\n\n` +
      `🆔 Buyurtma raqami: <code>${order.id}</code>\n` +
      `💎 Tarif: <b>${planInfo.name}</b> (${planInfo.subtitle})\n` +
      `⏳ Muddati: <b>${planInfo.durationDays} kun</b>\n` +
      `💰 To'lov summasi: <b>${planInfo.priceFormatted}</b>\n\n` +
      `📌 <i>Tarif imkoniyatlari:</i>\n` +
      planInfo.features.map(f => `• ${f}`).join('\n') + `\n\n` +
      `Quyidagi to'lov usullaridan birini tanlang:`;

    const paymentButtons: any[] = [];

    // Click to'lov havolasi (faqat sozlangan bo'lsa)
    if (env.CLICK_SERVICE_ID && env.CLICK_MERCHANT_ID && env.CLICK_SECRET_KEY) {
      const clickUrl = generateClickPaymentUrl({
        serviceId: env.CLICK_SERVICE_ID,
        merchantId: env.CLICK_MERCHANT_ID,
        amount: planInfo.price,
        orderId: order.id,
        returnUrl: `${appUrl}/pricing?paid=1&order=${order.id}`
      });
      paymentButtons.push([{ text: "💳 Click orqali to'lash", url: clickUrl }]);
    }

    // Payme to'lov havolasi (faqat sozlangan bo'lsa)
    if (env.PAYME_MERCHANT_ID && env.PAYME_KEY) {
      const paymeUrl = generatePaymePaymentUrl({
        merchantId: env.PAYME_MERCHANT_ID,
        orderId: order.id,
        amount: planInfo.price,
        callbackUrl: `${appUrl}/pricing?paid=1&order=${order.id}`
      });
      paymentButtons.push([{ text: "🅿️ Payme orqali to'lash", url: paymeUrl }]);
    }

    // Telegram invoice (bot ichida, faqat sozlangan bo'lsa)
    if (isTelegramPaymentsConfigured()) {
      paymentButtons.push([{ text: "💬 Telegram orqali to'lash", callback_data: `pay_tg_${order.id}` }]);
    }

    // Karta orqali to'lov (qo'lda, faqat karta sozlangan bo'lsa)
    if (MANUAL_PAYMENT_CONFIG.cardNumber) paymentButtons.push([{ text: "🏦 Karta orqali o'tkazma (Chek bilan)", callback_data: `manual_pay_${order.id}` }]);

    // Test muhiti uchun Demo to'lov
    if (isDemoPaymentEnabled()) {
      paymentButtons.push([{ text: "⚡ Tezkor Sinov To'lovi (Dev)", callback_data: `pay_demo_${order.id}` }]);
    }

    paymentButtons.push([{ text: "⬅️ Boshqa tariflar", callback_data: "view_plans" }]);

    return sendTelegramMessage(botToken, chatId, invoiceText, {
      inline_keyboard: paymentButtons
    });
  }

  // 1.1. Karta orqali qo'lda to'lov ma'lumotlari
  if (data.startsWith('manual_pay_')) {
    const orderId = data.replace('manual_pay_', '');
    const order = getOrder(orderId);
    if (!order || order.user_id !== String(user.id)) return answerCallbackQuery(botToken, queryId, "Buyurtma topilmadi", true);
    if (!MANUAL_PAYMENT_CONFIG.cardNumber) return answerCallbackQuery(botToken, queryId, "Karta orqali to'lov hozircha sozlanmagan", true);

    await answerCallbackQuery(botToken, queryId);
    const manualMsg = `🏦 <b>Karta orqali to'lov qilish tartibi:</b>\n\n` +
      `📦 Buyurtma: <code>${order.id}</code>\n` +
      `💰 To'lov summasi: <b>${order.amount.toLocaleString()} so'm</b>\n\n` +
      `💳 <b>Karta raqami:</b> <code>${MANUAL_PAYMENT_CONFIG.cardNumber}</code>\n` +
      `👤 <b>Karta egasi:</b> ${MANUAL_PAYMENT_CONFIG.cardHolder}\n` +
      (MANUAL_PAYMENT_CONFIG.bankName ? `🏛 <b>Bank:</b> ${MANUAL_PAYMENT_CONFIG.bankName}\n\n` : '\n') +
      `📌 <b>Ko'rsatma:</b>\n` +
      `1. Yuqoridagi karta raqamiga aynan <b>${order.amount.toLocaleString()} so'm</b> o'tkazing.\n` +
      `2. To'lov chekining skrinshotini (rasmini) saytga (Tariflar sahifasida chek yuklash tugmasi orqali) yoki to'g'ridan-to'g'ri administratorga yuboring.\n` +
      `3. Administrator to'lovni tasdiqlashi bilan obunangiz avtomatik faollashadi! ✨`;

    return sendTelegramMessage(botToken, chatId, manualMsg, {
      inline_keyboard: keyboardRows<any>([
        [site('/pricing', '🌐 Saytda chek yuklash')],
        [{ text: "⬅️ Boshqa tariflar", callback_data: "view_plans" }]
      ])
    });
  }

  // 2. Sinov to'lovini tasdiqlash. callback_data ni istalgan klient o'zi yozib yuborishi mumkin,
  // shuning uchun tugma ko'rinmasligi yetarli emas: rejim va buyurtma egasi shu yerda tekshiriladi.
  if (data.startsWith('pay_demo_')) {
    const orderId = data.replace('pay_demo_', '');
    if (!isDemoPaymentEnabled()) return answerCallbackQuery(botToken, queryId, "Bu to'lov usuli mavjud emas", true);
    if (getOrder(orderId)?.user_id !== String(user.id)) return answerCallbackQuery(botToken, queryId, "Buyurtma topilmadi", true);
    const res = completeOrder(orderId, 'demo');

    if (!res.success) {
      return answerCallbackQuery(botToken, queryId, res.message || "To'lovda xatolik", true);
    }

    await answerCallbackQuery(botToken, queryId, "🎉 To'lov qabul qilindi!", true);

    const planInfo = PRICING_PLANS[res.order?.plan || 'pro'];

    const successMsg = `🎉 <b>Tabriklaymiz! Obunangiz faollashtirildi!</b> 🚀\n\n` +
      `Tarif: <b>${planInfo.name}</b>\n` +
      `Amal qilish muddati: <b>${planInfo.durationDays} kun</b>\n\n` +
      planInfo.features.map((f) => `• ${escapeHtml(f)}`).join('\n');

    return sendTelegramMessage(botToken, chatId, successMsg, {
      inline_keyboard: [
        [
          { text: "👤 Shaxsiy hisobim", callback_data: "view_status" }
        ],
        [
          { text: "💎 Barcha tariflar", callback_data: "view_plans" }
        ]
      ]
    });
  }

  // Telegram invoice yuborish
  if (data.startsWith('pay_tg_')) {
    const r = await sendInvoice(botToken, chatId, data.replace('pay_tg_', ''), String(user.id));
    return answerCallbackQuery(botToken, queryId, r.ok ? 'Hisob-faktura yuborildi' : (r.message || 'Xatolik'), !r.ok);
  }

  // 3. Tariflar ro'yxatini ko'rsatish
  if (data === 'view_plans') {
    await answerCallbackQuery(botToken, queryId);
    return sendPricingMenu(botToken, chatId, appUrl);
  }

  // 4. Shaxsiy hisob holatini ko'rsatish
  if (data === 'view_status') {
    await answerCallbackQuery(botToken, queryId);
    return sendStatusMenu(botToken, chatId, user, appUrl);
  }

  // 5. Kirishni tasdiqlash
  if (data.startsWith('auth_reject_')) {
    const rec = getAuthTokenByStartCode(data.replace('auth_reject_', ''));
    if (rec) rejectAuthToken(rec.token);
    await answerCallbackQuery(botToken, queryId, "Rad etildi", true);
    return sendTelegramMessage(botToken, chatId, `<b>Kirish rad etildi.</b> Boshqa hech narsa qilish shart emas.`);
  }

  if (data.startsWith('auth_confirm_')) {
    const rec = getAuthTokenByStartCode(data.replace('auth_confirm_', ''));
    const success = rec ? authorizeAuthToken(rec.token, user) : false;
    if (success) {
      await answerCallbackQuery(botToken, queryId, "Kirish tasdiqlandi!", true);
      return sendTelegramMessage(botToken, chatId, `✅ <b>Muvaffaqiyatli!</b>\n\nBrauzeringizda QUIZGEN profiliga kirildi.`);
    } else {
      return answerCallbackQuery(botToken, queryId, "So'rov muddati tugagan. Saytdan qayta kiring.", true);
    }
  }

  // 6. Admin: Qo'lda to'lov chekini tasdiqlash
  if (data.startsWith('approve_order_')) {
    const adminIds = env.ADMIN_TELEGRAM_IDS;
    if (!adminIds.includes(String(user.id))) {
      return answerCallbackQuery(botToken, queryId, "Kirish huquqi yo'q (Faqat adminlar uchun)", true);
    }
    const orderId = data.replace('approve_order_', '');
    const res = await handleApproveManualPayment(orderId, String(user.id), "Telegram bot orqali tasdiqlandi", botToken);
    if (res.success) {
      await answerCallbackQuery(botToken, queryId, "✅ Buyurtma tasdiqlandi!", true);
      return sendTelegramMessage(botToken, chatId, `✅ <b>Buyurtma ${orderId} muvaffaqiyatli tasdiqlandi!</b> Foydalanuvchiga obuna ochildi.`);
    } else {
      return answerCallbackQuery(botToken, queryId, `❌ Xatolik: ${res.message}`, true);
    }
  }

  // 7. Admin: Qo'lda to'lov chekini rad etish
  if (data.startsWith('reject_order_')) {
    const adminIds = env.ADMIN_TELEGRAM_IDS;
    if (!adminIds.includes(String(user.id))) {
      return answerCallbackQuery(botToken, queryId, "Kirish huquqi yo'q", true);
    }
    const orderId = data.replace('reject_order_', '');
    const res = await handleRejectManualPayment(orderId, String(user.id), "Chekdagi summa mos kelmadi yoki to'lov tasdiqlanmadi", botToken);
    if (res.success) {
      await answerCallbackQuery(botToken, queryId, "Buyurtma rad etildi", true);
      return sendTelegramMessage(botToken, chatId, `❌ <b>Buyurtma ${orderId} rad etildi.</b> Foydalanuvchiga bildirishnoma yuborildi.`);
    } else {
      return answerCallbackQuery(botToken, queryId, `❌ Xatolik: ${res.message}`, true);
    }
  }

  await answerCallbackQuery(botToken, queryId);
}

/** Narx, muddat va limitlar faqat tarif jadvalidan (PRICING_PLANS). */
export function sendPricingMenu(botToken: string, chatId: number | string, _appUrl: string) {
  const plans = Object.values(PRICING_PLANS).filter((p) => p.isActive);
  if (!plans.length) return sendTelegramMessage(botToken, chatId, "Hozircha sotuvda tarif yo'q.");
  const text = `💎 <b>Tariflar</b>\n\n` +
    plans.map((p) => `<b>${escapeHtml(p.name)}</b>: ${p.priceFormatted}, ${p.durationDays} kun\n` + p.features.map((f) => `• ${escapeHtml(f)}`).join('\n')).join('\n\n') +
    `\n\nHEMIS fayl yuklash va test yechish bepul. Tarifni tanlang:`;

  return sendTelegramMessage(botToken, chatId, text, {
    inline_keyboard: [
      ...plans.map((p) => [{ text: `${p.name}: ${p.priceFormatted}`, callback_data: `buy_plan_${p.id}` }]),
      [{ text: '👤 Mening hisobim', callback_data: 'view_status' }]
    ]
  });
}

export function sendStatusMenu(botToken: string, chatId: number | string, user: any, _appUrl: string) {
  const effective = getEffectiveEntitlements(String(user?.id || chatId));
  const ent = effective.entitlements;
  const planWith = (has: (e: typeof ent) => boolean) => {
    const id = (['start', 'pro', 'master'] as const).find((k) => has(PLAN_ENTITLEMENTS[k]));
    return id ? `🔒 ${escapeHtml(PLAN_NAMES[id])} tarifida` : '🔒 Yopiq';
  };

  const statusText = `👤 <b>Sizning profilingiz</b>\n\n` +
    `Ism: <b>${escapeHtml(user?.first_name || 'Foydalanuvchi')}</b>\n` +
    `Telegram ID: <code>${user?.id || chatId}</code>\n` +
    `Tarif: <b>${escapeHtml(PLAN_NAMES[effective.plan] || effective.plan)}</b>\n` +
    (effective.is_active ? `Qolgan vaqt: <b>${effective.days_left} kun</b>\n` : '') +
    `Bugungi AI testlar: <b>${effective.ai_today} / ${ent.ai_daily_limit} ta</b>\n` +
    `Test muharriri: <b>${ent.editor ? '✅ Ochiq' : planWith((e) => e.editor)}</b>\n` +
    `Kartochkalar: <b>${ent.flashcards ? '✅ Ochiq' : planWith((e) => e.flashcards)}</b>\n` +
    `HEMIS fayl yuklash: <b>bepul</b>`;

  return sendTelegramMessage(botToken, chatId, statusText, {
    inline_keyboard: [[{ text: '💎 Tariflar', callback_data: 'view_plans' }]]
  });
}

/** Inline natija istalgan chatga yuboriladi, u yerda web_app tugmasi ishlamaydi: t.me havolasi beriladi. */
function inlineStartButton(quizId: string, appUrl: string) {
  const button = miniAppButton(`/quiz/${quizId}`, 'inline', { text: '▶️ Testni boshlash', appUrl });
  return button ? { reply_markup: { inline_keyboard: [[button]] } } : {};
}

export async function handleInlineQuery(botToken: string, appUrl: string, inlineQuery: any) {
  const query = (inlineQuery.query || '').trim();
  const results = searchPublicQuizzes({ q: query, limit: 10 });
  const articles = results.map((quiz: any) => ({
    type: 'article',
    id: quiz.id,
    title: quiz.title,
    description: `${quiz.total_questions || 0} ta savol • ${quiz.category || 'Umumiy'} • ${quiz.views_count || 0} ko'rish`,
    input_message_content: {
      message_text: `📚 <b>${escapeHtml(quiz.title)}</b>\n\n` +
        `📂 Kategoriya: <b>${escapeHtml(quiz.category || 'Umumiy')}</b>\n` +
        `❓ Savollar soni: <b>${quiz.total_questions || 0} ta</b>\n` +
        `👁 Ko'rishlar: <b>${quiz.views_count || 0}</b>\n\n` +
        `Testni yechish uchun quyidagi tugmani bosing:`,
      parse_mode: 'HTML'
    },
    ...inlineStartButton(quiz.id, appUrl)
  }));

  await answerInlineQuery(botToken, inlineQuery.id, articles);
}

/** Soat va daqiqa, Toshkent vaqti bilan: 14:05 */
function tashkentTime(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(ms);
}

export async function handleBotMessage(botToken: string, appUrl: string, msg: any) {
  const chatId = msg.chat?.id;
  if (!chatId) return;
  const appButton = (path: string, text: string) => miniAppButton(path, msg.chat?.type, { text, appUrl });

  const user = msg.from;
  if (user) {
    upsertUser({
      id: String(user.id),
      first_name: user.first_name || 'Foydalanuvchi',
      last_name: user.last_name,
      username: user.username,
      role: 'student'
    });
  }

  const rawText = (msg.text || '').trim();

  // 1. SAYTGA KIRISH: faqat /start login_<start_code> deep-linki. Avtomatik tasdiqlanmaydi —
  // foydalanuvchi "Ha, bu men" yoki "Yo'q" ni bosishi shart (phishing/login-CSRF himoyasi).
  const loginMatch = /^\/start login_([A-Za-z0-9_-]{20,58})$/.exec(rawText);
  if (loginMatch) {
    const rec = getAuthTokenByStartCode(loginMatch[1]);
    if (!rec || rec.status !== 'pending' || rec.expires_at < Date.now()) {
      return sendTelegramMessage(
        botToken,
        chatId,
        `⚠️ <b>Kirish so'rovi yaroqsiz yoki muddati tugagan.</b>

Saytdan yangi kirish tugmasini bosing.`
      );
    }
    return sendTelegramMessage(
      botToken,
      chatId,
      `<b>Saytga kirmoqchimisiz?</b> So'rov ${tashkentTime(rec.created_at)} da yuborilgan.

Havolani sizga boshqa odam yuborgan bo'lsa, "Yo'q" ni bosing.`,
      {
        inline_keyboard: [[
          { text: 'Ha, bu men', callback_data: `auth_confirm_${loginMatch[1]}` },
          { text: "Yo'q", callback_data: `auth_reject_${loginMatch[1]}` }
        ]]
      }
    );
  }

  // 2. Quiz Deep-link: /start quiz_<slugOrId> yoki /start q_<slugOrId>
  if (rawText.startsWith('/start quiz_') || rawText.startsWith('/start q_')) {
    const param = rawText.replace(/^\/start\s+(quiz_|q_)/, '').trim();
    const quiz = getQuizBySlug(param) || getQuiz(param);
    if (quiz && canViewQuiz(quiz, { uid: String(user?.id || '') })) {
      const safeTitle = escapeHtml(quiz.title);
      const cat = escapeHtml(quiz.category || 'Umumiy');
      const qCount = quiz.total_questions || 0;
      const keyboard = keyboardRows([
        [appButton(`/quiz/${quiz.id}`, '▶️ Testni boshlash')],
        [appButton(`/flashcards/${quiz.id}`, '🎴 Kartochkalar')]
      ]);

      return sendTelegramMessage(botToken, chatId,
        `📚 <b>${safeTitle}</b>\n\n` +
        `📂 Kategoriya: <b>${cat}</b>\n` +
        `❓ Savollar soni: <b>${qCount} ta</b>\n` +
        `👁 Ko'rishlar: <b>${quiz.views_count || 0}</b>\n\n` +
        (keyboard.length ? `Testni yechish uchun pastdagi tugmani bosing:` : `${appUrl}/quiz/${quiz.id}`),
        { inline_keyboard: keyboard }
      );
    } else {
      return sendTelegramMessage(botToken, chatId, "⚠️ Kechirasiz, bunday test topilmadi yoki yopiq.");
    }
  }

  // 3. /start buyrug'i (oddiy)
  if (rawText === '/start' || rawText.startsWith('/start')) {
    // S12 — HTML escape
    const safeName = escapeHtml(user?.first_name || 'Hurmatli foydalanuvchi');
    const welcome = `Assalomu alaykum, <b>${safeName}</b>! 👋\n\n` +
      `<b>QUIZGEN</b> HEMIS test fayllarini imtihonga aylantiradi.\n\n` +
      `📄 Test faylini (<b>.docx</b>, <b>.txt</b> yoki <b>.pdf</b>) shu yerga yuboring.\n` +
      `💎 /premium: tariflar\n` +
      `👤 /status: profil va kunlik limitlar`;

    return sendTelegramMessage(botToken, chatId, welcome, {
      inline_keyboard: keyboardRows<any>([
        [appButton('/', '▶️ Ilovani ochish')],
        [{ text: '💎 Tariflar', callback_data: 'view_plans' }],
        [{ text: '👤 Mening hisobim', callback_data: 'view_status' }]
      ])
    });
  }

  // 3. /premium yoki /tariflar buyrug'i
  if (rawText.startsWith('/premium') || rawText.startsWith('/tariflar') || rawText === '💎 Premium') {
    return sendPricingMenu(botToken, chatId, appUrl);
  }

  // 4. /status yoki /profil buyrug'i
  if (rawText.startsWith('/status') || rawText.startsWith('/profil')) {
    return sendStatusMenu(botToken, chatId, user, appUrl);
  }

  // 4.1. Admin buyruqlari (/admin, /stats, /grant, /revoke)
  const adminIds = env.ADMIN_TELEGRAM_IDS;
  const isAdmin = adminIds.includes(String(user?.id || chatId));

  if (isAdmin) {
    if (rawText === '/admin') {
      const adminText = `👑 <b>QUIZGEN Administrator Paneli</b>\n\n` +
        `Siz tizim administratori sifatida tanildingiz.\n\n` +
        `Mavjud buyruqlar:\n` +
        `• /stats — Umumiy platforma statistikasi\n` +
        `• /pending — Kutilayotgan to'lovlar navbati\n` +
        `• /user &lt;id|username&gt; — Foydalanuvchi qidirish\n` +
        `• /grant &lt;userId&gt; &lt;start|pro|master&gt; [kun] — Obuna berish\n` +
        `• /revoke &lt;userId&gt; — Obunani bekor qilish\n` +
        `• /broadcast &lt;xabar&gt; — Barcha foydalanuvchilarga xabar yuborish`;
      return sendTelegramMessage(botToken, chatId, adminText, {
        inline_keyboard: keyboardRows([[siteButton('/admin', '🌐 Admin panel', appUrl)]])
      });
    }

    if (rawText === '/pending') {
      // Avval cheki kelganlar, keyin cheksiz kutayotganlar
      const orders = [...getAllOrders('pending_review', 10), ...getAllOrders('pending', 10)].slice(0, 10);
      if (orders.length === 0) {
        return sendTelegramMessage(botToken, chatId, "✅ Kutilayotgan to'lovlar mavjud emas.");
      }
      for (const ord of orders) {
        const msgText = `📦 <b>Buyurtma:</b> <code>${ord.id}</code>\n` +
          `👤 Foydalanuvchi: <b>${escapeHtml(ord.first_name || ord.user_id)}</b> (@${escapeHtml(ord.username || 'yo\'q')})\n` +
          `💰 Summa: <b>${ord.amount.toLocaleString()} so'm</b>\n` +
          `💎 Tarif: <b>${ord.plan}</b>\n` +
          `🧾 Chek: <b>${ord.proof_image ? 'bor (admin panelda)' : "yo'q"}</b>\n` +
          `🕒 Vaqti: ${ord.created_at}`;
        await sendTelegramMessage(botToken, chatId, msgText, {
          inline_keyboard: [
            [
              { text: "✅ Tasdiqlash", callback_data: `approve_order_${ord.id}` },
              { text: "❌ Rad etish", callback_data: `reject_order_${ord.id}` }
            ]
          ]
        });
      }
      return;
    }

    if (rawText.startsWith('/user')) {
      const term = rawText.replace('/user', '').trim();
      if (!term) return sendTelegramMessage(botToken, chatId, "⚠️ Format: <code>/user 123456789</code> yoki <code>/user username</code>");
      const found = getUser(term) || (searchUsers(term, 1)[0]);
      if (!found) return sendTelegramMessage(botToken, chatId, "❌ Foydalanuvchi topilmadi.");
      const uMsg = `👤 <b>Foydalanuvchi ma'lumotlari:</b>\n\n` +
        `Ism: <b>${escapeHtml(found.first_name)}</b>\n` +
        `Username: @${escapeHtml(found.username || 'yo\'q')}\n` +
        `Telegram ID: <code>${found.id}</code>\n` +
        `Tarif: <b>${found.subscription_plan || 'free'}</b>\n` +
        `Seriya (Streak): <b>${found.streak_days || 0} kun</b>\n` +
        `XP: <b>${found.xp || 0}</b>\n` +
        `Holati: <b>${found.is_banned ? '🚫 Bloklangan' : '✅ Faol'}</b>`;
      return sendTelegramMessage(botToken, chatId, uMsg);
    }

    if (rawText.startsWith('/broadcast')) {
      const bText = rawText.replace('/broadcast', '').trim();
      if (!bText) return sendTelegramMessage(botToken, chatId, "⚠️ Format: <code>/broadcast Xabar matni...</code>");
      const b = startBroadcast({ adminId: String(user?.id || chatId), message: bText, botToken });
      if (b.ok === false) return sendTelegramMessage(botToken, chatId, `⚠️ ${escapeHtml(b.message)}`);
      // Fonda ishlaydi: bot shu payt boshqa xabarlarga javob beraveradi
      b.done
        .then((r) => sendTelegramMessage(botToken, chatId,
          `📢 <b>Xabarnoma ${r.status === 'completed' ? 'yuborildi' : "to'xtatildi"}</b>\n` +
          `Yetdi: <b>${r.sent}</b> / ${r.total}\nBotni bloklagan: ${r.blocked}\nYetmadi: ${r.failed}`))
        .catch(() => {});
      return sendTelegramMessage(botToken, chatId, `📢 Yuborish boshlandi: <b>${b.broadcast.total_count} ta</b> foydalanuvchi. Tugagach natijasini yozaman.`);
    }

    if (rawText === '/stats') {
      const stats = getAdminStats();
      const statsMsg = `📊 <b>QUIZGEN Tizim Statistikasi:</b>\n\n` +
        `👥 Foydalanuvchilar: <b>${stats.totalUsers} ta</b>\n` +
        `📖 Yaratilgan testlar: <b>${stats.totalQuizzes} ta</b>\n` +
        `🎯 Urinishlar soni: <b>${stats.totalAttempts} ta</b>\n` +
        `🧾 Buyurtmalar: <b>${stats.totalOrders} ta</b>\n` +
        `💰 Jami daromad: <b>${stats.totalRevenue.toLocaleString()} so'm</b>\n\n` +
        `💎 <b>Faol obunalar:</b>\n` +
        `• Start: <b>${stats.activeSubscriptions.start} ta</b>\n` +
        `• Pro: <b>${stats.activeSubscriptions.pro} ta</b>\n` +
        `• Master: <b>${stats.activeSubscriptions.master} ta</b>`;
      return sendTelegramMessage(botToken, chatId, statsMsg);
    }

    if (rawText.startsWith('/grant')) {
      const parts = rawText.split(/\s+/);
      const targetUserId = parts[1];
      const targetPlan = (parts[2] || 'pro').toLowerCase() as 'start' | 'pro' | 'master';
      const days = parseInt(parts[3]) || (PRICING_PLANS[targetPlan]?.durationDays || 30);

      if (!targetUserId || !['start', 'pro', 'master'].includes(targetPlan)) {
        return sendTelegramMessage(botToken, chatId, "⚠️ Noto'g'ri format. Namunalar:\n<code>/grant 123456789 pro 30</code>\n<code>/grant 123456789 master 90</code>");
      }

      const res = activateSubscription(targetUserId, targetPlan, {
        source: 'admin_grant',
        grantedBy: String(user?.id || chatId),
        customDays: days
      });

      if (res.success) {
        addAuditLog(String(user?.id || chatId), 'grant_via_bot', 'user', targetUserId, { plan: targetPlan, days });
        const planName = PRICING_PLANS[targetPlan].name;
        sendTelegramMessage(botToken, targetUserId, `🎁 <b>Xushxabar!</b> Administrator sizga <b>${planName}</b> tarifini <b>${days} kunga</b> taqdim etdi!`);
        return sendTelegramMessage(botToken, chatId, `✅ <b>Muvaffaqiyatli!</b>\nFoydalanuvchi <code>${targetUserId}</code> ga <b>${planName}</b> tarifi (${days} kun) berildi.`);
      } else {
        return sendTelegramMessage(botToken, chatId, `❌ ${escapeHtml(res.message || "Obuna berilmadi.")}`);
      }
    }

    if (rawText.startsWith('/revoke')) {
      const parts = rawText.split(/\s+/);
      const targetUserId = parts[1];
      if (!targetUserId) {
        return sendTelegramMessage(botToken, chatId, "⚠️ Format: <code>/revoke 123456789</code>");
      }
      cancelUserSubscription(targetUserId, "Bot orqali admin bekor qildi");
      clearEntitlementsCache(targetUserId);
      addAuditLog(String(user?.id || chatId), 'revoke_via_bot', 'user', targetUserId);
      return sendTelegramMessage(botToken, chatId, `✅ Foydalanuvchi <code>${targetUserId}</code> obunasi bekor qilindi.`);
    }
  }

  // 5. Hujjat/fayl: src/bot/index.ts (ustada) qayta ishlaydi

  // 6. Yordam xabari
  return sendTelegramMessage(
    botToken,
    chatId,
    `Savollaringiz bormi? Quyidagi buyruqlardan foydalaning:\n` +
    `• /start — Bosh menyu\n` +
    `• /premium — Tariflar va obuna\n` +
    `• /status — Shaxsiy hisob holati\n\n` +
    `Yoki HEMIS test Word (<b>.docx</b>) faylini shu yerga yuboring!`
  );
}


/** successful_payment: server tekshirib, buyurtmani yopadi va foydalanuvchiga xabar beradi. */
export async function onTelegramPaid(botToken: string, msg: any) {
  const res = handleSuccessfulPayment(msg.from?.id, msg.successful_payment);
  const chatId = msg.chat?.id ?? msg.from?.id;
  if (!res.success) {
    console.warn('[Telegram Payment] rad etildi:', res.message);
    return sendTelegramMessage(botToken, chatId, `⚠️ To'lov qayta ishlanmadi: ${escapeHtml(res.message || 'xatolik')}. Savol bo'lsa administratorga murojaat qiling.`);
  }
  const plan = res.order ? PRICING_PLANS[res.order.plan] : null;
  return sendTelegramMessage(botToken, chatId, `🎉 <b>To'lov qabul qilindi!</b>${plan ? `\nTarif: <b>${escapeHtml(plan.name)}</b> (${plan.durationDays} kun)` : ''}\n\nObunangiz faollashtirildi.`);
}
