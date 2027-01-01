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
  getQuizCard,
  getUserQuizzes,
  getQuizBySlug,
  getQuiz,
  getAllOrders,
  searchUsers,
  getUser,
  awaitProof
} from '../lib/db.ts';
import { escapeHtml } from '../lib/security.ts';
import { formatSom } from '../lib/plan-defaults.ts';
import { keyboardRows, miniAppButton, siteButton } from '../bot/buttons.ts';
import { countedOffer } from '../lib/promos.ts';
import { FORMATS, NOT_FOUND, orderPrice, quizScreen, roomDoorScreen, sizeLine, startScreen, wasNow, type Screen, type View } from '../bot/cards.ts';
import { getRoom } from '../lib/rooms.ts';
import { startBroadcast } from './broadcast.ts';
import { canViewQuiz } from '../lib/access.ts';
import { env } from '../lib/env.ts';
import { activateSubscription, clearEntitlementsCache } from '../lib/entitlements.ts';
import { 
  handleApproveManualPayment, 
  handleRejectManualPayment, 
  MANUAL_PAYMENT_CONFIG 
} from './payments/manual.ts';
import { generateClickPaymentUrl } from './payments/click.ts';
import { generatePaymePaymentUrl } from './payments/payme.ts';
import { handleSuccessfulPayment, sendInvoice, isTelegramPaymentsConfigured } from './payments/telegram.ts';
import { createStarsLink, refundStars, starsPrice } from './payments/stars.ts';
import { tashkentTime } from '../../shared/tashkent.ts';
import { cameFromLive } from '../bot/live-results.ts';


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

/** Server haqidagi xabarlar faqat haqiqiy saytdan ketadi: sinov nusxasi adminni bezovta qilmaydi */
export const canTellAdmins = () => env.isProduction && Boolean(env.TELEGRAM_BOT_TOKEN) && env.ADMIN_TELEGRAM_IDS.length > 0;

/** Hamma adminga bitta xabar. true: kamida bittasiga yetdi */
export async function tellAdmins(text: string): Promise<boolean> {
  const replies = await Promise.all(env.ADMIN_TELEGRAM_IDS.map((id) => sendTelegramMessage(env.TELEGRAM_BOT_TOKEN || '', id, text)));
  return replies.some((r) => r?.ok);
}

/** Faylni odamning shaxsiy chatiga yuboradi. false: bot unga yoza olmadi (bloklagan yoki botni hali ochmagan) */
export async function sendTelegramFile(botToken: string, chatId: string, file: { name: string; body: Buffer; type: string }, caption: string): Promise<boolean> {
  if (!botToken) return false;
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('document', new Blob([file.body], { type: file.type }), file.name);
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) });
    const data: any = await res.json();
    if (!data.ok) console.warn('[Telegram] fayl yuborilmadi:', data.description);
    return Boolean(data.ok);
  } catch (e: any) {
    console.warn('[Telegram] fayl yuborilmadi:', e.message);
    return false;
  }
}

/**
 * Tugma bosilgan xabarni yangilaydi: bitta ish — bitta xabar (v5/F7). Rasmli xabarda (to'lov cheki) izohi yangilanadi.
 * Tahrirlab bo'lmasa (eski yoki o'chirilgan xabar), yangisi yuboriladi.
 */
async function editPressed(botToken: string, message: any, { text, reply_markup }: Screen) {
  const caption = Boolean(message?.photo);
  if (botToken && message?.message_id) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/${caption ? 'editMessageCaption' : 'editMessageText'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: message.chat.id, message_id: message.message_id, [caption ? 'caption' : 'text']: text, parse_mode: 'HTML', reply_markup }),
      });
      const data = await res.json();
      if (data.ok || /not modified/i.test(data.description || '')) return data;
      console.warn('[Telegram] xabar yangilanmadi:', data.description);
    } catch (err: any) {
      console.warn('[Telegram] xabar yangilanmadi:', err.message);
    }
  }
  return sendTelegramMessage(botToken, message?.chat?.id, text, reply_markup);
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
        cache_time: 10,
        // Natijada odamning o'z testlari ham bor: Telegram uni boshqalarga keshdan bermasin
        is_personal: true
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

