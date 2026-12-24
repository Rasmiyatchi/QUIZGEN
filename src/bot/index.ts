/**
 * M4 — Telegram bot (grammY). Webhook (production) yoki long-polling (development).
 *
 * Menyu: ➕ Test yaratish · 📚 Kutubxona · ▶️ Yechish · 💎 Obuna · 👤 Profil
 * "Test yaratish" ustasi 5 usul: fayl, matn, AI, savol-savol, quiz-poll forward.
 * Usta holati bazada (bot_sessions). Test yaratish web bilan bir xil QuizCreationService orqali.
 * Eski buyruqlar (admin, to'lov, kirish, inline) telegram-bot.ts dagi ishlovchilarga o'tkaziladi.
 */
import { Bot, InlineKeyboard, Keyboard, webhookCallback, type Context } from 'grammy';
import { env } from '../lib/env.ts';
import { escapeHtml } from '../lib/security.ts';
import { getSession, setSession, patchSession, clearSession } from '../lib/bot-state.ts';
import {
  getDatabase, upsertUser, getUser, getQuiz, getQuizBySlug, getUserQuizzes, getUserSavedQuizzes, searchPublicQuizzes,
  clearBotBlocked, setQuizVisibility, type QuizRecord,
} from '../lib/db.ts';
import { canViewQuiz, canEditQuiz } from '../lib/access.ts';
import { FileParseError } from '../lib/file-parse.ts';
import { mergeDraft } from '../../shared/draft.ts';
import { getEffectiveEntitlements } from '../lib/entitlements.ts';
import { QuizCreationService, type DraftQuestion, type Visibility } from '../services/quiz-creation.service.ts';
import { startChatSolve, handlePollAnswer } from './chat-solve.ts';
import { miniAppButton, miniAppLink, keyboardRows, type ChatType } from './buttons.ts';
import { UpdateQueue } from './update-queue.ts';
import { enqueueAiJob, onAiJobFinished, publicJobError } from '../services/ai-jobs.ts';
import { answerPreCheckout } from '../services/payments/telegram.ts';
import * as legacy from '../services/telegram-bot.ts';

/** AI vazifasi tugaganda ishlatiladigan bot (bitta marta ro'yxatdan o'tadi). */
let jobBot: { api: Bot['api']; reportDraftTo: (...a: any[]) => Promise<void> } | null = null;
let jobHookRegistered = false;
function registerJobHook() {
  if (jobHookRegistered) return;
  jobHookRegistered = true;
  onAiJobFinished(async (job) => {
    if (job.source !== 'bot' || !job.chat_id || !jobBot) return;
    const cur = getSession(job.user_id);
    if (cur.state !== 'ai_wait' || cur.data.jobId !== job.id) return; // foydalanuvchi /cancel qilgan
    if (job.status === 'done' && job.questions?.length) {
      const extra = (job.notice ? `\n⚠️ ${escapeHtml(job.notice)}` : '')
        + (job.dropped ? `\n⚠️ AI javobidagi ${job.dropped} ta yaroqsiz/takror savol tashlandi.` : '');
      await jobBot.reportDraftTo(jobBot.api, job.chat_id, job.user_id, job.questions, 'gemini', undefined, extra);
    } else {
      clearSession(job.user_id);
      await jobBot.api.sendMessage(job.chat_id, `❌ ${escapeHtml(publicJobError(job) || '')}\nBu so'rov limitingizdan yechilmadi.`, { parse_mode: 'HTML' });
    }
  });
}

export const MENU = {
  create: '➕ Test yaratish',
  library: '📚 Kutubxona',
  solve: '▶️ Yechish',
  plans: '💎 Obuna',
  profile: '👤 Profil',
} as const;

const MAX_FILE_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024; // F0.7: web bilan bir xil chegara
const TIME_OPTIONS = [0, 10, 20, 30, 45, 60];
const VIS_LABEL: Record<Visibility, string> = { private: '🔒 Faqat men', unlisted: '🔗 Havola orqali', public: '🌍 Kutubxonada' };
const SIMPLE_ERROR = "⚠️ Nimadir xato ketdi. Birozdan keyin qayta urinib ko'ring.";
const timeLabel = (min: number | 'auto') => (min === 'auto' ? 'savol soniga qarab' : min === 0 ? 'cheklanmagan' : `${min} daqiqa`);

export function mainMenu() {
  return new Keyboard().text(MENU.create).text(MENU.library).row().text(MENU.solve).text(MENU.plans).row().text(MENU.profile).resized().persistent();
}

const html = { parse_mode: 'HTML' as const };

