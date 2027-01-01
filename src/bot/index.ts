/**
 * Telegram bot (grammY). Webhook (production) yoki long-polling (development).
 *
 * v5/F7 qoidasi: bitta ish — bitta xabar. Tugma bosilsa yangi xabar yuborilmaydi, o'sha xabar yangilanadi (`show`).
 * Ustada odam matn yozsa, botning oldingi savoli o'chiriladi va keyingisi pastda chiqadi (`step`).
 * Fayl kelganda bitta xabar uch holatdan o'tadi: o'qilyapti, tekshirilyapti, test tayyor.
 *
 * Matnlar va tugmalar: cards.ts. Telegram quizi: chat-solve.ts, guruhdagisi: live-game.ts. Usta holati bazada (bot_sessions).
 * Karta tanlangan bo'lsa, chatga kelgan rasm to'lov cheki hisoblanadi (receipt).
 * To'lov, kirish, inline va admin buyruqlari telegram-bot.ts dagi ishlovchilarda.
 */
import { Bot, GrammyError, InlineKeyboard, InputFile, webhookCallback, type Context } from 'grammy';
import { env } from '../lib/env.ts';
import { escapeHtml } from '../lib/security.ts';
import { reportError, reportTelegramError } from '../lib/error-report.ts';
import { getSession, setSession, patchSession, clearSession } from '../lib/bot-state.ts';
import {
  getDatabase, upsertUser, getUser, getQuiz, getQuizBySlug, getQuizCard, getUserOrders, getUserQuizzes, getUserSavedQuizzes, searchPublicQuizzes,
  addAuditLog, clearBotBlocked, markBotBlocked, orderAwaitingProof, setQuizVisibility, type QuizRecord,
} from '../lib/db.ts';
import { getAbout } from '../lib/about.ts';
import { canViewQuiz, canEditQuiz } from '../lib/access.ts';
import { track } from '../lib/events.ts';
import { getReminder, setReminder } from '../lib/planner.ts';
import { mediaPath } from '../lib/media.ts';
import { joinByLink } from '../lib/referrals.ts';
import { isClosed, moveRooms, openRoom, setRoomMessage } from '../lib/rooms.ts';
import { FileParseError } from '../lib/file-parse.ts';
import { PROOF_EXTENSIONS } from '../lib/proofs.ts';
import { askedBy, saveSupport, supportWait, type SupportKind } from '../lib/support.ts';
import { PRICING_PLANS } from '../lib/plan-defaults.ts';
import { countReasons, mediaLines, mergeDraft } from '../../shared/draft.ts';
import { tooBigFile } from '../../shared/media.ts';
import { parseRoomParam, type RoomSetup } from '../../shared/exam.ts';
import { gateLeft, type GateAction } from '../../shared/gate.ts';
import { getEffectiveEntitlements } from '../lib/entitlements.ts';
import { countedOffer, redeemFreeDaysPromo } from '../lib/promos.ts';
import { promoFromText } from '../../shared/promo.ts';
import { momentText } from '../../shared/tashkent.ts';
import { autoMinutes, QuizCreationService, type DraftQuestion, type Visibility } from '../services/quiz-creation.service.ts';
import { handlePollAnswer, quizChoices, resumeChatSolve, startChatSolve, stopChatSolve } from './chat-solve.ts';
import { handleLiveVote, moveLive, openLive, personOf, pressLive, stopLive } from './live-game.ts';
import { LIVE_CLOSED, liveSetupScreen, parseLiveParam, parseLiveSetup, type LiveSetup } from './live-cards.ts';
import type { Host } from './send-question.ts';
import { botFeatures } from './buttons.ts';
import {
  aboutScreen, accountScreen, FORMATS, gateScreen, groupScreen, helpScreen, howScreen, inviteScreen, listScreen, NO_PICK, NO_TESTS, NOT_FOUND, orderPrice, parseSetup, partsScreen, paySupportScreen, plansScreen, promoDaysScreen, quizBegunScreen, quizScreen, quizSetupScreen, readyScreen, reminderOffScreen, ROOM_CLOSED, roomSetupScreen, sampleScreen, shareScreen, sizeLine, startScreen,
  UNREADABLE, VISIBILITY_TEXT, weakClosedText, type Screen, type View,
} from './cards.ts';
import { canAsk } from './poll.ts';
import { sampleQuiz } from './sample.ts';
import { UpdateQueue } from './update-queue.ts';
import { enqueueAiJob, onAiJobFinished, publicJobError } from '../services/ai-jobs.ts';
import { MANUAL_PAYMENT_CONFIG, receiveProof } from '../services/payments/manual.ts';
import { addHeld, gateFor, heldFiles, holdFiles, takeHeld, type HeldFile } from '../services/gate.ts';
import { answerPreCheckout } from '../services/payments/telegram.ts';
import { buildRoom, refreshRooms } from '../services/room-board.ts';
import * as legacy from '../services/telegram-bot.ts';

/** AI vazifasi tugaganda ishlatiladigan bot (bitta marta ro'yxatdan o'tadi). */
let jobBot: { api: Bot['api']; askName: (chatId: number | string, uid: string, questions: DraftQuestion[], notes: string[]) => Promise<void> } | null = null;
let jobHookRegistered = false;
function registerJobHook() {
  if (jobHookRegistered) return;
  jobHookRegistered = true;
  onAiJobFinished(async (job) => {
    if (job.source !== 'bot' || !job.chat_id || !jobBot) return;
    const cur = getSession(job.user_id);
    if (cur.state !== 'ai_wait' || cur.data.jobId !== job.id) return; // foydalanuvchi /cancel qilgan
    // Fonda tugagan ish yangi xabar bilan keladi (tahrirda telefon jiringlamaydi), "tayyorlayapman" xabari esa o'chadi
    if (cur.data.messageId) jobBot.api.deleteMessage(job.chat_id, cur.data.messageId).catch(() => {});
    if (job.status === 'done' && job.questions?.length) {
      await jobBot.askName(job.chat_id, job.user_id, job.questions, [
        ...(job.notice ? [job.notice] : []),
        ...(job.dropped ? [`AI javobidagi ${job.dropped} ta yaroqsiz yoki takror savol tashlandi.`] : []),
      ]);
    } else {
      clearSession(job.user_id);
      await jobBot.api.sendMessage(job.chat_id, `${escapeHtml(publicJobError(job) || 'AI test tuza olmadi.')}\nBu so'rov limitingizdan yechilmadi.`, html);
    }
  });
}

/** Eski versiyadagi pastki klaviatura yozuvlari. Klaviatura endi yuborilmaydi, lekin odamlarning telefonida turibdi va ishlashi kerak. */
export const MENU = {
  create: '➕ Test yaratish',
  library: '📚 Kutubxona',
  solve: '▶️ Yechish',
  plans: '💎 Obuna',
  profile: '👤 Profil',
} as const;

/** Telegram'dagi "Menyu" ro'yxati. /create, /cancel, /premium va /status ham ishlaydi, lekin bu yerda ko'rinmaydi. */
export const COMMANDS = [
  { command: 'start', description: 'Boshlash' },
  { command: 'testlarim', description: 'Mening testlarim' },
  { command: 'tariflar', description: 'Narxlar va imkoniyatlar' },
  { command: 'hisobim', description: 'Tarifim va bugungi limit' },
  { command: 'yordam', description: 'Yordam' },
];

const MAX_FILE_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024; // F0.7: web bilan bir xil chegara
const TIME_OPTIONS = [10, 20, 30, 45, 60];
const SIMPLE_ERROR = "Nimadir xato ketdi. Birozdan keyin qayta urinib ko'ring.";
const html = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
const plansButton = () => new InlineKeyboard().text('Tariflar', 'view_plans');
const cancelRow = (kb = new InlineKeyboard()) => kb.row().text('Bekor qilish', 'w:cancel');

interface BotOptions {
  token: string;
  appUrl: string;
  username?: string;
  /** Har chat uchun navbat (ishga tushganda). Berilmasa xabar shu zahoti, ketma-ket ishlanadi. */
  queue?: UpdateQueue;
}

/** Xabar qaysi navbatda turadi. Inline so'rov chatdagi faylni kutib qolmasin: uning navbati alohida. */
function queueKey(ctx: Context): string {
  if (ctx.inlineQuery) return `inline:${ctx.from?.id}`;
  // So'rovnoma javobida ctx.from bo'lmaydi. Har odamniki o'z navbatida: birovga savol yuborilguncha boshqalar kutmaydi
  return String(ctx.chat?.id ?? ctx.from?.id ?? ctx.pollAnswer?.user?.id ?? 'other');
}