/** Chegirmali buyurtmadan chegirmali narxlarga qaytiladi */
const backToPlans = (order: { promo_code?: string | null }) => ({ text: 'Orqaga', callback_data: order.promo_code ? `p:see:${order.promo_code}` : 'view_plans' });

export async function handleCallbackQuery(botToken: string, appUrl: string, query: any) {
  const queryId = query.id;
  const data = query.data || '';
  const chatId = query.message?.chat?.id;
  const user = query.from;
  const show = (s: Screen) => editPressed(botToken, query.message, s);
  const refuse = (text: string) => answerCallbackQuery(botToken, queryId, text, true);

  if (!chatId || !user) {
    return answerCallbackQuery(botToken, queryId);
  }

  // 1. Obuna tarifini tanlash: buy_plan_<tarif> yoki chegirma bilan buy_plan_<tarif>:<KOD>
  if (data.startsWith('buy_plan_')) {
    const [planKey, promoCode] = data.replace('buy_plan_', '').split(':') as ['start' | 'pro' | 'master', string?];
    const planInfo = PRICING_PLANS[planKey];

    if (!planInfo?.isActive) return refuse('Tarif topilmadi.');
    // Birorta usul sozlanmagan bo'lsa buyurtma ochilmaydi: odam to'lay olmaydigan buyurtma qoladi
    // Stars narxi alohida maydonda, chegirma unga qo'llanmaydi: promokod bilan taklif qilinmaydi
    const stars = promoCode ? null : starsPrice(planKey);
    if (!stars && !hasPaymentMethod()) {
      return refuse(starsPrice(planKey) ? "Promokod Stars to'loviga qo'llanmaydi, boshqa usul esa hozircha ulanmagan." : "Hozircha to'lov usuli ulanmagan. Keyinroq qayta urinib ko'ring.");
    }
    const offer = promoCode ? countedOffer(String(user.id), promoCode, false) : null;
    if (offer?.valid === false) return refuse(offer.message);

    let order: ReturnType<typeof createOrder>;
    try {
      order = createOrder({ userId: String(user.id), plan: planKey, paymentMethod: 'pending' as any, promoCode });
    } catch (e: any) {
      return refuse(e.message);
    }
    await answerCallbackQuery(botToken, queryId);

    const returnUrl = `${appUrl}/pricing?paid=1&order=${order.id}`;
    const starsUrl = stars && await createStarsLink(order).catch((e) => { console.warn('[Stars]', e.message); return null; });
    return show({
      text: `<b>${escapeHtml(planInfo.name)}</b>\n${wasNow(planInfo.price, order.amount)}, ${planInfo.durationDays} kun\n${order.promo_code ? `Promokod: ${escapeHtml(order.promo_code)}\n` : ''}\n` +
        planInfo.features.map((f) => `• ${escapeHtml(f)}`).join('\n') +
        `\n\nBuyurtma: <code>${order.id}</code>\nTo'lov usulini tanlang.`,
      reply_markup: {
        inline_keyboard: keyboardRows<any>([
          // Har bir usul faqat sozlangan bo'lsa ko'rinadi
          [starsUrl && { text: `Telegram Stars: ${stars}`, url: starsUrl }],
          [env.CLICK_SERVICE_ID && env.CLICK_MERCHANT_ID && env.CLICK_SECRET_KEY && {
            text: 'Click', url: generateClickPaymentUrl({ serviceId: env.CLICK_SERVICE_ID, merchantId: env.CLICK_MERCHANT_ID, amount: order.amount, orderId: order.id, returnUrl }),
          }],
          [env.PAYME_MERCHANT_ID && env.PAYME_KEY && {
            text: 'Payme', url: generatePaymePaymentUrl({ merchantId: env.PAYME_MERCHANT_ID, orderId: order.id, amount: order.amount, callbackUrl: returnUrl }),
          }],
          [isTelegramPaymentsConfigured() && { text: "Telegram'ning o'zida", callback_data: `pay_tg_${order.id}` }],
          [MANUAL_PAYMENT_CONFIG.cardNumber && { text: "Kartaga o'tkazish, chek bilan", callback_data: `manual_pay_${order.id}` }],
          [isDemoPaymentEnabled() && { text: "Sinov to'lovi (dasturchi uchun)", callback_data: `pay_demo_${order.id}` }],
          [backToPlans(order)],
        ]),
      },
    });
  }

  // 1.1. Karta orqali qo'lda to'lov ma'lumotlari
  if (data.startsWith('manual_pay_')) {
    const order = getOrder(data.replace('manual_pay_', ''));
    if (!order || order.user_id !== String(user.id)) return refuse('Buyurtma topilmadi.');
    if (order.status !== 'pending') return refuse(order.status === 'pending_review' ? 'Chekingiz tekshirilmoqda. Natijasini shu yerga yozamiz.' : 'Bu buyurtma yopilgan. Tarifni qaytadan tanlang.');
    if (!MANUAL_PAYMENT_CONFIG.cardNumber) return refuse("Karta orqali to'lov hozircha sozlanmagan.");
    awaitProof(order.id, String(user.id));

    await answerCallbackQuery(botToken, queryId);
    return show({
      text: `<b>Kartaga o'tkazish</b>\n\n` +
        `Summa: <b>${formatSom(order.amount)}</b>\n` +
        `Karta: <code>${escapeHtml(MANUAL_PAYMENT_CONFIG.cardNumber)}</code>\n` +
        `Egasi: ${escapeHtml(MANUAL_PAYMENT_CONFIG.cardHolder)}\n` +
        (MANUAL_PAYMENT_CONFIG.bankName ? `Bank: ${escapeHtml(MANUAL_PAYMENT_CONFIG.bankName)}\n` : '') +
        `Buyurtma: <code>${order.id}</code>\n\n` +
        `1. Shu kartaga aynan shu summani o'tkazing.\n` +
        `2. Chek rasmini (skrinshotni) shu chatga yuboring.\n` +
        `3. Chek tekshirilgach obuna ochiladi, shu yerga yozamiz.`,
      reply_markup: {
        inline_keyboard: keyboardRows<any>([
          [backToPlans(order)],
        ]),
      },
    });
  }

  // 2. Sinov to'lovini tasdiqlash. callback_data ni istalgan klient o'zi yozib yuborishi mumkin,
  // shuning uchun tugma ko'rinmasligi yetarli emas: rejim va buyurtma egasi shu yerda tekshiriladi.
  if (data.startsWith('pay_demo_')) {
    const orderId = data.replace('pay_demo_', '');
    if (!isDemoPaymentEnabled()) return refuse("Bu to'lov usuli mavjud emas.");
    if (getOrder(orderId)?.user_id !== String(user.id)) return refuse('Buyurtma topilmadi.');
    const res = completeOrder(orderId, 'demo');
    if (!res.success) return refuse(res.message || "To'lovda xatolik.");
    await answerCallbackQuery(botToken, queryId);
    return show(paidScreen(res.order?.plan));
  }

  // Telegram invoice yuborish: hisob alohida xabar, uni tahrirlab bo'lmaydi
  if (data.startsWith('pay_tg_')) {
    const r = await sendInvoice(botToken, chatId, data.replace('pay_tg_', ''), String(user.id));
    return answerCallbackQuery(botToken, queryId, r.ok ? undefined : (r.message || 'Xatolik'), !r.ok);
  }

  // 3. Kirishni tasdiqlash
  if (data.startsWith('auth_reject_')) {
    const rec = getAuthTokenByStartCode(data.replace('auth_reject_', ''));
    if (rec) rejectAuthToken(rec.token);
    await answerCallbackQuery(botToken, queryId);
    return show({ text: `<b>Kirish rad etildi.</b> Boshqa hech narsa qilish shart emas.` });
  }

  if (data.startsWith('auth_confirm_')) {
    const rec = getAuthTokenByStartCode(data.replace('auth_confirm_', ''));
    const success = rec ? authorizeAuthToken(rec.token, user) : false;
    await answerCallbackQuery(botToken, queryId);
    return show({ text: success ? `<b>Kirish tasdiqlandi.</b> Brauzerga qayting.` : LOGIN_EXPIRED });
  }

  // 4. Admin: to'lov chekini tasdiqlash yoki rad etish
  const review = /^(approve|reject)_order_(.+)$/.exec(data);
  if (review) {
    if (!env.ADMIN_TELEGRAM_IDS.includes(String(user.id))) return refuse("Kirish huquqi yo'q, bu tugma faqat adminlar uchun.");
    const [, action, orderId] = review;
    const res = action === 'approve'
      ? await handleApproveManualPayment(orderId, String(user.id), 'Telegram bot orqali tasdiqlandi', botToken)
      : await handleRejectManualPayment(orderId, String(user.id), "Chekdagi summa mos kelmadi yoki to'lov tasdiqlanmadi", botToken);
    if (!res.success) return refuse(res.message || 'Xatolik.');
    await answerCallbackQuery(botToken, queryId);
    const card = escapeHtml(query.message.caption || query.message.text || `Buyurtma: ${orderId}`);
    return show({ text: `${card}\n\n<b>${action === 'approve' ? 'Tasdiqlandi, obuna ochildi.' : 'Rad etildi, foydalanuvchiga yozildi.'}</b>` });
  }

  await answerCallbackQuery(botToken, queryId);
}