interface BotOptions {
  token: string;
  appUrl: string;
  username?: string;
  /** Har chat uchun navbat (ishga tushganda). Berilmasa xabar shu zahoti, ketma-ket ishlanadi. */
  queue?: UpdateQueue;
}

interface DraftReport {
  totalFound: number;
  warnings: string[];
  /** To'g'ri javobi ko'rinmagani uchun olinmagan pollar */
  skippedPolls?: number;
}

/** Xabar qaysi navbatda turadi. Inline so'rov chatdagi faylni kutib qolmasin: uning navbati alohida. */
function queueKey(ctx: Context): string {
  if (ctx.inlineQuery) return `inline:${ctx.from?.id}`;
  return String(ctx.chat?.id ?? ctx.from?.id ?? 'other');
}

export function createBot(opts: BotOptions & { botInfo?: any }): Bot {
  const { token, appUrl } = opts;
  const bot = new Bot(token, opts.botInfo ? { botInfo: opts.botInfo } : undefined);
  const https = appUrl.startsWith('https://');
  registerJobHook();
  const botUsername = () => opts.username || env.TELEGRAM_BOT_USERNAME || bot.botInfo?.username || 'quizgenrobot';

  // ---------- yordamchilar ----------
  const uidOf = (ctx: Context) => String(ctx.from!.id);
  const say = (ctx: Context, text: string, extra: Record<string, any> = {}) => ctx.reply(text, { ...html, ...extra });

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
      console.error(`[Bot] ${ctx.update.update_id}-xabar:`, e?.stack || e);
      if (ctx.message || ctx.callbackQuery) await ctx.reply(SIMPLE_ERROR).catch(() => {});
    }
  });

  function categories(): string[] {
    return (getDatabase().prepare('SELECT name FROM categories WHERE is_active = 1 ORDER BY sort').all() as any[]).map((r) => r.name);
  }

  async function sendMenu(ctx: Context, text = 'Bo\'limni tanlang 👇') {
    await say(ctx, text, { reply_markup: mainMenu() });
  }

  function methodKeyboard() {
    return new InlineKeyboard()
      .text('📄 Fayl (.docx/.txt/.pdf)', 'w:m:file').row()
      .text('📝 Matn joylash', 'w:m:text').row()
      .text('🤖 AI orqali', 'w:m:ai').row()
      .text('✍️ Savol-savol qo\'lda', 'w:m:manual').row()
      .text('📊 Quiz-poll forward', 'w:m:poll').row()
      .text('✖️ Bekor qilish', 'w:cancel');
  }

  async function showCreateMenu(ctx: Context) {
    clearSession(uidOf(ctx));
    await say(ctx, '➕ <b>Test yaratish</b>\n\nQaysi usulda yaratamiz?', { reply_markup: methodKeyboard() });
  }

  // ---------- savollar qoralamasi -> nom/kategoriya/vaqt/ko'rinish -> nashr ----------
  async function reportDraftTo(
    api: Bot['api'],
    chatId: number | string,
    uid: string,
    questions: DraftQuestion[],
    sourceType: 'hemis' | 'gemini' | 'manual',
    report?: DraftReport,
    extra = ''
  ) {
    setSession(uid, 'name', { questions, sourceType });
    const ent = getEffectiveEntitlements(uid).entitlements;
    const unsure = questions.filter((q) => q.needsReview).length;
    let msg = `✅ <b>${questions.length - unsure} ta savol</b> o'qildi.`;
    if (unsure) msg += `\n⚠️ ${unsure} ta savolda to'g'ri javob aniqlanmadi. Test saqlangach, javobini o'zingiz belgilaysiz. Unga qadar ular testda chiqmaydi.`;
    if (report) {
      msg += `\n📋 Topildi: ${report.totalFound}`;
      if (report.skippedPolls) msg += `\n⚠️ ${report.skippedPolls} ta poll o'tkazib yuborildi: to'g'ri javobi ko'rinmaydi.`;
      for (const w of report.warnings.slice(0, 4)) msg += `\n• ${escapeHtml(w)}`;
    }
    if (extra) msg += extra;
    if (questions.length > ent.max_questions) msg += `\n⚠️ Tarifingizda bir testda ${ent.max_questions} tagacha savol saqlanadi — ortig'i kesiladi.`;
    msg += `\n\n✏️ Endi <b>test nomini</b> yozing:`;
    await api.sendMessage(chatId, msg, { ...html, reply_markup: new InlineKeyboard().text('Avtomatik nom', 'w:name:auto').text('✖️ Bekor', 'w:cancel') });
  }

  const reportDraft = (
    ctx: Context,
    questions: DraftQuestion[],
    sourceType: 'hemis' | 'gemini' | 'manual',
    report?: DraftReport
  ) => reportDraftTo(ctx.api, ctx.chat!.id, uidOf(ctx), questions, sourceType, report);

  // AI fon vazifasi tugaganda natija chatga yuboriladi va usta davom etadi
  jobBot = { api: bot.api, reportDraftTo };

  async function askCategory(ctx: Context) {
    const cats = categories();
    const kb = new InlineKeyboard();
    cats.forEach((c, i) => { kb.text(c, `w:cat:${i}`); if (i % 2 === 1) kb.row(); });
    await say(ctx, '🗂 <b>Kategoriyani</b> tanlang:', { reply_markup: kb });
  }

  async function askTime(ctx: Context) {
    const kb = new InlineKeyboard();
    TIME_OPTIONS.forEach((m, i) => { kb.text(m === 0 ? 'Cheklanmagan' : `${m} daq`, `w:time:${m}`); if (i % 3 === 2) kb.row(); });
    kb.row().text('⚡ Avto (savol soniga qarab)', 'w:time:auto');
    await say(ctx, '⏱ <b>Vaqt chegarasi:</b>', { reply_markup: kb });
  }

  async function askVisibility(ctx: Context) {
    const kb = new InlineKeyboard()
      .text(VIS_LABEL.unlisted, 'w:vis:unlisted').row()
      .text(VIS_LABEL.private, 'w:vis:private').row()
      .text(VIS_LABEL.public, 'w:vis:public');
    await say(ctx, "👁 <b>Testni kim ochadi?</b>\n🔗 Havola orqali: havolani olganlar, kutubxonada ko'rinmaydi\n🔒 Faqat men: boshqa hech kim ocholmaydi\n🌍 Kutubxonada: hamma qidirib topadi", { reply_markup: kb });
  }

  async function askPublish(ctx: Context) {
    const d = getSession(uidOf(ctx)).data;
    await say(
      ctx,
      `📦 <b>Tayyor!</b>\n\n📖 Nom: <b>${escapeHtml(d.title)}</b>\n🗂 Kategoriya: ${escapeHtml(d.category)}\n⏱ Vaqt: ${timeLabel(d.time)}\n👁 Ko'rinish: ${VIS_LABEL[d.visibility as Visibility]}\n❓ Savollar: ${d.questions.length}`,
      { reply_markup: new InlineKeyboard().text('🚀 Nashr qilish', 'w:pub').text('✖️ Bekor', 'w:cancel') }
    );
  }

  function quizKeyboard(quiz: QuizRecord, isOwner: boolean, chatType?: ChatType) {
    const web = (text: string, path: string) => miniAppButton(path, chatType, { text, appUrl, botUsername: botUsername() });
    const cb = (text: string, data: string) => ({ text, callback_data: data });
    const solvable = Boolean(quiz.total_questions);
    const unsure = isOwner ? quiz.review_count || 0 : 0;
    const inLibrary = (quiz.visibility || 'public') === 'public';
    return {
      inline_keyboard: keyboardRows<any>([
        [solvable && web('▶️ Boshlash', `/quiz/${quiz.id}`)],
        [unsure > 0 && web(`✅ Javoblarni belgilash (${unsure})`, `/create?review=${quiz.id}`)],
        [solvable && cb('💬 Chatda yechish', `q:chat:${quiz.id}`), cb('🔗 Ulashish', `q:share:${quiz.id}`)],
        [isOwner && solvable && (inLibrary ? cb('📚 Kutubxonadan olish', `q:hide:${quiz.id}`) : cb("📚 Kutubxonaga qo'shish", `q:pub:${quiz.id}`))],
        [isOwner && web('✏️ Tahrirlash', `/editor/${quiz.id}`)],
      ]),
    };
  }

  async function sendQuizCard(ctx: Context, quiz: QuizRecord, header = '') {
    const isOwner = quiz.user_id === uidOf(ctx);
    const vis = (quiz.visibility || 'public') as Visibility;
    const text = `${header}📖 <b>${escapeHtml(quiz.title)}</b>\n❓ ${quiz.total_questions} ta savol · ${VIS_LABEL[vis]}` +
      (quiz.time_limit_minutes ? ` · ⏱ ${quiz.time_limit_minutes} daq` : '') +
      (isOwner && quiz.review_count ? `\n⚠️ ${quiz.review_count} ta savolning javobi belgilanmagan` : '') +
      (!https ? `\n🌐 ${appUrl}/quiz/${quiz.id}` : '');
    await say(ctx, text, { reply_markup: quizKeyboard(quiz, isOwner, ctx.chat?.type) });
  }

  async function finishPublish(ctx: Context) {
    const uid = uidOf(ctx);
    const d = getSession(uid).data;
    const timeLimit = d.time === 'auto' ? Math.max(5, Math.ceil(d.questions.length * 0.8)) : Number(d.time) || 0;
    const res = QuizCreationService.publish({
      userId: uid, title: d.title, category: d.category, timeLimitMinutes: timeLimit,
      visibility: d.visibility, questions: d.questions, sourceType: d.sourceType,
    });
    if (!res.success || !res.quiz) {
      await say(ctx, `❌ Nashr qilib bo'lmadi: ${escapeHtml(res.message || 'xatolik')}`);
      return;
    }
    clearSession(uid);
    const extra = res.truncated ? `\n⚠️ Tarif chegarasi sababli faqat ${res.max} ta savol saqlandi.` : '';
    await sendQuizCard(ctx, res.quiz, `🎉 <b>Test nashr qilindi!</b>${extra}\n\n`);
    await sendMenu(ctx, 'Yana nima qilamiz?');
  }

  // ---------- fayl yuklab olish ----------
  async function downloadFile(ctx: Context, fileId: string): Promise<Buffer> {
    const f = await ctx.api.getFile(fileId);
    if (!f.file_path) throw new Error('Fayl yo\'li olinmadi');
    const r = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`);
    if (!r.ok) throw new Error('Faylni yuklab bo\'lmadi');
    return Buffer.from(await r.arrayBuffer());
  }

  // ====================== MIDDLEWARE ======================
  // Foydalanuvchini yozish + ban tekshiruvi
  bot.use(async (ctx, next) => {
    const from = ctx.from;
    if (from && !from.is_bot) {
      upsertUser({ id: String(from.id), first_name: from.first_name || 'Foydalanuvchi', last_name: from.last_name, username: from.username, role: 'student' });
      clearBotBlocked(String(from.id));
      const u: any = getUser(String(from.id));
      if (u?.is_banned) {
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Hisobingiz bloklangan', show_alert: true }).catch(() => {});
        else if (ctx.message) await say(ctx, '🚫 Hisobingiz bloklangan.');
        return;
      }
    }
    await next();
  });

  // ====================== BUYRUQLAR ======================
  bot.command('cancel', async (ctx) => {
    clearSession(uidOf(ctx));
    await sendMenu(ctx, '✖️ Bekor qilindi.');
  });

  bot.command('start', async (ctx, next) => {
    if (ctx.match) return next(); // deep-link (login_, q_, quiz_) — eski ishlovchi
    clearSession(uidOf(ctx));
    await say(ctx, `Assalomu alaykum, <b>${escapeHtml(ctx.from!.first_name || '')}</b>! 👋\n\n<b>QUIZGEN</b> — testlarni yarating, ulashing va yeching.\nQuyidagi menyudan foydalaning 👇`, { reply_markup: mainMenu() });
  });

  bot.command('create', showCreateMenu);

  // ====================== MENYU ======================
  bot.hears(MENU.create, showCreateMenu);

  bot.hears(MENU.library, async (ctx) => {
    clearSession(uidOf(ctx));
    await say(ctx, '📚 <b>Kutubxona</b>', {
      reply_markup: new InlineKeyboard().text('📁 Mening testlarim', 'b:mine').row().text('⭐ Saqlanganlar', 'b:saved').row().text('🌍 Ommaviy testlar', 'b:public'),
    });
  });

  bot.hears(MENU.solve, async (ctx) => {
    setSession(uidOf(ctx), 'solve_search', {});
    await say(ctx, '▶️ <b>Yechish</b>\n\nTest <b>havolasi</b>, kodi yoki qidiruv so\'zini yuboring, yoki ro\'yxatdan tanlang:', {
      reply_markup: new InlineKeyboard().text('📁 Mening testlarim', 'b:mine').row().text('🌍 Ommaviy testlar', 'b:public'),
    });
  });

  bot.hears(MENU.plans, async (ctx) => {
    clearSession(uidOf(ctx));
    await legacy.sendPricingMenu(token, ctx.chat!.id, appUrl);
  });

  bot.hears(MENU.profile, async (ctx) => {
    clearSession(uidOf(ctx));
    await legacy.sendStatusMenu(token, ctx.chat!.id, ctx.from, appUrl);
  });

  // ====================== USTA: CALLBACKLAR ======================
  bot.callbackQuery(/^w:/, async (ctx) => {
    const uid = uidOf(ctx);
    const data = ctx.callbackQuery.data;
    await ctx.answerCallbackQuery().catch(() => {});
    const s = getSession(uid);

    if (data === 'w:cancel') {
      clearSession(uid);
      return sendMenu(ctx, '✖️ Bekor qilindi.');
    }
    if (data === 'w:new') return showCreateMenu(ctx);

    if (data.startsWith('w:m:')) {
      const m = data.slice(4);
      if (m === 'file') { setSession(uid, 'await_file', {}); return say(ctx, '📄 <b>.docx, .txt yoki .pdf</b> faylni yuboring (HEMIS shabloni).\n\nBekor qilish: /cancel'); }
      if (m === 'text') { setSession(uid, 'await_text', {}); return say(ctx, '📝 Test matnini yuboring (HEMIS: <code>++++ savol ==== variant ==== #to\'g\'ri</code> yoki <code>1. Savol A) … Javob: A</code>).\n\nBekor qilish: /cancel'); }
      if (m === 'ai') { setSession(uid, 'ai_prompt', {}); return say(ctx, '🤖 <b>Mavzu</b> yoki <b>matn</b> yuboring — AI shundan test tuzadi.\n\nBekor qilish: /cancel'); }
      if (m === 'manual') { setSession(uid, 'man_q', { questions: [] }); return say(ctx, '✍️ <b>1-savol</b> matnini yuboring.\n\nBekor qilish: /cancel'); }
      if (m === 'poll') { setSession(uid, 'poll_collect', { questions: [], skipped: 0 }); return say(ctx, '📊 Quiz-turdagi <b>pollarni shu chatga forward</b> qiling (bir nechta bo\'lishi mumkin). Tugagach "Tugatish" ni bosing.', { reply_markup: new InlineKeyboard().text('✅ Tugatish', 'w:poll:done').text('✖️ Bekor', 'w:cancel') }); }
    }

    if (data.startsWith('w:ai:n:') && s.state === 'ai_count') {
      const count = Number(data.slice(7));
      const r = enqueueAiJob({ userId: uid, prompt: s.data.prompt, count, source: 'bot', chatId: ctx.chat!.id });
      if (r.ok === false) {
        clearSession(uid);
        return say(ctx, `❌ ${escapeHtml(r.message)}`, r.code === 'QUOTA_EXCEEDED' ? { reply_markup: new InlineKeyboard().text('💎 Tarifni oshirish', 'view_plans') } : {});
      }
      setSession(uid, 'ai_wait', { jobId: r.job.id });
      return say(ctx, "⏳ AI test tayyorlamoqda (fonda). Tayyor bo'lgach shu yerga yuboraman — kutish shart emas.\n\nBekor qilish: /cancel");
    }

    if (data === 'w:poll:done' && s.state === 'poll_collect') {
      if (!s.data.questions.length) return say(ctx, '⚠️ Hali hech qanday quiz-poll qabul qilinmadi.');
      return reportDraft(ctx, s.data.questions, 'manual', { totalFound: s.data.questions.length + s.data.skipped, skippedPolls: s.data.skipped, warnings: [] });
    }

    // savol-savol: to'g'ri variantni tanlash
    if (data.startsWith('w:man:c:') && s.state === 'man_correct') {
      const idx = Number(data.slice(8));
      const q: DraftQuestion = { question: s.data.cur.question, options: s.data.cur.options, correctAnswer: idx };
      const questions = [...s.data.questions, q];
      setSession(uid, 'man_next', { questions });
      return say(ctx, `✅ ${questions.length}-savol qo'shildi.`, { reply_markup: new InlineKeyboard().text('➕ Yana savol', 'w:man:more').text('✅ Tugatish', 'w:man:done') });
    }
    if (data === 'w:man:more' && s.state === 'man_next') {
      setSession(uid, 'man_q', { questions: s.data.questions });
      return say(ctx, `✍️ <b>${s.data.questions.length + 1}-savol</b> matnini yuboring.`);
    }
    if (data === 'w:man:done' && s.state === 'man_next') return reportDraft(ctx, s.data.questions, 'manual');

    if (data === 'w:name:auto' && s.state === 'name') {
      patchSession(uid, { title: s.data.suggestedTitle || '' }, 'category');
      return askCategory(ctx);
    }
    if (data.startsWith('w:cat:') && s.state === 'category') {
      const cat = categories()[Number(data.slice(6))];
      if (!cat) return;
      patchSession(uid, { category: cat }, 'time');
      return askTime(ctx);
    }
    if (data.startsWith('w:time:') && s.state === 'time') {
      const v = data.slice(7);
      patchSession(uid, { time: v === 'auto' ? 'auto' : Number(v) }, 'visibility');
      return askVisibility(ctx);
    }
    if (data.startsWith('w:vis:') && s.state === 'visibility') {
      const vis = data.slice(6) as Visibility;
      if (!['private', 'unlisted', 'public'].includes(vis)) return;
      patchSession(uid, { visibility: vis }, 'confirm');
      const d = getSession(uid).data;
      if (!d.title) patchSession(uid, { title: `Test (${d.questions.length} ta savol)` });
      return askPublish(ctx);
    }
    if (data === 'w:pub' && s.state === 'confirm') return finishPublish(ctx);

    // eskirgan tugma
    return say(ctx, 'Bu tugma eskirgan. /create ni bosing.');
  });

  // ====================== TEST KARTASI TUGMALARI ======================
  bot.callbackQuery(/^q:(chat|share|pub|hide):/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    const [, kind, id] = ctx.callbackQuery.data.split(':');
    const quiz = getQuiz(id);
    if (!quiz || !canViewQuiz(quiz, { uid: uidOf(ctx) })) return say(ctx, 'Test topilmadi yoki yopiq.');
    if (kind === 'pub' || kind === 'hide') {
      if (!canEditQuiz(quiz, { uid: uidOf(ctx) })) return say(ctx, "Buni faqat test egasi o'zgartira oladi.");
      if (kind === 'pub' && !quiz.total_questions) return say(ctx, "Avval kamida bitta savolning javobini belgilang.");
      setQuizVisibility(quiz.id, kind === 'pub' ? 'public' : 'unlisted');
      const done = kind === 'pub'
        ? "📚 Test kutubxonaga qo'shildi. Endi uni hamma qidirib topadi.\n\n"
        : '🔗 Test kutubxonadan olindi. Havolasi ishlaydi.\n\n';
      return sendQuizCard(ctx, getQuiz(quiz.id)!, done);
    }
    if (kind === 'chat') {
      const err = await startChatSolve(ctx.api, ctx.chat!.id, ctx.from, id);
      if (err) await say(ctx, `⚠️ ${escapeHtml(err)}`);
      return;
    }
    const slug = quiz.slug || quiz.id;
    const vis = quiz.visibility || 'public';
    let text = `🔗 <b>Ulashish:</b> ${escapeHtml(quiz.title)}\n\n`;
    if (vis === 'private') text += "🔒 Test yopiq: havola faqat sizda ochiladi. Ulashish uchun testni kutubxonaga qo'shing yoki saytda \"Havola orqali\" ni tanlang.\n\n";
    const app = miniAppLink(`/q/${slug}`, botUsername());
    text += `🌐 Veb: ${appUrl}/q/${slug}\n🤖 Bot: https://t.me/${botUsername()}?start=q_${slug}${app ? `\n📱 Mini App: ${app}` : ''}`;
    await say(ctx, text);
  });

  // ====================== KUTUBXONA / YECHISH RO'YXATLARI ======================
  async function listQuizzes(ctx: Context, title: string, quizzes: any[]) {
    if (!quizzes.length) return say(ctx, `${title}\n\nHozircha bo'sh.`);
    const kb = new InlineKeyboard();
    quizzes.slice(0, 10).forEach((q) => kb.text(`${String(q.title).slice(0, 40)} (${q.total_questions})`, `b:q:${q.id}`).row());
    await say(ctx, title, { reply_markup: kb });
  }

  bot.callbackQuery(/^b:/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    const data = ctx.callbackQuery.data;
    const uid = uidOf(ctx);
    if (data === 'b:mine') return listQuizzes(ctx, '📁 <b>Mening testlarim</b>', getUserQuizzes(uid));
    if (data === 'b:saved') return listQuizzes(ctx, '⭐ <b>Saqlanganlar</b>', getUserSavedQuizzes(uid));
    if (data === 'b:public') return listQuizzes(ctx, '🌍 <b>Ommaviy testlar</b> (mashhur)', searchPublicQuizzes({ sort: 'popular', limit: 10 }));
    if (data.startsWith('b:q:')) {
      const quiz = getQuiz(data.slice(4));
      if (!quiz || !canViewQuiz(quiz, { uid })) return say(ctx, 'Test topilmadi yoki yopiq.');
      return sendQuizCard(ctx, quiz);
    }
  });

  // legacy ishlovchiga tegishli bo'lmagan "q:" / "b:" / "w:" dan tashqari barcha callbacklar
  bot.on('callback_query:data', async (ctx) => {
    await legacy.handleCallbackQuery(token, appUrl, ctx.callbackQuery);
  });

  // ====================== FAYL ======================
  bot.on('message:document', async (ctx) => {
    const uid = uidOf(ctx);
    const doc = ctx.message.document;
    const ext = (doc.file_name || '').split('.').pop()?.toLowerCase() || '';
    if (!['docx', 'txt', 'pdf'].includes(ext)) {
      return say(ctx, '⚠️ Faqat <b>.docx</b>, <b>.txt</b> yoki <b>.pdf</b> fayllarni qabul qilaman.');
    }
    if ((doc.file_size || 0) > MAX_FILE_BYTES) return say(ctx, `⚠️ Fayl hajmi ${env.MAX_UPLOAD_MB} MB dan oshmasligi kerak.`);
    const wait = await say(ctx, '⏳ Fayl o\'qilmoqda…');
    try {
      const buf = await downloadFile(ctx, doc.file_id);
      const r = await QuizCreationService.draftFromFile(buf, doc.file_name || `file.${ext}`, doc.mime_type);
      ctx.api.deleteMessage(ctx.chat.id, wait.message_id).catch(() => {});
      if (!r.success) {
        const warn = r.report.warnings.slice(0, 3).map((w) => `• ${escapeHtml(w)}`).join('\n');
        return say(ctx, `❌ ${escapeHtml(r.message || 'Fayl o\'qilmadi')}${warn ? '\n\n' + warn : ''}`);
      }
      const base = (doc.file_name || '').replace(/\.[^/.]+$/, '');
      await reportDraft(ctx, mergeDraft(r.questions, r.review), 'hemis', r.report);
      patchSession(uid, { suggestedTitle: base });
    } catch (e: any) {
      // Faqat odam uchun yozilgan xabar (FileParseError) ko'rsatiladi, qolgani logga
      if (!(e instanceof FileParseError)) console.error('[Bot] fayl:', e?.stack || e);
      await say(ctx, `❌ ${e instanceof FileParseError ? escapeHtml(e.message) : "Faylni o'qib bo'lmadi. Qayta yuboring yoki boshqa fayl tanlang."}`);
    }
  });

  // ====================== QUIZ-POLL FORWARD ======================
  bot.on('message:poll', async (ctx) => {
    const uid = uidOf(ctx);
    const s = getSession(uid);
    if (s.state !== 'poll_collect') return say(ctx, 'Pollni qabul qilish uchun avval ➕ Test yaratish → 📊 Quiz-poll forward ni tanlang.');
    const q = QuizCreationService.draftFromPoll(ctx.message.poll as any);
    if (!q) {
      patchSession(uid, { skipped: (s.data.skipped || 0) + 1 });
      return say(ctx, '⚠️ Bu poll o\'tkazib yuborildi: quiz turida emas yoki to\'g\'ri javobi ko\'rinmaydi (faqat shaxsiy chatda forward qilingan quiz-pollda ko\'rinadi).');
    }
    const questions = [...s.data.questions, q];
    patchSession(uid, { questions });
    await say(ctx, `✅ ${questions.length}-savol qabul qilindi.`, { reply_markup: new InlineKeyboard().text('✅ Tugatish', 'w:poll:done') });
  });

  // ====================== MATN (holatga qarab) ======================
  bot.on('message:text', async (ctx, next) => {
    const uid = uidOf(ctx);
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return next();
    const s = getSession(uid);

    switch (s.state) {
      case 'await_text': {
        const r = QuizCreationService.draftFromText(text);
        if (!r.success) return say(ctx, `❌ ${escapeHtml(r.message || '')}\n\nNamuna:\n<code>1. Poytaxt?\nA) Toshkent\nB) Buxoro\nJavob: A</code>`);
        return reportDraft(ctx, mergeDraft(r.questions, r.review), 'hemis', r.report);
      }
      case 'ai_prompt': {
        if (text.length < 3) return say(ctx, 'Mavzu juda qisqa.');
        setSession(uid, 'ai_count', { prompt: text.slice(0, 8000) });
        return say(ctx, '🔢 Nechta savol?', { reply_markup: new InlineKeyboard().text('10', 'w:ai:n:10').text('20', 'w:ai:n:20').text('30', 'w:ai:n:30') });
      }
      case 'man_q':
        if (text.length > 1000) return say(ctx, 'Savol juda uzun (1000 belgigacha).');
        setSession(uid, 'man_opts', { questions: s.data.questions, question: text });
        return say(ctx, '🔤 Endi <b>variantlarni</b> yuboring — har qatorga bittadan (2 tadan 6 tagacha).');
      case 'man_opts': {
        const options = text.split('\n').map((l) => l.replace(/^\s*[A-Fa-f][).]\s*/, '').trim()).filter(Boolean);
        if (options.length < 2 || options.length > 6) return say(ctx, '⚠️ Variantlar soni 2 dan 6 gacha bo\'lishi kerak. Qaytadan yuboring.');
        setSession(uid, 'man_correct', { questions: s.data.questions, cur: { question: s.data.question, options } });
        const kb = new InlineKeyboard();
        options.forEach((o, i) => kb.text(`${String.fromCharCode(65 + i)}) ${o.slice(0, 30)}`, `w:man:c:${i}`).row());
        return say(ctx, '✅ <b>To\'g\'ri javobni</b> tanlang:', { reply_markup: kb });
      }
      case 'name': {
        if (text.length < 2 || text.length > 200) return say(ctx, 'Nom 2–200 belgi bo\'lsin.');
        patchSession(uid, { title: text }, 'category');
        return askCategory(ctx);
      }
      case 'solve_search': {
        const m = /(?:\/q\/|startapp=|[?&]start=q_|quiz_|\/quiz\/)([\w-]{4,80})/.exec(text);
        const key = m ? m[1] : text;
        const direct = getQuizBySlug(key);
        if (direct && canViewQuiz(direct, { uid })) { clearSession(uid); return sendQuizCard(ctx, direct); }
        const found = searchPublicQuizzes({ q: text.slice(0, 80), limit: 8 });
        return listQuizzes(ctx, `🔎 <b>"${escapeHtml(text.slice(0, 40))}"</b> bo'yicha:`, found);
      }
      case 'await_file':
        return say(ctx, '📄 Iltimos, fayl yuboring (.docx/.txt/.pdf) yoki /cancel.');
      default:
        return next();
    }
  });

  // ====================== TO'LOV, INLINE, POLL JAVOBI ======================
  bot.on('pre_checkout_query', async (ctx) => {
    await answerPreCheckout(token, ctx.preCheckoutQuery as any);
  });
  bot.on('message:successful_payment', async (ctx) => {
    await legacy.onTelegramPaid(token, ctx.message);
  });
  bot.on('poll_answer', async (ctx) => {
    await handlePollAnswer(ctx.api, token, appUrl, ctx.pollAnswer as any);
  });
  bot.on('inline_query', async (ctx) => {
    await legacy.handleInlineQuery(token, appUrl, ctx.inlineQuery);
  });

  // qolgan hamma xabar (admin buyruqlari, login/deep-link, /premium, /status va h.k.) — eski ishlovchi
  bot.on('message', async (ctx) => {
    await legacy.handleBotMessage(token, appUrl, ctx.message);
  });

  bot.catch((err) => {
    console.error('[Bot] xatolik:', err.error instanceof Error ? err.error.message : err.error);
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

/** Telegram bilan ulanadi: buyruqlar, webhook yoki polling. */
export async function launchBot(bot: Bot, appUrl: string): Promise<void> {
  await bot.init();
  await bot.api
    .setMyCommands([
      { command: 'start', description: 'Bosh menyu' },
      { command: 'create', description: '➕ Test yaratish' },
      { command: 'cancel', description: '✖️ Bekor qilish' },
      { command: 'premium', description: '💎 Tariflar va obuna' },
      { command: 'status', description: '👤 Profil va limitlar' },
    ])
    .catch(() => {});

  if (botMode() === 'webhook') {
    await bot.api.setWebhook(`${appUrl}/api/telegram/webhook`, { secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: [...ALLOWED_UPDATES] });
    console.log('Telegram bot: webhook rejimi');
  } else {
    await bot.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
    bot.start({ allowed_updates: [...ALLOWED_UPDATES], onStart: () => console.log('Telegram bot: polling rejimi') }).catch((e) => console.warn("[Bot] polling to'xtadi:", e.message));
  }
}

export async function stopBot() {
  if (activeBot && botMode() === 'polling') await activeBot.stop().catch(() => {});
  // Boshlangan ishlar tugasin (yangi xabarni Telegram saqlab turadi)
  if (activeQueue && !(await activeQueue.close(5000))) console.warn('[Bot] navbatdagi ishlar 5 soniyada tugamadi');
  activeBot = null;
  activeQueue = null;
}