export function createBot(opts: BotOptions & { botInfo?: any }): Bot {
  const { token, appUrl } = opts;
  const bot = new Bot(token, opts.botInfo ? { botInfo: opts.botInfo } : undefined);
  registerJobHook();
  // Token kimniki bo'lsa, nom ham o'shaniki: sozlamadagi nom boshqa botniki bo'lib qolsa, guruhdagi /start@bot buyrug'i javobsiz qolardi
  const botUsername = () => opts.username || (bot.isInited() ? bot.botInfo.username : env.TELEGRAM_BOT_USERNAME);

  const quizHost: Host = { api: bot.api, token, appUrl, get username() { return botUsername(); } };

  // ---------- yordamchilar ----------
  const uidOf = (ctx: Context) => String(ctx.from!.id);
  const viewOf = (ctx: Context): View => ({ uid: uidOf(ctx), appUrl, chatType: ctx.chat?.type, botUsername: botUsername() });
  const ack = (ctx: Context, alert?: string) => ctx.answerCallbackQuery(alert ? { text: alert, show_alert: true } : undefined).catch(() => {});

  const say = async (ctx: Context, { text, ...extra }: Screen) => (await ctx.reply(text, { ...html, ...extra })).message_id;

  /** Yuborilgan xabarni yangilaydi. Tahrirlab bo'lmasa (eski yoki o'chirilgan xabar), yangisini yuboradi. Ko'rinib turgan xabar raqamini qaytaradi. */
  async function edit(chatId: number, messageId: number, { text, ...extra }: Screen): Promise<number> {
    for (let attempt = 0; ; attempt++) {
      try {
        await bot.api.editMessageText(chatId, messageId, text, { ...html, ...extra });
        return messageId;
      } catch (e) {
        if (!(e instanceof GrammyError)) throw e;
        if (/not modified/i.test(e.description)) return messageId;
        const wait = e.parameters?.retry_after;
        if (wait && wait <= 5 && attempt === 0) { await new Promise((r) => setTimeout(r, wait * 1000)); continue; }
        return (await bot.api.sendMessage(chatId, text, { ...html, ...extra })).message_id;
      }
    }
  }

  /** Tugma bosilgan bo'lsa o'sha xabar yangilanadi, buyruq yoki matn kelgan bo'lsa yangi xabar yuboriladi. */
  async function show(ctx: Context, s: Screen): Promise<number> {
    const pressed = ctx.callbackQuery?.message;
    // Rasmli xabar matnga aylanmaydi: yangisi yuboriladi, rasmlisi o'chadi
    if (pressed && 'photo' in pressed && pressed.photo) {
      const id = await say(ctx, s);
      ctx.api.deleteMessage(pressed.chat.id, pressed.message_id).catch(() => {});
      return id;
    }
    return pressed ? edit(pressed.chat.id, pressed.message_id, s) : say(ctx, s);
  }

  /** Ustaning javob kutayotgan savoli: chat -> xabar raqami. Server qayta yonsa unutiladi, shunda eski savol o'chmay qoladi, xolos. */
  const asked = new Map<number, number>();
  function dropQuestion(ctx: Context) {
    const id = asked.get(ctx.chat!.id);
    asked.delete(ctx.chat!.id);
    if (id && id !== ctx.callbackQuery?.message?.message_id) ctx.api.deleteMessage(ctx.chat!.id, id).catch(() => {});
  }
  /** Ustaning navbatdagi savoli */
  async function step(ctx: Context, text: string, kb: InlineKeyboard | null = cancelRow()) {
    const id = await show(ctx, { text, ...(kb ? { reply_markup: kb } : {}) });
    dropQuestion(ctx);
    asked.set(ctx.chat!.id, id);
  }
  /** Usta tugadi yoki tashlab ketildi */
  function leave(ctx: Context) {
    clearSession(uidOf(ctx));
    dropQuestion(ctx);
  }

  /** Majburiy obuna (v6/F9.3): kerak bo'lsa, shu yerda so'raladi. true: odam hozircha to'xtadi */
  async function held(ctx: Context, action: Exclude<GateAction, 'file'>): Promise<boolean> {
    const chats = await gateFor(uidOf(ctx), action);
    if (!chats) return false;
    leave(ctx);
    await show(ctx, gateScreen(chats, action));
    return true;
  }

  if (opts.queue) {
    const queue = opts.queue;
    bot.use(async (ctx, next) => {
      // To'lovni tasdiqlashga 10 soniya bor: navbat kutmaydi
      if (ctx.preCheckoutQuery) return next();
      await queue.push(queueKey(ctx), next);
    });
  }

  // Kutilmagan xato: tafsiloti logga, odamga sodda gap
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (e: any) {
      reportTelegramError('Bot: xabarga javob', e);
      if (ctx.message || ctx.callbackQuery) await ctx.reply(SIMPLE_ERROR).catch(() => {});
    }
  });

  // ====================== MIDDLEWARE ======================
  /** Shu xabari bilan birinchi marta kelganlar: ularda eski klaviatura bo'lmaydi */
  const newcomers = new WeakSet<Context>();
  // Foydalanuvchini yozish + ban tekshiruvi
  bot.use(async (ctx, next) => {
    const from = ctx.from;
    if (from && !from.is_bot) {
      const inGroup = Boolean(ctx.chat && ctx.chat.type !== 'private');
      // Hisob odam botga yozsagina ochiladi. Guruhdagi gap va tugma bunga kirmaydi (v6/F8.3). So'rovnoma javobi bu yerga kelmaydi: unda ctx.from yo'q
      const wrote = !inGroup || Boolean(ctx.message?.text?.startsWith('/'));
      const known = Boolean(getUser(String(from.id)));
      if (!known && wrote) newcomers.add(ctx);
      if (known || wrote) upsertUser({ id: String(from.id), first_name: from.first_name || 'Foydalanuvchi', last_name: from.last_name, username: from.username, role: 'student' });
      // Botni bloklagan odam ham guruhda o'ynayveradi
      if (!inGroup) clearBotBlocked(String(from.id));
      const u: any = getUser(String(from.id));
      if (u?.is_banned) {
        if (ctx.callbackQuery) await ack(ctx, 'Hisobingiz bloklangan');
        else if (ctx.message) await say(ctx, { text: 'Hisobingiz bloklangan.' });
        return;
      }
    }
    await next();
  });

  // Guruh: bot begona suhbatga aralashmaydi, birovning testlari va hisobi u yerda ko'rinmaydi. Kelgan fayldan test ham yaratilmaydi.
  bot.use(async (ctx, next) => {
    if (!ctx.chat || ctx.chat.type === 'private') return next();
    if (ctx.callbackQuery) return /^(q:(pub|hide)|l:(in|go|x|stop|re)):/.test(ctx.callbackQuery.data || '') ? next() : void (await ack(ctx, 'Buni bot bilan shaxsiy chatda oching.'));
    if (ctx.message?.migrate_to_chat_id) {
      moveLive(ctx.chat.id, ctx.message.migrate_to_chat_id);
      return refreshRooms(token, moveRooms(ctx.chat.id, ctx.message.migrate_to_chat_id));
    }
    const command = /^\/([a-z]+)(?:@(\w+))?(?:\s+(\S+))?/i.exec(ctx.message?.text || '');
    if (!command || (command[2] && command[2].toLowerCase() !== botUsername().toLowerCase())) return;
    const name = command[1].toLowerCase();
    // Guruhning yashirin admini guruh nomidan yozadi
    if (name === 'stop') return stopLive(quizHost, ctx.chat.id, ctx.message?.sender_chat?.id === ctx.chat.id ? null : uidOf(ctx));
    const live = name === 'start' && parseLiveParam(command[3] || '');
    if (live) {
      const why = await openLiveHere(ctx, live);
      return void (why && (await say(ctx, { text: why })));
    }
    const invited = name === 'start' && parseRoomParam(command[3] || '');
    if (invited) return openRoomHere(ctx, invited.quizId, invited);
    if ([...COMMANDS.map((c) => c.command), 'create', 'premium', 'status', 'promokod'].includes(name)) await say(ctx, groupScreen(botUsername()));
  });

  /** Savolga javob (v6/F9.2): admin o'ziga kelgan savolga reply qiladi. Kimga borishini shu xabarning bazadagi yozuvi aytadi */
  bot.on('message', async (ctx, next) => {
    const to = ctx.message.reply_to_message;
    // Savol ostida /refund yozsa, bu buyruq: odamga bormaydi
    if (!to || ctx.message.text?.startsWith('/') || !env.ADMIN_TELEGRAM_IDS.includes(uidOf(ctx))) return next();
    const asked = askedBy(uidOf(ctx), to.message_id);
    if (!asked) return next();
    const { text, message_id } = ctx.message;
    const extra = {
      reply_parameters: { message_id: asked.user_message_id, allow_sending_without_reply: true },
      reply_markup: new InlineKeyboard().text('Savol yozish', 'a:new'),
    };
    try {
      // Rasm, ovoz va sarlavha bilan sig'maydigan uzun matn o'zicha ko'chiriladi
      if (text && text.length <= 4000) await bot.api.sendMessage(asked.user_id, `<b>Administrator javobi</b>\n\n${escapeHtml(text)}`, { ...html, ...extra });
      else await bot.api.copyMessage(asked.user_id, ctx.chat.id, message_id, extra);
    } catch (e: any) {
      const blocked = e instanceof GrammyError && e.error_code === 403;
      if (blocked) markBotBlocked(asked.user_id);
      else reportTelegramError('Bot: savolga javob', e);
      return void (await say(ctx, { text: blocked ? "Javob yetib bormadi: bu odam botni bloklagan." : 'Javob yetib bormadi. Birozdan keyin qayta yuboring.' }));
    }
    addAuditLog(uidOf(ctx), 'support_reply', 'user', asked.user_id);
    await say(ctx, { text: `Javob yuborildi: ${escapeHtml(getUser(asked.user_id)?.first_name || asked.user_id)}.` });
  });

  /**
   * Bot matn kutyapti: promokod yoki adminga savol. Chat -> nima va qaysi xabarda so'ralgan.
   * Usta holatiga tegmaydi: fonda tuzilayotgan AI testi yoki chala test yo'qolib qolmaydi
   */
  const waiting = new Map<number, { kind: 'promo' | 'ask'; id: number }>();
  /** Kutish tugadi. Odam yozib javob bergan bo'lsa, so'ralgan xabar ham o'chadi */
  function stopWaiting(ctx: Context) {
    const question = waiting.get(ctx.chat!.id)?.id;
    waiting.delete(ctx.chat!.id);
    if (question && !ctx.callbackQuery) ctx.api.deleteMessage(ctx.chat!.id, question).catch(() => {});
  }
  /** send: say berilsa, bosilgan xabar joyida qoladi */
  async function wait(ctx: Context, kind: 'promo' | 'ask', s: Screen, send = show) {
    const id = await send(ctx, s);
    if (waiting.has(ctx.chat!.id)) stopWaiting(ctx);
    waiting.set(ctx.chat!.id, { kind, id });
  }
  // Odam yozmay tugma bosdi, buyruq berdi yoki fayl yubordi: keyingi gapi kod yoki savol deb o'qilmasin
  bot.use((ctx, next) => {
    const m = ctx.message;
    if (!ctx.chat || !waiting.has(ctx.chat.id)) return next();
    // Savol o'rniga kelgan rasm to'lov cheki bo'lib ketmasin
    if (m && waiting.get(ctx.chat.id)!.kind === 'ask' && (m.photo || m.voice || m.audio || m.video || m.video_note)) return askQuestion(ctx, "Savolni matn bilan yozing. To'lov chekini yubormoqchi bo'lsangiz, avval «Bekor qilish» tugmasini bosing.");
    if (!m?.text || m.text.startsWith('/') || (Object.values(MENU) as string[]).includes(m.text)) waiting.delete(ctx.chat.id);
    return next();
  });

  /**
   * "Guruh xonasi ochish" tugmasi guruhni tanlatib, shu yerga /start@bot quiz_<id>[__<savol>_<daqiqa>] yuboradi. Xona shu guruhga bitta:
   * qayta ochilsa, reyting saqlanadi, xabar esa pastga yangidan tushadi va eskisi o'chadi.
   */
  async function openRoomHere(ctx: Context, quizId: string, { count, minutes }: RoomSetup) {
    const quiz = getQuizCard(quizId);
    // Guruhning yashirin admini GroupAnonymousBot nomidan yozadi: unda foydalanuvchi yozuvi yo'q
    const uid = ctx.from && !ctx.from.is_bot ? uidOf(ctx) : null;
    if (!quiz || quiz.visibility === 'private' || !quiz.total_questions || !canViewQuiz(quiz, { uid: uid ?? '' })) return void (await say(ctx, { text: ROOM_CLOSED }));
    const wanted = { count: count && count < quiz.total_questions ? count : undefined, minutes };
    const room = openRoom(quiz.id, ctx.chat!.id, uid, wanted);
    try {
      if (room.count !== (wanted.count ?? null) || room.minutes !== (wanted.minutes ?? null)) {
        await say(ctx, { text: "Bu testning xonasi shu guruhda oldin ochilgan va unga odam kirgan. Reyting buzilmasligi uchun sozlamasi o'zgarmadi." });
      }
      if (isClosed(room)) await say(ctx, { text: 'Bu testning xonasi shu guruhda yopilgan. Uni ochgan odam xona sahifasida muddatni uzaytirsa, yana natija qabul qilinadi.' });
      setRoomMessage(room.id, await say(ctx, buildRoom(room, { appUrl, botUsername: botUsername() })!));
      if (room.message_id) ctx.api.deleteMessage(ctx.chat!.id, room.message_id).catch(() => {});
    } catch (e) {
      if (!(e instanceof GrammyError) || !uid) throw e;
      console.warn('[Xona] guruhga yozilmadi:', e.description);
      await bot.api.sendMessage(uid, "Guruhga yoza olmadim. Guruh sozlamasida botga xabar yozishga ruxsat bering va xonani qayta oching.").catch(() => {});
    }
  }

  /** Guruhda jonli quiz: kutish xabari ochiladi. Bo'lmasa sababini qaytaradi */
  async function openLiveHere(ctx: Context, o: { quizId: string } & LiveSetup): Promise<string | null> {
    const by = ctx.from && !ctx.from.is_bot ? personOf(ctx.from) : null;
    try {
      return await openLive(quizHost, { chatId: ctx.chat!.id, by, ...o });
    } catch (e) {
      if (!(e instanceof GrammyError) || !by) throw e;
      console.warn('[Guruh quizi] guruhga yozilmadi:', e.description);
      await bot.api.sendMessage(by.id, "Guruhga yoza olmadim. Guruh sozlamasida botga xabar va so'rovnoma yuborishga ruxsat bering va qayta boshlang.").catch(() => {});
      return null;
    }
  }

  // ====================== BUYRUQLAR ======================
  const oldKeyboardGone = new Set<number>();
  /** Eski klaviaturani faqat yangi xabar olib tashlay oladi, shu xabar darhol o'chiriladi. */
  async function dropOldKeyboard(ctx: Context) {
    const chatId = ctx.chat!.id;
    if (newcomers.has(ctx) || oldKeyboardGone.has(chatId)) return;
    oldKeyboardGone.add(chatId);
    try {
      const m = await ctx.reply('Menyu yangilandi.', { reply_markup: { remove_keyboard: true }, disable_notification: true });
      await ctx.api.deleteMessage(chatId, m.message_id);
    } catch { /* javob allaqachon ketgan, klaviatura keyingi safar olinadi */ oldKeyboardGone.delete(chatId); }
  }

  const startOf = (ctx: Context) => startScreen(viewOf(ctx), ctx.from!.first_name);
  const myTests = (ctx: Context) => listScreen('Mening testlarim', getUserQuizzes(uidOf(ctx)), viewOf(ctx), {
    empty: NO_TESTS, more: '/',
    rows: [[{ text: 'Saqlanganlar', callback_data: 'b:saved' }, { text: 'Kutubxona', callback_data: 'b:public' }], [{ text: 'Orqaga', callback_data: 's:start' }]],
  });
  /** Buyruq va eski klaviatura tugmasi: chala usta yopiladi, javob bitta yangi xabar */
  const answer = (build: (ctx: Context) => Screen) => async (ctx: Context) => {
    leave(ctx);
    await say(ctx, build(ctx));
    await dropOldKeyboard(ctx);
  };

  bot.command('start', async (ctx, next) => {
    if (newcomers.has(ctx)) joinByLink(uidOf(ctx), String(ctx.match || '')); // ref_: do'stning havolasi bilan yangi kelgan odam
    const promo = /^promo_([\w-]+)$/.exec(String(ctx.match || ''));
    if (promo) return showPromo(ctx, promo[1]);
    // Birovning testi, xonasi va saytga kirish havolasi obuna so'ramaydi
    if (/^(?:ref_.*)?$/.test(String(ctx.match || '')) && (await held(ctx, 'start'))) return;
    if (ctx.match) return next(); // havola orqali: login_, q_, quiz_ (telegram-bot.ts)
    await answer(startOf)(ctx);
  });
  bot.command('testlarim', answer(myTests));
  bot.command(['tariflar', 'premium'], answer(() => plansScreen()));
  bot.command(['hisobim', 'status', 'profil'], answer((ctx) => accountScreen(uidOf(ctx), ctx.from!.first_name)));
  bot.command(['yordam', 'help'], answer((ctx) => helpScreen(viewOf(ctx))));
  bot.command('cancel', answer(() => ({ text: 'Bekor qilindi. Test uchun faylni shu yerga yuboring.' })));

  bot.command('stop', async (ctx) => {
    if (!(await stopChatSolve(quizHost, uidOf(ctx)))) await say(ctx, { text: "Hozir boshlangan quiz yo'q." });
  });

  // ====================== PROMOKOD (v6/F9.1) ======================
  const askPromo = (ctx: Context, text = 'Promokodni shu yerga yozing.') =>
    wait(ctx, 'promo', { text, reply_markup: new InlineKeyboard().text('Tariflar', 'view_plans').text('Bekor qilish', 's:start') });
  /** Kod nima berishi ko'rsatiladi, lekin sarflanmaydi. typed: odam kodni yozgan yoki havolani bosgan */
  async function showPromo(ctx: Context, code: string, typed = true) {
    const offer = countedOffer(uidOf(ctx), code, typed);
    stopWaiting(ctx);
    if (offer.valid === false) return offer.reason === 'tries' ? void (await show(ctx, { text: offer.message })) : askPromo(ctx, `${offer.message}\n\nBoshqa kod bo'lsa, shu yerga yozing.`);
    await show(ctx, offer.kind === 'days' ? promoDaysScreen(offer) : plansScreen(offer));
  }
  bot.command('promokod', async (ctx) => {
    const code = promoFromText(String(ctx.match || ''));
    return code ? showPromo(ctx, code) : askPromo(ctx);
  });
  // ask — kod so'raladi, see — chegirmali tariflar, use — bepul kun ochiladi
  bot.callbackQuery(/^p:(ask|see|use)(?::([A-Z0-9_-]{3,32}))?$/, async (ctx) => {
    const [, kind, code] = ctx.match as RegExpMatchArray;
    if (kind !== 'use' || !code) {
      await ack(ctx);
      return kind === 'see' && code ? showPromo(ctx, code, false) : askPromo(ctx);
    }
    // Ikki marta bosilsa, "Ochildi" degan xabar xato bilan almashmaydi: sabab oynachada chiqadi
    const offer = countedOffer(uidOf(ctx), code, false);
    const done = offer.valid === false ? { success: false, message: offer.message } : redeemFreeDaysPromo(uidOf(ctx), code);
    if (!done.success) return void (await ack(ctx, done.message));
    await ack(ctx);
    await show(ctx, { text: `<b>${escapeHtml(done.message)}</b>`, reply_markup: new InlineKeyboard().text('Hisobim', 'view_status') });
  });

  // ====================== LOYIHA MUALLIFI VA SAVOL (v6/F9.2) ======================
  /** Yuborilgan rasm Telegram'da qoladi: keyingi safar faylning o'zi emas, raqami ketadi */
  let sentPhoto = { file: '', id: '' };
  /** false: admin ko'rsatishni yoqmagan */
  async function showAbout(ctx: Context): Promise<boolean> {
    const about = getAbout();
    if (!about) return false;
    const { text, ...extra } = aboutScreen(about);
    const file = about.photo?.file;
    if (file) {
      try {
        const m = await ctx.replyWithPhoto(sentPhoto.file === file ? sentPhoto.id : new InputFile(mediaPath(file)!), { caption: text, parse_mode: 'HTML', ...extra });
        sentPhoto = { file, id: m.photo?.at(-1)?.file_id ?? '' };
        if (!sentPhoto.id) sentPhoto.file = '';
        if (ctx.callbackQuery?.message) ctx.api.deleteMessage(ctx.chat!.id, ctx.callbackQuery.message.message_id).catch(() => {});
        return true;
      } catch (e) {
        // Telegram rasmni olmadi: matni va tugmalari baribir ko'rinsin
        sentPhoto = { file: '', id: '' };
        reportTelegramError('Bot: muallif rasmi', e);
      }
    }
    await show(ctx, { text, ...extra });
    return true;
  }
  // O'chiq bo'lsa, boshqa noma'lum buyruq kabi javob beriladi
  bot.command('muallif', async (ctx, next) => void ((await showAbout(ctx)) || (await next())));

  const QUESTION_MAX = 3000;
  const askQuestion = (ctx: Context, text = 'Savolingizni bitta xabarda yozing. U administratorga boradi, javobi shu chatga keladi.', send = show) =>
    wait(ctx, 'ask', { text, reply_markup: new InlineKeyboard().text('Bekor qilish', 's:start') }, send);
  const tooSoon = (ms: number) => `Oldingi savolingiz administratorga yetgan. Yangisini ${Math.ceil(ms / 60_000)} daqiqadan keyin yozsangiz bo'ladi.`;

  // me: muallif, ask: savol, new: javob ostidagi tugma (javob o'chmasin, yangi xabar yuboriladi), help: Yordam ekrani
  bot.callbackQuery(/^a:(me|ask|new|help)$/, async (ctx) => {
    const kind = (ctx.match as RegExpMatchArray)[1];
    if (kind === 'help') { await ack(ctx); return void (await show(ctx, helpScreen(viewOf(ctx)))); }
    if (kind === 'me') {
      if (getAbout()) { await ack(ctx); return void (await showAbout(ctx)); }
      await ack(ctx, "Bu bo'lim yopilgan.");
      return void (await show(ctx, helpScreen(viewOf(ctx))));
    }
    const left = supportWait(uidOf(ctx), 'ask');
    if (!env.ADMIN_TELEGRAM_IDS.length || left) return void (await ack(ctx, left ? tooSoon(left) : "Hozir savol qabul qilinmayapti."));
    await ack(ctx);
    return askQuestion(ctx, undefined, kind === 'new' ? say : show);
  });

  /** Xabar hamma adminga boradi va kimning savoli ekani yozib qo'yiladi. false: hech kimga yetmadi */
  async function toAdmins(ctx: Context, kind: SupportKind, title: string, body: string): Promise<boolean> {
    const from = `${escapeHtml(ctx.from!.first_name)}${ctx.from!.username ? ` (@${escapeHtml(ctx.from!.username)})` : ''}, ID <code>${uidOf(ctx)}</code>`;
    const card = `<b>${title}</b>\n${from}\n${momentText(Date.now())}\n\n${body}`;
    const copies = await Promise.all(env.ADMIN_TELEGRAM_IDS.map((adminId) => bot.api.sendMessage(adminId, card, html).then((m) => ({ adminId, messageId: m.message_id }), () => null)));
    saveSupport({ user_id: uidOf(ctx), user_message_id: ctx.message!.message_id, kind }, copies.filter(Boolean) as { adminId: string; messageId: number }[]);
    return copies.some(Boolean);
  }
  async function sendQuestion(ctx: Context, text: string): Promise<void> {
    if (text.length > QUESTION_MAX) return askQuestion(ctx, `Savol ${QUESTION_MAX} belgidan oshmasin. Qisqaroq qilib yozing.`);
    const left = supportWait(uidOf(ctx), 'ask');
    if (!left && !(await toAdmins(ctx, 'ask', 'Savol', `${escapeHtml(text)}\n\nJavob berish uchun shu xabarga javob (reply) yozing.`))) return askQuestion(ctx, 'Savol yetib bormadi. Birozdan keyin qayta yuboring.');
    stopWaiting(ctx);
    await say(ctx, { text: left ? tooSoon(left) : 'Savolingiz administratorga yetdi. Javob shu chatga keladi.' });
  }

  // To'lov bo'yicha murojaat: o'sha yo'l, 10 daqiqada bittadan ko'p emas
  bot.command('paysupport', async (ctx) => {
    leave(ctx);
    const text = String(ctx.match || '').trim().slice(0, 2000);
    if (!text || !env.ADMIN_TELEGRAM_IDS.length) return void (await say(ctx, paySupportScreen(viewOf(ctx), env.ADMIN_TELEGRAM_IDS.length > 0)));
    const uid = uidOf(ctx);
    if (supportWait(uid, 'pay')) return void (await say(ctx, { text: 'Oldingi xabaringiz yetib borgan. Javobini shu yerda kuting.' }));
    const orders = getUserOrders(uid).slice(0, 3).map((o) => `<code>${o.id}</code> ${o.plan}, ${orderPrice(o)}, ${o.status}`);
    const body = `${escapeHtml(text)}\n\n${orders.length ? orders.join('\n') : "Buyurtmasi yo'q."}\n\nJavob berish uchun shu xabarga javob (reply) yozing. Stars'ni qaytarish: /refund va buyurtma raqami`;
    if (!(await toAdmins(ctx, 'pay', "To'lov bo'yicha murojaat", body))) return void (await say(ctx, { text: "Xabar yetib bormadi. Birozdan keyin qayta yuboring." }));
    await say(ctx, { text: 'Xabaringiz administratorga yetdi. Javob shu chatga keladi.' });
  });

  // Har eslatma ostidagi tugma
  bot.callbackQuery('r:off', async (ctx) => {
    await ack(ctx);
    setReminder(uidOf(ctx), false, getReminder(uidOf(ctx)).time);
    await show(ctx, reminderOffScreen());
  });

  const methods = () => cancelRow(
    new InlineKeyboard().text('Fayl', 'w:m:file').text('Matn', 'w:m:text').row().text('AI bilan', 'w:m:ai').text('Savolma-savol', 'w:m:manual').row().text("Telegram so'rovnomalaridan", 'w:m:poll'),
  );
  async function askMethod(ctx: Context) {
    if (await held(ctx, 'create')) return;
    leave(ctx);
    await step(ctx, '<b>Test yaratish</b>\n\nTest fayli bo\'lsa, uni shu yerga yuborsangiz kifoya. Boshqa usullar:', methods());
    if (!ctx.callbackQuery) await dropOldKeyboard(ctx);
  }
  bot.command('create', askMethod);
  bot.hears(MENU.create, askMethod);
  bot.hears(MENU.plans, answer(() => plansScreen()));
  bot.hears(MENU.profile, answer((ctx) => accountScreen(uidOf(ctx), ctx.from!.first_name)));
  bot.hears(MENU.library, answer(() => ({
    text: '<b>Kutubxona</b>',
    reply_markup: new InlineKeyboard().text('Mening testlarim', 'b:mine').row().text('Saqlanganlar', 'b:saved').text('Hamma testlar', 'b:public'),
  })));
  bot.hears(MENU.solve, async (ctx) => {
    leave(ctx);
    setSession(uidOf(ctx), 'solve_search', {});
    await step(ctx, "Test havolasini yoki nomidan bir so'z yuboring.", new InlineKeyboard().text('Mening testlarim', 'b:mine').text('Hamma testlar', 'b:public'));
    await dropOldKeyboard(ctx);
  });

  // Bosh xabardagi tugmalar
  bot.callbackQuery(/^s:/, async (ctx) => {
    await ack(ctx);
    const kind = ctx.callbackQuery.data.slice(2);
    if (kind === 'how') return void (await show(ctx, howScreen()));
    if (kind === 'sample') return void (await show(ctx, sampleScreen(sampleQuiz(autoMinutes), viewOf(ctx))));
    await show(ctx, startOf(ctx));
  });

  // ====================== FAYL ======================
  async function downloadFile(ctx: Context, fileId: string): Promise<Buffer> {
    const f = await ctx.api.getFile(fileId);
    if (!f.file_path) throw new Error('Fayl yo\'li olinmadi');
    const r = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`);
    if (!r.ok) throw new Error('Faylni yuklab bo\'lmadi');
    return Buffer.from(await r.arrayBuffer());
  }

  /** Chek rasmi. Tarif shu yerda ochilmaydi: buyurtma ko'rikka o'tadi, admin tasdiqlaydi. */
  async function receipt(ctx: Context, fileId: string, ext: string, size = 0): Promise<void> {
    const uid = uidOf(ctx);
    const order = orderAwaitingProof(uid);
    if (!order) {
      const waiting = getUserOrders(uid).some((o) => o.status === 'pending_review');
      return void (await say(ctx, waiting
        ? { text: 'Chekingiz tekshirilmoqda. Natijasini shu yerga yozamiz.' }
        : { text: `Rasmdan test tuzib bo'lmaydi. Faqat ${FORMATS} fayllarni o'qiyman.` + (MANUAL_PAYMENT_CONFIG.cardNumber ? "\n\nBu to'lov cheki bo'lsa, avval tarifni va kartaga o'tkazishni tanlang." : ''), reply_markup: plansButton() }));
    }
    if (size > MAX_FILE_BYTES) return void (await say(ctx, { text: `Rasm ${env.MAX_UPLOAD_MB} MB dan katta. Skrinshotni oddiy rasm qilib yuboring.` }));
    try {
      const r = receiveProof(order, await downloadFile(ctx, fileId), ext, { botToken: token, appUrl });
      await say(ctx, { text: r.ok === true
        ? `<b>Chek qabul qilindi.</b>\n${escapeHtml(PRICING_PLANS[order.plan].name)}, ${orderPrice(order)}\n\nAdministrator tekshirgach tarif ochiladi, shu yerga yozamiz.`
        : escapeHtml(r.message) });
    } catch (e: any) {
      reportTelegramError('Bot: chekni qabul qilish', e);
      await say(ctx, { text: "Rasmni yuklab bo'lmadi. Yana bir marta yuboring." });
    }
  }
  bot.on('message:photo', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    // Telegram bir necha o'lchamini beradi, oxirgisi eng kattasi
    const photo = ctx.message.photo.at(-1)!;
    await receipt(ctx, photo.file_id, 'jpg', photo.file_size);
  });

  bot.on('message:document', async (ctx) => {
    const doc = ctx.message.document;
    const fileName = doc.file_name || '';
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (ctx.chat.type === 'private' && PROOF_EXTENSIONS.includes(ext)) return receipt(ctx, doc.file_id, ext, doc.file_size);
    leave(ctx);
    if (ext === 'doc') return void (await say(ctx, { text: "Bu Word'ning eski formati. Faylni Word'da <b>.docx</b> qilib saqlang va qayta yuboring." }));
    if (!['docx', 'pdf', 'txt'].includes(ext)) return void (await say(ctx, { text: "Faqat <b>.docx</b>, <b>.pdf</b> va <b>.txt</b> fayllarni o'qiyman." }));
    if ((doc.file_size || 0) > MAX_FILE_BYTES) return void (await say(ctx, { text: tooBigFile(env.MAX_UPLOAD_MB) }));

    const uid = uidOf(ctx);
    const file: HeldFile = { id: doc.file_id, key: doc.file_unique_id, name: fileName, mime: doc.mime_type };
    const chats = await gateFor(uid, 'file');
    if (!chats) return readFiles(ctx, file);
    // Bir nechta fayl birdan kelsa, so'rov bitta xabar bo'lib turadi: oldingisi o'chadi
    const before = heldFiles(uid);
    const files = addHeld(before.files, file);
    holdFiles(uid, files, await say(ctx, gateScreen(chats, 'file', { files: files.length })));
    if (before.message) ctx.api.deleteMessage(ctx.chat.id, before.message).catch(() => {});
  });

  /** Obunani kutib turgan fayllar va hozir kelgani. Tugma bosilgan bo'lsa, birinchisi o'sha xabarning o'rnida o'qiladi */
  async function readFiles(ctx: Context, sent?: HeldFile): Promise<void> {
    const { files, message } = takeHeld(uidOf(ctx));
    let here = ctx.callbackQuery?.message?.message_id;
    if (message && message !== here) ctx.api.deleteMessage(ctx.chat!.id, message).catch(() => {});
    for (const f of sent ? addHeld(files, sent) : files) {
      await readFile(ctx, f, here);
      here = undefined;
    }
    if (!sent && !files.length) await show(ctx, { text: 'Test faylini shu yerga yuboring.' });
  }

  async function readFile(ctx: Context, file: HeldFile, here?: number): Promise<void> {
    const fileName = file.name;
    const label = escapeHtml(fileName);
    const reading = { text: `${label}\nO'qiyapman…` };
    const message = here ? await edit(ctx.chat!.id, here, reading) : await say(ctx, reading);
    const update = (s: Screen) => edit(ctx.chat!.id, message, s);
    try {
      const buf = await downloadFile(ctx, file.id);
      const d = await QuizCreationService.draftFromFile(buf, fileName, file.mime, { userId: uidOf(ctx) });
      if (!d.success) return void (await update({ text: `${label}\n\n${UNREADABLE}`, reply_markup: new InlineKeyboard().text('Qanday ishlaydi?', 's:how') }));
      const questions = mergeDraft(d.questions, d.review);
      track('file_upload', uidOf(ctx), { from: 'bot', questions: questions.length, unclear: d.review.length });
      await update({ text: `${label}\n${questions.length} ta savol topildi, javoblarni tekshiryapman…` });
      const done = publish(ctx, { title: fileName.replace(/\.[^/.]+$/, ''), questions, sourceType: 'hemis', time: 'auto' });
      // Tekshirilishi kerak bo'lgan savollar soni kartaning o'zida yozilgan, bu yerda butun faylga tegishli gaplar
      const notes = done.saved && d.fileNotes?.length ? `\n${escapeHtml(d.fileNotes.join(' '))}` : '';
      await update(notes ? { ...done.screen, text: done.screen.text + notes } : done.screen);
    } catch (e: any) {
      // Faqat odam uchun yozilgan xabar (FileParseError) ko'rsatiladi, qolgani logga
      const known = e instanceof FileParseError;
      if (!known) reportTelegramError("Bot: faylni o'qish", e);
      const reason = !known ? "Faylni o'qib bo'lmadi. Qayta yuboring yoki boshqa fayl tanlang."
        : e.code === 'PARSE_BUSY' ? "Hozir fayllar ko'p. Bir daqiqadan keyin qayta yuboring." : escapeHtml(e.message);
      await update({ text: `${label}\n\n${reason}` });
    }
  }

  // Majburiy obuna: "A'zo bo'ldim". To'xtagan joyidan davom etadi, a'zo bo'lmagan bo'lsa shu xabarning o'zi o'zgaradi
  bot.callbackQuery(/^g:(start|create|file)$/, async (ctx) => {
    const action = (ctx.match as RegExpMatchArray)[1] as GateAction;
    const chats = await gateFor(uidOf(ctx), action, { pressed: true });
    if (chats) {
      await ctx.answerCallbackQuery({ text: gateLeft(chats.map((c) => c.title)).slice(0, 200) }).catch(() => {});
      return void (await show(ctx, gateScreen(chats, action, { again: true, files: action === 'file' ? heldFiles(uidOf(ctx)).files.length : 0 })));
    }
    await ack(ctx);
    if (action === 'file') return readFiles(ctx);
    if (action === 'create') return askMethod(ctx);
    await show(ctx, startOf(ctx));
  });

  interface NewQuiz {
    title?: string;
    questions: DraftQuestion[];
    sourceType: 'hemis' | 'gemini' | 'manual';
    time: number | 'auto';
    category?: string;
    visibility?: Visibility;
  }
  /** Testni saqlaydi. "Test tayyor" yoki saqlanmagani sababi. */
  function publish(ctx: Context, { time, ...quiz }: NewQuiz): { saved: boolean; screen: Screen } {
    const res = QuizCreationService.publish({ userId: uidOf(ctx), timeLimitMinutes: time, temporary: true, ...quiz });
    if (!res.success || !res.quiz) return { saved: false, screen: { text: escapeHtml(res.message || 'Test saqlanmadi.'), ...(res.quizLimit ? { reply_markup: plansButton() } : {}) } };
    const parts = res.parts || [];
    return { saved: true, screen: parts.length > 1 ? partsScreen(parts, quiz.title || 'Test', res.notice || '', viewOf(ctx)) : readyScreen(res.quiz, viewOf(ctx), res.notice) };
  }

  // ====================== USTA (/create) ======================
  const categories = () => (getDatabase().prepare('SELECT name FROM categories WHERE is_active = 1 ORDER BY sort').all() as any[]).map((r) => r.name as string);

  /** Savollar tayyor, endi test nomi so'raladi */
  function draftScreen(uid: string, questions: DraftQuestion[], sourceType: NewQuiz['sourceType'], notes: string[] = []): Screen {
    setSession(uid, 'name', { questions, sourceType });
    const max = getEffectiveEntitlements(uid).entitlements.max_questions;
    const reasons = countReasons(questions);
    const unclear = reasons.answer;
    const lines = [
      `<b>${questions.filter((q) => !q.needsReview).length} ta savol tayyor</b>`,
      ...(unclear ? [`${unclear} ta savolda to'g'ri javob belgilanmagan. Test saqlangach, o'zingiz belgilaysiz.`] : []),
      ...mediaLines(reasons),
      ...notes.map(escapeHtml),
      ...(questions.length > max ? [`Tarifingizda bitta testga ${max} ta savol sig'adi, shuning uchun bir nechta testga bo'linadi.`] : []),
    ];
    return { text: `${lines.join('\n')}\n\nTest nomini yozing.`, reply_markup: new InlineKeyboard().text('Avtomatik nom', 'w:name:auto').text('Bekor qilish', 'w:cancel') };
  }
  async function askName(ctx: Context, questions: DraftQuestion[], sourceType: NewQuiz['sourceType'], notes?: string[]) {
    const s = draftScreen(uidOf(ctx), questions, sourceType, notes);
    await step(ctx, s.text, s.reply_markup as InlineKeyboard);
  }
  jobBot = {
    api: bot.api,
    askName: async (chatId, uid, questions, notes) => {
      const { text, ...extra } = draftScreen(uid, questions, 'gemini', notes);
      asked.set(Number(chatId), (await bot.api.sendMessage(chatId, text, { ...html, ...extra })).message_id);
    },
  };

  async function askCategory(ctx: Context) {
    const kb = new InlineKeyboard();
    categories().forEach((c, i) => { kb.text(c, `w:cat:${i}`); if (i % 2 === 1) kb.row(); });
    await step(ctx, 'Fan yoki kategoriyani tanlang.', kb);
  }
  async function askTime(ctx: Context) {
    const kb = new InlineKeyboard().text('Savol soniga qarab', 'w:time:auto').text('Vaqtsiz', 'w:time:0').row();
    TIME_OPTIONS.forEach((m) => kb.text(`${m} daqiqa`, `w:time:${m}`));
    await step(ctx, 'Imtihonga qancha vaqt beriladi?', kb.toFlowed(2));
  }
  async function askVisibility(ctx: Context) {
    const kb = new InlineKeyboard().text('Havola orqali', 'w:vis:unlisted').row().text('Faqat men', 'w:vis:private').row().text('Kutubxonada', 'w:vis:public');
    await step(ctx, "<b>Testni kim ochadi?</b>\n\nHavola orqali: havolani olganlar ochadi, qidiruvda chiqmaydi.\nFaqat men: boshqa hech kim ocholmaydi.\nKutubxonada: hamma qidirib topadi.", kb);
  }
  async function askSave(ctx: Context) {
    const d = getSession(uidOf(ctx)).data;
    const minutes = d.time === 'auto' ? autoMinutes(d.questions.length) : d.time;
    await step(ctx, `<b>${escapeHtml(d.title)}</b>\n${sizeLine(d.questions.length, minutes)}\n${escapeHtml(d.category)}\n${VISIBILITY_TEXT[d.visibility as Visibility]}`,
      new InlineKeyboard().text('Saqlash', 'w:pub').text('Bekor qilish', 'w:cancel'));
  }

  bot.callbackQuery(/^w:/, async (ctx) => {
    const uid = uidOf(ctx);
    const data = ctx.callbackQuery.data;
    await ack(ctx);
    const s = getSession(uid);

    if (data === 'w:cancel') {
      leave(ctx);
      return void (await show(ctx, { text: 'Bekor qilindi. Test uchun faylni shu yerga yuboring.' }));
    }
    if (data === 'w:new') return askMethod(ctx);

    if (data === 'w:m:file') { setSession(uid, 'await_file', {}); return step(ctx, 'Test faylini yuboring: .docx, .pdf yoki .txt.'); }
    if (data === 'w:m:text') { setSession(uid, 'await_text', {}); return step(ctx, `Test matnini yuboring. ${TEXT_SAMPLE}`); }
    if (data === 'w:m:ai') { setSession(uid, 'ai_prompt', {}); return step(ctx, 'Mavzuni yozing yoki matnni yuboring, AI shundan savol tuzadi.'); }
    if (data === 'w:m:manual') { setSession(uid, 'man_q', { questions: [] }); return step(ctx, '<b>1-savol</b> matnini yuboring.'); }
    if (data === 'w:m:poll') { setSession(uid, 'poll_collect', { questions: [], skipped: 0 }); return step(ctx, "Quiz turidagi so'rovnomalarni shu chatga uzating (forward). Tugagach «Tugatish» ni bosing.", pollKeyboard()); }

    if (data.startsWith('w:ai:n:') && s.state === 'ai_count') {
      const r = enqueueAiJob({ userId: uid, prompt: s.data.prompt, count: Number(data.slice(7)), source: 'bot', chatId: ctx.chat!.id });
      if (r.ok === false) {
        clearSession(uid);
        return void (await show(ctx, { text: escapeHtml(r.message), ...(r.code === 'QUOTA_EXCEEDED' ? { reply_markup: plansButton() } : {}) }));
      }
      setSession(uid, 'ai_wait', { jobId: r.job.id, messageId: ctx.callbackQuery.message?.message_id });
      return void (await show(ctx, { text: "AI savollarni fonda tuzyapti. Tayyor bo'lgach shu yerga yozaman, kutib turish shart emas.", reply_markup: cancelRow() }));
    }

    if (data === 'w:poll:done' && s.state === 'poll_collect') {
      if (!s.data.questions.length) return step(ctx, "Hali birorta so'rovnoma olinmadi. Quiz turidagi so'rovnomalarni shu chatga uzating.", pollKeyboard());
      return askName(ctx, s.data.questions, 'manual', s.data.skipped ? [`${s.data.skipped} ta so'rovnoma olinmadi: to'g'ri javobi ko'rinmaydi.`] : []);
    }

    // savolma-savol: to'g'ri variantni tanlash
    if (data.startsWith('w:man:c:') && s.state === 'man_correct') {
      const q: DraftQuestion = { question: s.data.cur.question, options: s.data.cur.options, correctAnswer: Number(data.slice(8)) };
      const questions = [...s.data.questions, q];
      setSession(uid, 'man_next', { questions });
      return step(ctx, `${questions.length}-savol qo'shildi.`, new InlineKeyboard().text('Yana savol', 'w:man:more').text('Tugatish', 'w:man:done'));
    }
    if (data === 'w:man:more' && s.state === 'man_next') {
      setSession(uid, 'man_q', { questions: s.data.questions });
      return step(ctx, `<b>${s.data.questions.length + 1}-savol</b> matnini yuboring.`);
    }
    if (data === 'w:man:done' && s.state === 'man_next') return askName(ctx, s.data.questions, 'manual');

    if (data === 'w:name:auto' && s.state === 'name') {
      patchSession(uid, { title: `Test (${s.data.questions.length} ta savol)` }, 'category');
      return askCategory(ctx);
    }
    if (data.startsWith('w:cat:') && s.state === 'category') {
      const category = categories()[Number(data.slice(6))];
      if (!category) return;
      patchSession(uid, { category }, 'time');
      return askTime(ctx);
    }
    if (data.startsWith('w:time:') && s.state === 'time') {
      const v = data.slice(7);
      patchSession(uid, { time: v === 'auto' ? 'auto' : Number(v) || 0 }, 'visibility');
      return askVisibility(ctx);
    }
    if (data.startsWith('w:vis:') && s.state === 'visibility') {
      const visibility = data.slice(6) as Visibility;
      if (!(visibility in VISIBILITY_TEXT)) return;
      patchSession(uid, { visibility }, 'confirm');
      return askSave(ctx);
    }
    if (data === 'w:pub' && s.state === 'confirm') {
      const { title, category, time, visibility, questions, sourceType } = s.data as NewQuiz;
      const { saved, screen } = publish(ctx, { title, category, time, visibility, questions, sourceType });
      // Savollar yo'qolmasin: odam joy bo'shatib yoki tarifni oshirib, shu yerdan qayta saqlaydi
      if (!saved) return step(ctx, screen.text, cancelRow(new InlineKeyboard().text('Qayta saqlash', 'w:pub').text('Tariflar', 'view_plans')));
      leave(ctx);
      return void (await show(ctx, screen));
    }

    // eskirgan tugma
    await show(ctx, { text: 'Bu tugma eskirgan. Qaytadan boshlash: /create' });
  });

  const TEXT_SAMPLE = 'Namuna:\n<pre>1. Poytaxt qaysi shahar?\nA) Toshkent\nB) Buxoro\nJavob: A</pre>';
  const pollKeyboard = () => cancelRow(new InlineKeyboard().text('Tugatish', 'w:poll:done'));

  // ====================== TEST KARTASI ======================
  const card = (ctx: Context, quiz: QuizRecord, note?: string) => quizScreen(quiz, viewOf(ctx), { note, back: ctx.chat?.type === 'private' ? 'b:mine' : undefined });

  bot.callbackQuery(/^q:(chat|share|room|pub|hide):/, async (ctx) => {
    const uid = uidOf(ctx);
    const [, kind, id] = ctx.callbackQuery.data.split(':');
    const quiz = getQuiz(id);
    if (!quiz || !canViewQuiz(quiz, { uid })) {
      await ack(ctx);
      return void (await show(ctx, { text: NOT_FOUND }));
    }
    // Oldingi versiya xabarlaridagi "Botda 10 ta savol" va "Yana 10 ta savol": sozlamasiz boshlanadi
    if (kind === 'chat') return void (await ack(ctx, (await startChatSolve(quizHost, uid, id)) ?? undefined));
    if (kind === 'share') {
      await ack(ctx);
      return void (await show(ctx, shareScreen(quiz, viewOf(ctx))));
    }
    if (kind === 'room') {
      await ack(ctx);
      const closed = quiz.visibility === 'private' || !quiz.total_questions;
      return void (await show(ctx, closed ? { text: ROOM_CLOSED } : roomSetupScreen(quiz, viewOf(ctx))));
    }
    if (!canEditQuiz(quiz, { uid })) return void (await ack(ctx, "Buni faqat test egasi o'zgartira oladi."));
    if (kind === 'pub' && !quiz.total_questions) return void (await ack(ctx, 'Avval kamida bitta savolning javobini belgilang.'));
    await ack(ctx);
    setQuizVisibility(quiz.id, kind === 'pub' ? 'public' : 'unlisted');
    await show(ctx, card(ctx, getQuiz(quiz.id)!, kind === 'pub' ? "Test kutubxonaga qo'shildi." : 'Test kutubxonadan olindi. Havolasi ishlaydi.'));
  });

  // Telegram quizi: s — sozlash, go — shu xabardan boshlash, re — yana shunday quiz, on — davom etish, end — yakunlash
  bot.callbackQuery(/^t:(s|go|re|on|end):/, async (ctx) => {
    const uid = uidOf(ctx);
    const [, kind, id, ...choice] = ctx.callbackQuery.data.split(':');
    if (kind === 'on' || kind === 'end') {
      // "To'xtatib turdim" xabarining ishi tugadi: pastda savol yoki natija chiqadi
      await ctx.deleteMessage().catch(() => {});
      const reason = kind === 'on' ? await resumeChatSolve(quizHost, uid, id) : (await stopChatSolve(quizHost, uid)) ? null : 'Bu quiz tugagan.';
      return void (await ack(ctx, reason ?? undefined));
    }
    const setup = parseSetup(choice);
    const quiz = getQuiz(id);
    if (!quiz || !canViewQuiz(quiz, { uid })) {
      await ack(ctx);
      return void (await show(ctx, { text: NOT_FOUND }));
    }
    if (kind === 's') {
      const choices = quizChoices(uid, quiz);
      if (setup.pick === 'weak' && !choices.weakOpen) return void (await ack(ctx, weakClosedText()));
      if (!choices[setup.pick]) return void (await ack(ctx, NO_PICK[setup.pick]));
      await ack(ctx);
      return void (await show(ctx, quizSetupScreen(quiz, setup, choices)));
    }
    const begun = kind === 'go' ? (total: number) => show(ctx, quizBegunScreen(quiz.title, total, setup.seconds)) : undefined;
    await ack(ctx, (await startChatSolve(quizHost, uid, id, setup, begun)) ?? undefined);
  });

  // Guruhda jonli quiz. Shaxsiy chatda: s, n — sozlash. Guruhda: in — tayyorman, go — boshlash, x — bekor qilish, stop — to'xtatish, re — yana o'ynash
  bot.callbackQuery(/^l:(s|n|in|go|x|stop|re):/, async (ctx) => {
    const [, kind, id, ...choice] = ctx.callbackQuery.data.split(':');
    const setup = parseLiveSetup(choice);
    if (kind === 's' || kind === 'n') {
      const quiz = getQuiz(id);
      const open = quiz && canViewQuiz(quiz, { uid: uidOf(ctx) });
      await ack(ctx);
      const s = !open ? { text: NOT_FOUND } : quiz.questions?.some(canAsk) ? liveSetupScreen(quiz, setup, viewOf(ctx)) : { text: LIVE_CLOSED };
      return void (await (kind === 's' ? show(ctx, s) : say(ctx, s)));
    }
    // Guruhdagi navbat bitta: "Tayyorman" bosganlar bir-birining javobini kutib turmasin
    const tell = (text?: string) => void ctx.answerCallbackQuery(text ? { text } : undefined).catch(() => {});
    if (!ctx.chat) return tell();
    // Test shu guruhda o'ynalgan: savollari ko'rinishiga rozilik olingan
    if (kind === 're') return tell((await openLiveHere(ctx, { quizId: id, ...setup, agreed: true })) ?? undefined);
    tell(await pressLive(quizHost, kind, Number(id), ctx.chat.id, personOf(ctx.from)));
  });

  bot.callbackQuery(/^b:/, async (ctx) => {
    await ack(ctx);
    leave(ctx);
    const uid = uidOf(ctx);
    const data = ctx.callbackQuery.data;
    const rows = [[{ text: 'Orqaga', callback_data: 'b:mine' }]];
    if (data === 'b:mine') return void (await show(ctx, myTests(ctx)));
    if (data === 'b:invite') return void (await show(ctx, inviteScreen(viewOf(ctx))));
    if (data === 'b:saved') return void (await show(ctx, listScreen('Saqlanganlar', getUserSavedQuizzes(uid), viewOf(ctx), { rows })));
    if (data === 'b:public') return void (await show(ctx, listScreen("Kutubxona, ko'p ochilganlar", searchPublicQuizzes({ sort: 'popular', limit: 8 }), viewOf(ctx), { rows })));
    if (data.startsWith('b:q:')) {
      const quiz = getQuiz(data.slice(4));
      await show(ctx, quiz && canViewQuiz(quiz, { uid }) ? card(ctx, quiz) : { text: NOT_FOUND, reply_markup: { inline_keyboard: rows } });
    }
  });

  bot.callbackQuery(['view_plans', 'view_status'], async (ctx) => {
    await ack(ctx);
    await show(ctx, ctx.callbackQuery.data === 'view_plans' ? plansScreen() : accountScreen(uidOf(ctx), ctx.from.first_name));
  });

  // To'lov, kirish va admin tugmalari
  bot.on('callback_query:data', async (ctx) => {
    await legacy.handleCallbackQuery(token, appUrl, ctx.callbackQuery);
  });

  // ====================== SO'ROVNOMA UZATISH ======================
  bot.on('message:poll', async (ctx) => {
    const uid = uidOf(ctx);
    const s = getSession(uid);
    if (s.state !== 'poll_collect') return void (await say(ctx, { text: "So'rovnomadan test tuzish uchun avval /create ni bosing va «Telegram so'rovnomalaridan» ni tanlang." }));
    const q = QuizCreationService.draftFromPoll(ctx.message.poll as any);
    if (!q) {
      patchSession(uid, { skipped: (s.data.skipped || 0) + 1 });
      return step(ctx, "Bu so'rovnoma o'tkazib yuborildi: quiz turida emas yoki to'g'ri javobi ko'rinmaydi.", pollKeyboard());
    }
    const questions = [...s.data.questions, q];
    patchSession(uid, { questions });
    await step(ctx, `${questions.length} ta savol olindi.`, pollKeyboard());
  });

  // ====================== MATN (holatga qarab) ======================
  bot.on('message:text', async (ctx, next) => {
    const uid = uidOf(ctx);
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return next();
    const asked = waiting.get(ctx.chat.id)?.kind;
    if (asked) return asked === 'promo' ? showPromo(ctx, promoFromText(text)) : sendQuestion(ctx, text);
    const s = getSession(uid);

    switch (s.state) {
      case 'await_text': {
        const r = QuizCreationService.draftFromText(text);
        if (!r.success) return step(ctx, `Bu matndan savol topa olmadik. ${TEXT_SAMPLE}`);
        return askName(ctx, mergeDraft(r.questions, r.review), 'hemis');
      }
      case 'ai_prompt':
        if (text.length < 3) return step(ctx, "Mavzu juda qisqa. To'liqroq yozing.");
        setSession(uid, 'ai_count', { prompt: text.slice(0, 8000) });
        return step(ctx, 'Nechta savol tuzilsin?', cancelRow(new InlineKeyboard().text('10', 'w:ai:n:10').text('20', 'w:ai:n:20').text('30', 'w:ai:n:30')));
      case 'man_q':
        if (text.length > 1000) return step(ctx, 'Savol juda uzun, 1000 belgidan oshmasin. Qaytadan yuboring.');
        setSession(uid, 'man_opts', { questions: s.data.questions, question: text });
        return step(ctx, 'Variantlarni yuboring: har qatorga bittadan, 2 tadan 6 tagacha.');
      case 'man_opts': {
        const options = text.split('\n').map((l) => l.replace(/^\s*[A-Fa-f][).]\s*/, '').trim()).filter(Boolean);
        if (options.length < 2 || options.length > 6) return step(ctx, "Variantlar soni 2 dan 6 gacha bo'lsin. Qaytadan yuboring.");
        setSession(uid, 'man_correct', { questions: s.data.questions, cur: { question: s.data.question, options } });
        const kb = new InlineKeyboard();
        options.forEach((o, i) => kb.text(`${String.fromCharCode(65 + i)}) ${o.slice(0, 30)}`, `w:man:c:${i}`).row());
        return step(ctx, "To'g'ri javobni tanlang.", kb);
      }
      case 'name':
        if (text.length < 2 || text.length > 200) return step(ctx, "Nom 2 dan 200 belgigacha bo'lsin. Qaytadan yozing.");
        patchSession(uid, { title: text }, 'category');
        return askCategory(ctx);
      case 'solve_search': {
        const m = /(?:\/q\/|startapp=|[?&]start=q_|quiz_|\/quiz\/)([\w-]{4,80})/.exec(text);
        const direct = getQuizBySlug(m ? m[1] : text);
        if (direct && canViewQuiz(direct, { uid })) {
          leave(ctx);
          return void (await say(ctx, card(ctx, direct)));
        }
        const found = searchPublicQuizzes({ q: text.slice(0, 80), limit: 8 });
        const s2 = listScreen(`«${text.slice(0, 40)}» bo'yicha`, found, viewOf(ctx), { empty: "Bunday test hali yo'q. Faylingiz bo'lsa, yuklang, guruhdoshlaringizga ham asqotadi." });
        return step(ctx, s2.text, (s2.reply_markup as InlineKeyboard) ?? null);
      }
      case 'await_file':
        return step(ctx, 'Test faylini yuboring: .docx, .pdf yoki .txt.');
      default:
        return next();
    }
  });

  // ====================== TO'LOV, INLINE, SO'ROVNOMA JAVOBI ======================
  bot.on('pre_checkout_query', async (ctx) => {
    await answerPreCheckout(token, ctx.preCheckoutQuery as any);
  });
  bot.on('message:successful_payment', async (ctx) => {
    await legacy.onTelegramPaid(token, ctx.message);
  });
  bot.on('poll_answer', async (ctx) => {
    const voter = ctx.pollAnswer.user;
    if (voter && (getUser(String(voter.id)) as any)?.is_banned) return;
    if (!handleLiveVote(ctx.pollAnswer as any)) await handlePollAnswer(quizHost, ctx.pollAnswer as any);
  });
  bot.on('inline_query', async (ctx) => {
    await legacy.handleInlineQuery(token, appUrl, ctx.inlineQuery);
  });

  // qolgan hamma xabar (admin buyruqlari, login va test havolalari, oddiy gap)
  bot.on('message', async (ctx) => {
    await legacy.handleBotMessage(token, appUrl, ctx.message);
  });

  bot.catch((err) => {
    reportTelegramError('Bot: xabarga javob', err.error);
  });

  return bot;
}