const LOGIN_EXPIRED = "Kirish so'rovining muddati tugagan. Saytda kirish tugmasini qaytadan bosing.";

/** To'lov o'tdi, obuna ochildi */
function paidScreen(plan?: string): Screen {
  const info = plan ? PRICING_PLANS[plan as keyof typeof PRICING_PLANS] : null;
  return {
    text: `<b>To'lov qabul qilindi, obuna ochildi.</b>` + (info ? `\n${escapeHtml(info.name)}, ${info.durationDays} kun\n\n${info.features.map((f) => `• ${escapeHtml(f)}`).join('\n')}` : ''),
    reply_markup: { inline_keyboard: [[{ text: 'Hisobim', callback_data: 'view_status' }]] },
  };
}

/** Inline natija istalgan chatga yuboriladi, u yerda web_app tugmasi ishlamaydi: t.me havolasi beriladi. */
function inlineArticle(quiz: any, appUrl: string) {
  const size = sizeLine(quiz.total_questions || 0, quiz.time_limit_minutes);
  const button = miniAppButton(`/quiz/${quiz.id}`, 'inline', { text: 'Testni yechish', appUrl });
  return {
    type: 'article',
    id: quiz.id,
    title: quiz.title,
    description: size,
    input_message_content: { message_text: `<b>${escapeHtml(quiz.title)}</b>\n${size}`, parse_mode: 'HTML' },
    ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
  };
}

