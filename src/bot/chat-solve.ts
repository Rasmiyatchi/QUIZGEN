/**
 * Telegram quizi (v6/F8.2): test savollari shaxsiy chatga so'rovnoma (sendPoll, quiz) bo'lib bittadan keladi.
 *
 * Ball serverdagi urinishdan hisoblanadi, xatolar "Xatolarim"ga tushadi. Urinish turi alohida ('bot'): saytdagi imtihonga aralashmaydi.
 * Holat bazada (lib/bot-quiz.ts), jarayonda faqat hozir yuborilayotganlar ro'yxati turadi. Vaqtni bitta taymer sikli yuritadi:
 * server.ts har soniyada runQuizTimers() ni chaqiradi.
 */
import { GrammyError, HttpError, InputFile, type Api } from 'grammy';
import { abandonBotAttempts, createAttempt, getAttempt, getDatabase, getQuestion, getQuiz, getQuizCard, keepAsked, updateAttemptAnswers, type QuizRecord } from '../lib/db.ts';
import { canViewQuiz } from '../lib/access.ts';
import {
  activeBotQuiz, addAppOnly, askedIndexes, closeBotQuiz, dueBotQuizzes, getBotPoll, getBotQuiz, openBotQuiz, partSent, pauseBotQuiz, pointAt, questionSent, resendAt, setMissed,
  type BotQuiz,
} from '../lib/bot-quiz.ts';
import { getEffectiveEntitlements } from '../lib/entitlements.ts';
import { reportTelegramError } from '../lib/error-report.ts';
import { track } from '../lib/events.ts';
import { pickQuestions, seenCounts } from '../lib/exam-setup.ts';
import { mediaPath } from '../lib/media.ts';
import { listOpenMistakes } from '../lib/mistakes.ts';
import { buildOrder, resolveOrder, type OrderItem } from '../lib/question-order.ts';
import { finalizeAttempt } from '../routes/attempts.ts';
import type { PickOrder } from '../../shared/exam.ts';
import type { Img } from '../../shared/media.ts';
import { NO_PICK, NOT_FOUND, quizPausedScreen, quizResultScreen, weakClosedText, type QuizChoices, type QuizSetup, type Screen } from './cards.ts';
import { askParts, BOT_QUESTIONS, canAsk, type AskPart } from './poll.ts';

export interface Host { api: Api; token: string; appUrl: string }

/** Sozlamasiz boshlash: oldingi versiya xabarlaridagi "Botda 10 ta savol" tugmasi */
const QUICK: QuizSetup = { count: BOT_QUESTIONS, seconds: 0, pick: 'random' };
/** Ketma-ket shuncha savolni Telegram olmasa, sabab savolda emas: quiz to'xtab turadi */
const MAX_REFUSED = 3;
/** Vaqtsiz quizda savol kechasi bilan turib qolishi mumkin: sarflangan vaqtga bundan ko'pi qo'shilmaydi */
const LONGEST_THINK_MS = 5 * 60_000;

const html = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
const isAnswered = (given: (number | null)[], i: number) => (given[i] ?? -1) >= 0;
const say = ({ api }: Host, userId: string, { text, ...extra }: Screen) => api.sendMessage(userId, text, { ...html, ...extra });

// ---------- Savol yuborish ----------

class NoImage extends Error {}
/** Telegram rasm qilib oladigan o'lcham. Uzun formula kabi rasm fayl bo'lib ketadi: u ham ochiladi */
const isPhoto = ({ w, h }: Img) => w + h <= 10_000 && Math.max(w, h) <= 20 * Math.min(w, h);
function inputMedia(images: Img[]): { type: 'photo' | 'document'; media: InputFile }[] {
  // Bitta to'plamda rasm va fayl aralashmaydi
  const type = images.every(isPhoto) ? 'photo' : 'document';
  return images.map(({ file }) => {
    const path = mediaPath(file);
    if (!path) throw new NoImage('Savolning rasmi diskda yo\'q');
    return { type, media: new InputFile(path) };
  });
}