// ====================== ISHGA TUSHIRISH ======================
let activeBot: Bot | null = null;
let activeQueue: UpdateQueue | null = null;
const ALLOWED_UPDATES = ['message', 'callback_query', 'inline_query', 'poll_answer', 'pre_checkout_query'] as const;

export function getBot(): Bot | null {
  return activeBot;
}

export function botMode(): 'webhook' | 'polling' {
  if (env.TELEGRAM_MODE) return env.TELEGRAM_MODE;
  return env.isProduction && env.APP_URL.startsWith('https://') ? 'webhook' : 'polling';
}

/** Express uchun webhook ishlovchisi (secret_token sarlavhasi tekshiriladi). */
export function createWebhookHandler(bot: Bot) {
  return webhookCallback(bot, 'express', { secretToken: env.TELEGRAM_WEBHOOK_SECRET });
}

/** Botni sinxron yaratadi (server marshrutlarni ro'yxatdan o'tkazishi uchun). */
export function prepareBot(token: string, appUrl: string): Bot | null {
  if (!token) return null;
  if (!activeBot) {
    activeQueue = new UpdateQueue({ concurrency: 8 });
    activeBot = createBot({ token, appUrl, queue: activeQueue });
  }
  return activeBot;
}

/** Bot profili: buyruqlar ro'yxati va xabar maydoni yonidagi "Ochish" tugmasi. */
export async function setUpProfile(bot: Bot, appUrl: string, opts: { menuButton: boolean }): Promise<void> {
  botFeatures.inline = Boolean(bot.botInfo.supports_inline_queries);
  if (!botFeatures.inline) console.warn("[DIQQAT] Botda inline rejim o'chiq: @BotFather, /setinline. Ungacha \"Guruhga yuborish\" oddiy havola yuboradi.");
  await bot.api.setMyCommands(COMMANDS).catch((e) => console.warn("[Bot] buyruqlar ro'yxati o'rnatilmadi:", e.message));
  if (!opts.menuButton) return;
  await bot.api
    .setChatMenuButton({ menu_button: { type: 'web_app', text: 'Ochish', web_app: { url: appUrl } } })
    .catch((e) => console.warn("[Bot] menyu tugmasi o'rnatilmadi:", e.message));
}