/**
 * "Guruhga yuborish" tugmasi testning kodini yozib beradi: faqat o'sha test chiqadi. Aks holda qidiruv: avval odamning o'z testlari,
 * keyin kutubxona. Yopiq test chiqmaydi: guruhdagilar uni ocholmaydi.
 */
export async function handleInlineQuery(botToken: string, appUrl: string, inlineQuery: any) {
  const query = (inlineQuery.query || '').trim();
  const uid = String(inlineQuery.from?.id ?? '');
  const shareable = (q: any) => q.visibility !== 'private' && q.total_questions > 0 && canViewQuiz(q, { uid });
  const exact = query ? getQuizCard(query) : null;
  const own = () => getUserQuizzes(uid).filter((q) => shareable(q) && q.title.toLowerCase().includes(query.toLowerCase())).slice(0, 10);
  const found = exact && shareable(exact) ? [exact] : [...own(), ...searchPublicQuizzes({ q: query, limit: 10 }).filter(shareable)];
  const unique = [...new Map(found.map((q) => [q.id, q])).values()];
  await answerInlineQuery(botToken, inlineQuery.id, unique.map((q) => inlineArticle(q, appUrl)));
}

export async function handleBotMessage(botToken: string, appUrl: string, msg: any) {
  const chatId = msg.chat?.id;
  if (!chatId) return;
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
    if (!rec || rec.status !== 'pending' || rec.expires_at < Date.now()) return sendTelegramMessage(botToken, chatId, LOGIN_EXPIRED);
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

  const view: View = { uid: String(user?.id ?? chatId), appUrl, chatType: msg.chat?.type, botUsername: env.TELEGRAM_BOT_USERNAME };
  const send = (s: Screen) => sendTelegramMessage(botToken, chatId, s.text, s.reply_markup);

  // 2. Test havolasi: /start quiz_<slug yoki id>, /start q_<slug yoki id>
  // liveq_, livex_: guruh quizi natijasidagi tugmalar, Mini App havolasi sozlanmagan botda shu yerga olib keladi
  const link = /^\/start\s+(?:quiz_|q_|liveq_|livex_)(.+)$/.exec(rawText);
  if (link) {
    if (user) cameFromLive(botToken, String(user.id), rawText.split(/\s+/)[1]);
    const quiz = getQuizBySlug(link[1].trim());
    return send(quiz && canViewQuiz(quiz, view) ? quizScreen(quiz, view) : { text: NOT_FOUND });
  }

  // 2.1. Guruh xonasi: Mini App havolasi sozlanmagan botda guruhdagi tugma shu yerga olib keladi
  const door = /^\/start\s+room_([\w-]+)$/.exec(rawText);
  if (door) {
    const room = getRoom(door[1]);
    const quiz = room && getQuizCard(room.quiz_id);
    return send(room && quiz && canViewQuiz(quiz, view) ? roomDoorScreen(quiz, room, view) : { text: 'Xona topilmadi yoki test yopilgan.' });
  }

  // 3. Boshqa /start havolalari
  if (rawText.startsWith('/start')) return send(startScreen(view, user?.first_name));

  // 4. Admin buyruqlari
  const adminIds = env.ADMIN_TELEGRAM_IDS;
  const isAdmin = adminIds.includes(String(user?.id || chatId));

  if (isAdmin) {
    if (rawText === '/admin') {
      const adminText = `<b>Admin buyruqlari</b>\n\n` +
        `/stats: statistika\n` +
        `/pending: kutayotgan to'lovlar\n` +
        `/user &lt;id yoki username&gt;: foydalanuvchini topish\n` +
        `/grant &lt;id&gt; &lt;start|pro|master&gt; [kun]: obuna berish\n` +
        `/revoke &lt;id&gt;: obunani bekor qilish\n` +
        `/refund &lt;buyurtma&gt;: Stars'ni qaytarish va tarifni yopish\n` +
        `/broadcast &lt;matn&gt;: hammaga xabar`;
      return sendTelegramMessage(botToken, chatId, adminText, {
        inline_keyboard: keyboardRows([[siteButton('/admin', 'Admin panel', appUrl)]])
      });
    }

    if (rawText === '/pending') {
      // Avval cheki kelganlar, keyin cheksiz kutayotganlar
      const orders = [...getAllOrders('pending_review', 10), ...getAllOrders('pending', 10)].slice(0, 10);
      if (orders.length === 0) {
        return sendTelegramMessage(botToken, chatId, "Kutayotgan to'lov yo'q.");
      }
      for (const ord of orders) {
        const msgText = `Buyurtma: <code>${ord.id}</code>\n` +
          `Foydalanuvchi: <b>${escapeHtml(ord.first_name || ord.user_id)}</b> (${ord.username ? `@${escapeHtml(ord.username)}` : `ID ${escapeHtml(ord.user_id)}`})\n` +
          `Tarif: ${escapeHtml(ord.plan)}, <b>${orderPrice(ord)}</b>\n` +
          `Chek: ${ord.proof_image ? 'bor, admin panelda' : "yo'q"}\n` +
          `Vaqti: ${ord.created_at}`;
        await sendTelegramMessage(botToken, chatId, msgText, {
          inline_keyboard: [
            [
              { text: 'Tasdiqlash', callback_data: `approve_order_${ord.id}` },
              { text: 'Rad etish', callback_data: `reject_order_${ord.id}` }
            ]
          ]
        });
      }
      return;
    }

    if (rawText.startsWith('/user')) {
      const term = rawText.replace('/user', '').trim();
      if (!term) return sendTelegramMessage(botToken, chatId, "Format: <code>/user 123456789</code> yoki <code>/user username</code>");
      const found = getUser(term) || (searchUsers(term, 1)[0]);
      if (!found) return sendTelegramMessage(botToken, chatId, 'Foydalanuvchi topilmadi.');
      const uMsg = `<b>${escapeHtml(found.first_name)}</b> ${found.username ? `@${escapeHtml(found.username)}` : ''}\n\n` +
        `Telegram ID: <code>${escapeHtml(found.id)}</code>\n` +
        `Tarif: ${escapeHtml(found.subscription_plan || 'free')}\n` +
        `Ketma-ket kunlar: ${found.streak_days || 0}\nXP: ${found.xp || 0}\n` +
        `Holati: ${found.is_banned ? 'bloklangan' : 'faol'}`;
      return sendTelegramMessage(botToken, chatId, uMsg);
    }

    if (rawText.startsWith('/broadcast')) {
      const bText = rawText.replace('/broadcast', '').trim();
      if (!bText) return sendTelegramMessage(botToken, chatId, "Format: <code>/broadcast Xabar matni...</code>");
      const b = startBroadcast({ adminId: String(user?.id || chatId), message: bText, botToken });
      if (b.ok === false) return sendTelegramMessage(botToken, chatId, escapeHtml(b.message));
      // Fonda ishlaydi: bot shu payt boshqa xabarlarga javob beraveradi
      b.done
        .then((r) => sendTelegramMessage(botToken, chatId,
          `<b>Xabarnoma ${r.status === 'completed' ? 'yuborildi' : "to'xtatildi"}</b>\n` +
          `Yetdi: <b>${r.sent}</b> / ${r.total}\nBotni bloklagan: ${r.blocked}\nYetmadi: ${r.failed}`))
        .catch(() => {});
      return sendTelegramMessage(botToken, chatId, `Yuborish boshlandi: <b>${b.broadcast.total_count} ta</b> foydalanuvchi. Tugagach natijasini yozaman.`);
    }

    if (rawText === '/stats') {
      const stats = getAdminStats();
      const statsMsg = `<b>Statistika</b>\n\n` +
        `Foydalanuvchilar: ${stats.totalUsers}\nTestlar: ${stats.totalQuizzes}\nUrinishlar: ${stats.totalAttempts}\n` +
        `Buyurtmalar: ${stats.totalOrders}\nDaromad: <b>${formatSom(stats.totalRevenue)}</b>${stats.totalStars ? `, ${stats.totalStars} Stars` : ''}\n\n` +
        `<b>Faol obunalar</b>\nStart: ${stats.activeSubscriptions.start}\nPro: ${stats.activeSubscriptions.pro}\nMaster: ${stats.activeSubscriptions.master}`;
      return sendTelegramMessage(botToken, chatId, statsMsg);
    }

    if (rawText.startsWith('/grant')) {
      const parts = rawText.split(/\s+/);
      const targetUserId = parts[1];
      const targetPlan = (parts[2] || 'pro').toLowerCase() as 'start' | 'pro' | 'master';
      const days = parseInt(parts[3]) || (PRICING_PLANS[targetPlan]?.durationDays || 30);

      if (!targetUserId || !['start', 'pro', 'master'].includes(targetPlan)) {
        return sendTelegramMessage(botToken, chatId, "Noto'g'ri format. Namunalar:\n<code>/grant 123456789 pro 30</code>\n<code>/grant 123456789 master 90</code>");
      }

      const res = activateSubscription(targetUserId, targetPlan, {
        source: 'admin_grant',
        grantedBy: String(user?.id || chatId),
        customDays: days
      });

      if (res.success) {
        addAuditLog(String(user?.id || chatId), 'grant_via_bot', 'user', targetUserId, { plan: targetPlan, days });
        const planName = PRICING_PLANS[targetPlan].name;
        sendTelegramMessage(botToken, targetUserId, giftText(planName, days));
        return sendTelegramMessage(botToken, chatId, `<code>${escapeHtml(targetUserId)}</code> ga ${escapeHtml(planName)} tarifi berildi, ${days} kun.`);
      } else {
        return sendTelegramMessage(botToken, chatId, escapeHtml(res.message || 'Obuna berilmadi.'));
      }
    }

    if (rawText.startsWith('/refund')) {
      const orderId = rawText.split(/\s+/)[1];
      if (!orderId) return sendTelegramMessage(botToken, chatId, 'Format: <code>/refund buyurtma-raqami</code>');
      const r = await refundStars(orderId, String(user?.id || chatId));
      if (r.ok) addAuditLog(String(user?.id || chatId), 'refund_stars', 'order', orderId);
      return sendTelegramMessage(botToken, chatId, escapeHtml(r.message));
    }

    if (rawText.startsWith('/revoke')) {
      const parts = rawText.split(/\s+/);
      const targetUserId = parts[1];
      if (!targetUserId) {
        return sendTelegramMessage(botToken, chatId, "Format: <code>/revoke 123456789</code>");
      }
      cancelUserSubscription(targetUserId, "Bot orqali admin bekor qildi");
      clearEntitlementsCache(targetUserId);
      addAuditLog(String(user?.id || chatId), 'revoke_via_bot', 'user', targetUserId);
      return sendTelegramMessage(botToken, chatId, `<code>${escapeHtml(targetUserId)}</code> obunasi bekor qilindi.`);
    }
  }

  // 5. Boshqa har qanday gap (fayl va usta javoblari src/bot/index.ts da)
  return send({
    text: `Test faylini shu yerga yuboring: ${FORMATS}. Boshqa imkoniyatlar: /yordam`,
    reply_markup: { inline_keyboard: keyboardRows<any>([[miniAppButton('/', msg.chat?.type, { text: 'Ilovani ochish', appUrl }), { text: 'Qanday ishlaydi?', callback_data: 's:how' }]]) },
  });
}

/** Admin obuna berganda odamga boradigan xabar */
export const giftText = (planName: string, days: number) => `<b>Sizga ${escapeHtml(planName)} tarifi berildi.</b>\nMuddati: ${days} kun. Imkoniyatlari: /hisobim`;

/** successful_payment: server tekshirib, buyurtmani yopadi va foydalanuvchiga xabar beradi. */
export async function onTelegramPaid(botToken: string, msg: any) {
  const res = handleSuccessfulPayment(msg.from?.id, msg.successful_payment);
  const chatId = msg.chat?.id ?? msg.from?.id;
  if (!res.success) {
    console.warn('[Telegram Payment] rad etildi:', res.message);
    return sendTelegramMessage(botToken, chatId, `To'lov qayta ishlanmadi: ${escapeHtml(res.message || 'xatolik')}. Biz bilan bog'lanish: /yordam`);
  }
  const { text, reply_markup } = paidScreen(res.order?.plan);
  return sendTelegramMessage(botToken, chatId, text, reply_markup);
}