async function sendPart({ api }: Host, userId: string, part: AskPart, seconds: number): Promise<{ message_id: number; poll?: { id: string } }> {
  if (part.kind === 'text') return api.sendMessage(userId, part.html, html);
  if (part.kind === 'images') {
    const media = inputMedia(part.images);
    const caption = part.caption ? { caption: part.caption, parse_mode: 'HTML' as const } : {};
    if (media.length > 1) return (await api.sendMediaGroup(userId, [{ ...media[0], ...caption }, ...media.slice(1)] as any))[0];
    return media[0].type === 'photo' ? api.sendPhoto(userId, media[0].media, caption) : api.sendDocument(userId, media[0].media, caption);
  }
  const { question, options, ...rest } = part.poll;
  // grammY turlari Bot API'dan orqada: `correct_option_ids` va `media` ularda hali yo'q
  const extra = { type: 'quiz', is_anonymous: false, ...rest, ...(part.image && { media: inputMedia([part.image])[0] }), ...(seconds && { open_period: seconds }) };
  return api.sendPoll(userId, question, options, extra as any);
}

/** Hozir savoli yuborilayotgan quizlar: taymer va tugma bitta savolni ikki marta yubormasin */
const sending = new Set<string>();

/** `from` dan boshlab birinchi javobsiz savolni yuboradi. Savol qolmagan bo'lsa, quiz yakunlanadi. retry: uzilib qolgan yuborishning davomi. */
async function ask(host: Host, id: string, from: number, retry = false): Promise<void> {
  if (sending.has(id)) return;
  sending.add(id);
  try {
    const q = getBotQuiz(id);
    const attempt = getAttempt(id);
    if (!q || !attempt) return;
    const order = attempt.question_order as OrderItem[];
    let refused = 0;
    for (let i = from; i < order.length; i++) {
      if (isAnswered(attempt.answers_given, i)) continue;
      // Butun test emas, faqat navbatdagi savol o'qiladi. Test tahrirlanib, u olib tashlangan bo'lishi mumkin
      const question = getQuestion(order[i].id);
      if (!question) continue;
      try {
        const parts = askParts(resolveOrder([question], [order[i]])[0], i, order.length);
        if (!parts) { addAppOnly(id); continue; }
        const done = retry && i === from ? q.parts_sent : 0;
        pointAt(id, i, done);
        return await deliver(host, q, i, parts, done);
      } catch (e) {
        const wait = e instanceof GrammyError && e.parameters?.retry_after;
        if (wait) return resendAt(id, Date.now() + wait * 1000);
        // Tarmoq yoki Telegram'ning o'zi: savol joyida turadi, taymer qayta yuboradi
        if (e instanceof HttpError || (e instanceof GrammyError && e.error_code >= 500)) return reportTelegramError('Telegram quizi', e);
        if (!(e instanceof NoImage || (e instanceof GrammyError && e.error_code === 400))) {
          pauseBotQuiz(id, i);
          throw e;
        }
        reportTelegramError('Telegram quizi: savol', e);
        if (++refused === MAX_REFUSED) return await pause(host, q, i, "Savolni yuborib bo'lmadi.");
        addAppOnly(id);
      }
    }
    await finish(host, id, 'done');
  } finally {
    sending.delete(id);
  }
}

async function deliver(host: Host, q: BotQuiz, index: number, parts: AskPart[], done: number): Promise<void> {
  for (let p = done; p < parts.length; p++) {
    const message = await sendPart(host, q.user_id, parts[p], q.seconds);
    if (p < parts.length - 1) partSent(q.attempt_id, p + 1);
    else if (!questionSent(q, index, { id: message.poll!.id, messageId: message.message_id })) await host.api.deleteMessage(q.user_id, message.message_id).catch(() => {});
  }
}

// ---------- Boshlash va to'xtatish ----------

/** Tanlovga tushadigan savollar. appOnly: ulardan Telegram'ga sig'maydigani */
function poolOf(userId: string, quiz: QuizRecord, pick: PickOrder) {
  const db = getDatabase();
  const wrong = pick === 'weak' ? listOpenMistakes(db, userId, { quizId: quiz.id }).map((m) => m.question_id) : [];
  const open = new Set(wrong);
  const seen = pick === 'unseen' ? seenCounts(db, userId, [quiz.id]) : null;
  const pool = (quiz.questions || []).filter((q) => (pick === 'weak' ? open.has(String(q.id)) : !seen?.has(String(q.id))));
  const ready = pool.filter(canAsk);
  return { ready, wrong, appOnly: pool.length - ready.length };
}
const mayRetryWrong = (userId: string) => getEffectiveEntitlements(userId).entitlements.wrong_only;