/** Telegram bilan ulanadi: profil, webhook yoki polling. */
export async function launchBot(bot: Bot, appUrl: string): Promise<void> {
  await bot.init();
  if (bot.botInfo.username.toLowerCase() !== env.TELEGRAM_BOT_USERNAME.toLowerCase()) console.warn(`[DIQQAT] TELEGRAM_BOT_USERNAME=${env.TELEGRAM_BOT_USERNAME}, lekin token @${bot.botInfo.username} botiniki. Saytdagi havolalar boshqa botga olib boradi.`);
  botFeatures.mainApp = bot.botInfo.has_main_web_app;
  if (!botFeatures.mainApp && !env.TELEGRAM_MINI_APP_NAME) console.warn("[DIQQAT] Botning asosiy Mini App'i yo'q: @BotFather, Bot Settings, Configure Mini App. Ungacha guruhdagi tugma avval bot chatini ochadi.");
  if (!bot.botInfo.can_join_groups) console.warn("[DIQQAT] Botni guruhga qo'shib bo'lmaydi: @BotFather, /setjoingroups. Guruh xonasi ochilmaydi.");
  // Menyu tugmasi botning HAMMA foydalanuvchisiga o'zgaradi. Polling sinov uchun: manzil vaqtinchalik bo'lsa, tugma keyin ishlamay qolardi
  await setUpProfile(bot, appUrl, { menuButton: botMode() === 'webhook' && appUrl.startsWith('https://') });

  if (botMode() === 'webhook') {
    await bot.api.setWebhook(`${appUrl}/api/telegram/webhook`, { secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: [...ALLOWED_UPDATES] });
    console.log('Telegram bot: webhook rejimi');
  } else {
    await bot.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
    bot.start({ allowed_updates: [...ALLOWED_UPDATES], onStart: () => console.log('Telegram bot: polling rejimi') }).catch((e) => reportError("Bot to'xtab qoldi", e));
  }
}

export async function stopBot() {
  if (activeBot && botMode() === 'polling') await activeBot.stop().catch(() => {});
  // Boshlangan ishlar tugasin (yangi xabarni Telegram saqlab turadi)
  if (activeQueue && !(await activeQueue.close(5000))) console.warn('[Bot] navbatdagi ishlar 5 soniyada tugamadi');
  activeBot = null;
  activeQueue = null;
}