/** Sozlash oynasidagi sonlar */
export function quizChoices(userId: string, quiz: QuizRecord): QuizChoices {
  const count = (pick: PickOrder) => poolOf(userId, quiz, pick).ready.length;
  const active = activeBotQuiz(userId);
  const attempt = active && getAttempt(active.attempt_id);
  return {
    random: count('random'), unseen: count('unseen'), weak: count('weak'), weakOpen: mayRetryWrong(userId),
    active: attempt ? { id: attempt.id, title: attempt.quiz_title || 'Test', at: `${active!.current_index}/${attempt.total}` } : null,
  };
}

/**
 * Quizni boshlaydi (shaxsiy chatda, chat raqami odamning raqami bilan bir xil). Boshlab bo'lmasa sababini qaytaradi.
 * Tugamagan quiz shu joyida yakunlanadi, berilgan javoblari saqlanadi. `begun` birinchi savoldan oldin chaqiriladi.
 */
export async function startChatSolve(host: Host, userId: string, quizId: string, setup = QUICK, begun?: (total: number) => Promise<unknown>): Promise<string | null> {
  const quiz = getQuiz(quizId);
  if (!quiz || !canViewQuiz(quiz, { uid: userId })) return NOT_FOUND;
  if (setup.pick === 'weak' && !mayRetryWrong(userId)) return weakClosedText();
  const { ready, wrong, appOnly } = poolOf(userId, quiz, setup.pick);
  if (!ready.length) return appOnly ? "Bu savollar Telegram quiziga sig'maydi. Ilovada yeching." : NO_PICK[setup.pick];

  const before = activeBotQuiz(userId);
  if (before) await finish(host, before.attempt_id, 'replaced');
  abandonBotAttempts(userId);
  const order = buildOrder(pickQuestions(ready, { count: setup.count || ready.length, pick: setup.pick }, { wrong }), true);
  // Telegram javobni darhol ko'rsatadi, shuning uchun bu imtihon emas, o'rganish
  const attempt = createAttempt({
    user_id: userId, quiz_id: quiz.id, mode: 'study', scope: 'bot', total: order.length, question_order: order, setup: { count: setup.count || undefined, pick: setup.pick },
  });
  openBotQuiz({ attempt_id: attempt.id, user_id: userId, seconds: setup.seconds, app_only: appOnly });
  track('quiz_start', userId, { quiz: quiz.id, mode: 'study', scope: 'bot' });
  track('tg_quiz_start', userId, { quiz: quiz.id, count: order.length, seconds: setup.seconds, pick: setup.pick });
  await begun?.(order.length);
  await ask(host, attempt.id, 0);
  return null;
}

/** To'xtab turgan yoki suhbatda yuqorida qolib ketgan savol pastga qayta tushadi */
export async function resumeChatSolve(host: Host, userId: string, attemptId: string): Promise<string | null> {
  const q = getBotQuiz(attemptId);
  if (!q || q.user_id !== userId) return 'Bu quiz tugagan.';
  if (q.message_id) host.api.deleteMessage(userId, q.message_id).catch(() => {});
  await ask(host, q.attempt_id, q.current_index);
  return null;
}

/** /stop: natija shu yergacha yechilganidan. false: boshlangan quiz yo'q */
export async function stopChatSolve(host: Host, userId: string): Promise<boolean> {
  const q = activeBotQuiz(userId);
  if (q) await finish(host, q.attempt_id, 'stop');
  return Boolean(q);
}

async function pause(host: Host, q: BotQuiz, index: number, why = "To'xtatib turdim."): Promise<void> {
  pauseBotQuiz(q.attempt_id, index);
  const attempt = getAttempt(q.attempt_id)!;
  await say(host, q.user_id, quizPausedScreen({ id: attempt.id, why, at: `${index}/${attempt.total}`, title: attempt.quiz_title || 'Test' })).catch((e) => reportTelegramError('Telegram quizi', e));
}

/**
 * Yakunlaydi. Erta to'xtaganda urinishda faqat so'ralgan savollar qoladi: 50 tadan 18 tasi yechilgan bo'lsa, natija 18 tadan.
 * Vaqtida javob berilmagani natijada javobsiz bo'lib turadi, xato hisoblanmaydi. Birorta javob bo'lmasa, urinish saqlanmaydi.
 */
async function finish(host: Host, id: string, how: 'done' | 'stop' | 'replaced'): Promise<void> {
  const q = getBotQuiz(id);
  const attempt = getAttempt(id);
  if (!q || !attempt) return;
  // Kutib turgan savol yopiladi: unga berilgan javob endi hisobga olinmasdi
  if (how !== 'done' && q.message_id) host.api.stopPoll(q.user_id, q.message_id).catch(() => {});
  const asked = askedIndexes(id).filter((i) => how === 'done' || i < q.current_index || isAnswered(attempt.answers_given, i));
  const answered = asked.filter((i) => isAnswered(attempt.answers_given, i)).length;
  let done: ReturnType<typeof finalizeAttempt> = null;
  if (answered) {
    const cut = asked.length < attempt.total ? keepAsked(attempt, asked) : attempt;
    done = finalizeAttempt(host.token, cut, cut.answers_given, Math.max(1, attempt.time_spent_seconds), 'completed', false);
  }
  closeBotQuiz(id);
  if (!done) abandonBotAttempts(q.user_id);
  track('tg_quiz_finish', q.user_id, { quiz: attempt.quiz_id, how, answered, total: attempt.total });
  if (how === 'replaced') return;

  const quiz = getQuizCard(attempt.quiz_id);
  if (!quiz) return void (await say(host, q.user_id, { text: "Bu test o'chirilgan." }));
  await say(host, q.user_id, quizResultScreen({
    quizId: quiz.id,
    title: quiz.title,
    score: done?.grade.score ?? 0,
    total: done?.grade.total ?? 0,
    blank: asked.length - answered,
    wrong: done?.grade.wrong.filter((w) => w.userAnswer >= 0).length ?? 0,
    stopped: how === 'stop' ? `${asked.length}/${attempt.total}` : null,
    appOnly: q.app_only,
    again: canViewQuiz(quiz, { uid: q.user_id }) ? { count: attempt.setup?.count ?? 0, seconds: q.seconds, pick: attempt.setup?.pick ?? 'random' } : null,
  }, host.appUrl));
}

// ---------- Javob va vaqt ----------

/** poll_answer: javobni saqlaydi va keyingi savolni yuboradi. Har savolga birinchi javob olinadi. */
export async function handlePollAnswer(host: Host, pa: { poll_id: string; user?: { id: number }; option_ids: number[] }): Promise<void> {
  if (!pa.user || !pa.option_ids.length) return; // ovoz qaytarib olindi
  const poll = getBotPoll(pa.poll_id);
  if (!poll || poll.user_id !== String(pa.user.id)) return;
  const attempt = getAttempt(poll.attempt_id);
  if (!attempt) {
    // Egasi testni o'chirsa, chala urinishlar ham o'chadi. Sababi bir marta aytiladi
    closeBotQuiz(poll.attempt_id);
    return void (await say(host, poll.user_id, { text: "Bu quiz tugagan: test o'chirilgan yoki yangi quiz boshlangan." }));
  }
  if (attempt.status !== 'in_progress') return;
  const i = poll.question_index;
  const q = getBotQuiz(attempt.id) ?? openBotQuiz({ attempt_id: attempt.id, user_id: poll.user_id, current: i });
  if (!isAnswered(attempt.answers_given, i)) {
    const answers = [...attempt.answers_given];
    answers[i] = pa.option_ids[0];
    // Vaqti o'tgan so'rovnomani Telegram yopadi. Demak kechikib kelgan javob ham vaqtida berilgan: server band yoki o'chiq bo'lgan
    updateAttemptAnswers(attempt.id, answers, attempt.time_spent_seconds + Math.round(Math.min(Date.now() - poll.created_at, LONGEST_THINK_MS) / 1000));
    setMissed(attempt.id, null);
  }
  // Joriy savoldan keyingisi ham bo'lishi mumkin: oldingi versiyaga qaytilganda u bu jadvaldagi o'rinni surmagan
  if (q.status === 'running' && i >= q.current_index) await ask(host, attempt.id, i + 1);
}

/** Vaqti kelgan quizlar: javobsiz savoldan keyingisiga o'tadi, uzilib qolgan yuborishni davom ettiradi */
export async function runQuizTimers(host: Host): Promise<void> {
  await Promise.all(dueBotQuizzes().map((q) => timeUp(host, q).catch((e) => reportTelegramError('Telegram quizi: vaqt', e))));
}
async function timeUp(host: Host, q: BotQuiz): Promise<void> {
  if (sending.has(q.attempt_id)) return;
  if (q.message_id === null) return ask(host, q.attempt_id, q.current_index, true);
  // Ketma-ket ikkinchi javobsiz savol: odam telefon yonida emas. Davom etganda ikkalasi qaytadan so'raladi
  if (q.missed_at !== null) return pause(host, q, q.missed_at);
  setMissed(q.attempt_id, q.current_index);
  await ask(host, q.attempt_id, q.current_index + 1);
}
