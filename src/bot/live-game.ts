/**
 * v6/F8.3 — Guruhda jonli quiz: hamma bir vaqtda bir xil savolga javob beradi.
 *
 * Holat bazada (lib/live-games.ts). O'yin xabarlarini faqat taymer yuboradi (runLiveTimers, server.ts har soniyada chaqiradi):
 * tugma va javoblar bazaga yozadi, xolos. Shu sabab ikki joydan ikkita savol ketib qolmaydi va server istalgan paytda qayta yonishi mumkin.
 */
import type { User } from 'grammy/types';
import { canViewQuiz } from '../lib/access.ts';
import { getBotPoll } from '../lib/bot-quiz.ts';
import { getQuestion, getQuiz, getQuizCard, getUser } from '../lib/db.ts';
import { reportTelegramError } from '../lib/error-report.ts';
import { track } from '../lib/events.ts';
import { pickQuestions } from '../lib/exam-setup.ts';
import {
  addLiveAnswer, addReady, answersTo, askedInLive, countSent, createLive, dropLive, dueLive, getLive, hardestInLive, liveInChat, liveQuestionSent, liveRanking, moveLive,
  patchLive, pointLive, queueLive, readyIn, redrawSoon, runningLive, startQueued, waitedFor, waitForRoom, type LiveEnd, type LiveGame, type Person,
} from '../lib/live-games.ts';
import { buildOrder, resolveOrder } from '../lib/question-order.ts';
import type { Screen } from './cards.ts';
import { boardScreen, LIVE_BUSY, LIVE_CLOSED, LIVE_OVER, liveResultScreen, lobbyScreen, MIN_PLAYERS, type LiveSetup } from './live-cards.ts';
import { saveLiveAnswers } from './live-results.ts';
import { askParts, canAsk, type AskPart } from './poll.ts';
import { costOf, failureOf, html, sendPart, type Host } from './send-question.ts';

/** Serverda bir vaqtda ketadigan o'yinlar, qolgani navbatda turadi */
export const MAX_LIVE = 20;
const LOBBY_MS = 10 * 60_000;
/** Boshlangandan birinchi savolgacha va oraliq natijadan keyin */
const BREATH_MS = 3000;
/** Oxirgi soniyada berilgan javob yetib kelishi uchun */
const LATE_MS = 2000;
/** Hamma javob berdi: oxirgi odam ham to'g'ri javobni ko'rib olsin */
const HURRY_MS = 1500;
const RESEND_MS = 5000;
/** Kutish xabari shundan tez-tez yangilanmaydi */
const REDRAW_MS = 5000;
const BOARD_EVERY = 10;
const MAX_EMPTY = 3;
const MAX_REFUSED = 3;
const ADMINS_MS = 60_000;

export const personOf = (u: User): Person => ({ id: String(u.id), name: [...[u.first_name, u.last_name].filter(Boolean).join(' ').trim()].slice(0, 40).join('') || 'Talaba' });
const say = ({ api }: Host, chatId: string, { text, ...extra }: Screen) => api.sendMessage(chatId, text, { ...html, ...extra });

// ---------- Kim boshqaradi ----------

const admins = new Map<string, { ids: Set<string>; until: number }>();
/** Guruh adminlari. Ro'yxatni bot admin bo'lmasa ham oladi (getChatMember esa buni kafolatlamaydi) */
async function isAdmin({ api }: Host, chatId: string, userId: string): Promise<boolean> {
  let known = admins.get(chatId);
  if (!known || known.until < Date.now()) {
    try {
      known = { ids: new Set((await api.getChatAdministrators(chatId)).map((m) => String(m.user.id))), until: Date.now() + ADMINS_MS };
    } catch (e) {
      reportTelegramError('Guruh quizi: adminlar', e);
      return false;
    }
    if (admins.size > 500) admins.clear();
    admins.set(chatId, known);
  }
  return known.ids.has(userId);
}
/** To'xtatish: boshlagan odam yoki guruh admini */
const mayStop = (host: Host, g: LiveGame, userId: string) => userId === g.started_by || isAdmin(host, g.chat_id, userId);
/** Boshlash: faqat kutish xabarini ochgan odam. U guruhning yashirin admini bo'lsa, istalgan admin */
const mayStart = (host: Host, g: LiveGame, userId: string) => (g.started_by ? userId === g.started_by : isAdmin(host, g.chat_id, userId));

// ---------- Kutish xabari va tugmalar ----------

/** Guruhda kutish xabarini ochadi. Bo'lmasa sababini qaytaradi. by null: guruhning yashirin admini */
export async function openLive(host: Host, o: { chatId: number | string; quizId: string; by: Person | null } & LiveSetup): Promise<string | null> {
  const quiz = getQuiz(o.quizId);
  if (!quiz || !canViewQuiz(quiz, { uid: o.by?.id ?? '' }) || (quiz.visibility === 'private' && !o.agreed)) return LIVE_CLOSED;
  const ready = (quiz.questions || []).filter(canAsk);
  if (!ready.length) return LIVE_CLOSED;
  const before = liveInChat(o.chatId);
  if (before) {
    // O'zi ochgan kutish xabarini boshqa sozlama bilan qayta ochsa, eskisi almashadi
    if (before.status !== 'waiting' || !o.by || before.started_by !== o.by.id) return LIVE_BUSY;
    dropLive(before.id);
    if (before.lobby_id) host.api.deleteMessage(before.chat_id, before.lobby_id).catch(() => {});
  }
  // Tartib bir marta aralashtiriladi: savol ham, variantlar ham hammada bir xil
  const order = buildOrder(pickQuestions(ready, { count: Math.min(o.count, ready.length) }), true);
  const g = createLive({ chat_id: o.chatId, quiz_id: quiz.id, title: quiz.title, started_by: o.by?.id ?? null, starter_name: o.by?.name ?? null, question_order: order, seconds: o.seconds, next_at: Date.now() + LOBBY_MS });
  try {
    const { message_id } = await say(host, g.chat_id, lobbyScreen(g, 0));
    countSent(g.chat_id);
    patchLive(g.id, { lobby_id: message_id, drawn_at: Date.now() });
  } catch (e) {
    dropLive(g.id);
    throw e;
  }
  return null;
}

/** Guruhdagi o'yin tugmalari. Javob: bosgan odamga chiqadigan yozuv */
export async function pressLive(host: Host, kind: string, id: number, chatId: number | string, by: Person): Promise<string> {
  const g = getLive(id);
  if (!g || g.chat_id !== String(chatId)) return LIVE_OVER;
  const lobby = g.status === 'waiting' || g.status === 'queued';
  if (kind === 'in') {
    if (g.status === 'running') return "O'yin ketyapti: savolga javob bersangiz, qo'shilasiz.";
    if (!lobby) return LIVE_OVER;
    if (!addReady(id, by)) return "Siz ro'yxatdasiz. O'yin boshlanishini kuting.";
    redrawSoon(id, REDRAW_MS);
    return "Tayyorsiz. O'yin boshlanishini kuting.";
  }
  if (kind === 'go') {
    if (g.status !== 'waiting') return lobby ? 'Navbat kelishi bilan boshlanadi.' : g.status === 'running' ? "O'yin boshlangan." : LIVE_OVER;
    if (!(await mayStart(host, g, by.id))) return g.starter_name ? `O'yinni ${g.starter_name} boshlaydi.` : "O'yinni guruh admini boshlaydi.";
    if (readyIn(id) < MIN_PLAYERS) return `Kamida ${MIN_PLAYERS} kishi «Tayyorman» ni bosishi kerak.`;
    queueLive(id);
    startWaiting();
    return getLive(id)?.status === 'running' ? 'Boshlandi' : 'Navbatga turdingiz';
  }
  // x — kutish xabarini bekor qilish, stop — ketayotgan o'yinni to'xtatish
  if (!lobby && g.status !== 'running') return LIVE_OVER;
  if (!(await mayStop(host, g, by.id))) return "Buni o'yinni ochgan odam yoki guruh admini qila oladi.";
  return stop(id) ? "To'xtatildi" : LIVE_OVER;
}

function stop(id: number): boolean {
  const now = Date.now();
  return patchLive(id, { status: 'ending', ended: 'stop', next_at: now }, 'running')
    || (['waiting', 'queued'] as const).some((s) => patchLive(id, { status: 'cancelled', next_at: null, redraw_at: now }, s));
}

/** Guruhdagi /stop. by null: guruhning yashirin admini. Boshqalarga javob yozilmaydi: bot suhbatni to'ldirmaydi */
export async function stopLive(host: Host, chatId: number | string, by: string | null): Promise<void> {
  const g = liveInChat(chatId);
  if (g && (by === null || (await mayStop(host, g, by)))) stop(g.id);
}

export { moveLive };

// ---------- Javob ----------

/** poll_answer guruh o'yinidan bo'lsa true. Faqat hozirgi savolga birinchi javob olinadi, kechikkani hisobga kirmaydi */
export function handleLiveVote(pa: { poll_id: string; user?: User; option_ids: number[] }): boolean {
  const poll = getBotPoll(pa.poll_id);
  if (!poll?.game_id) return false;
  const g = getLive(poll.game_id);
  if (!pa.user || !pa.option_ids.length || g?.status !== 'running' || g.message_id === null || g.current_index !== poll.question_index) return true;
  const [option] = pa.option_ids;
  const ms = Math.min(Math.max(Date.now() - g.asked_at!, 0), g.seconds * 1000);
  if (!addLiveAnswer(g.id, personOf(pa.user), g.current_index, { option, correct: option === g.correct, ms })) return true;
  const hurry = Date.now() + HURRY_MS;
  if (g.next_at! > hurry && !waitedFor(g.id, g.current_index)) patchLive(g.id, { next_at: hurry }, 'running');
  return true;
}

// ---------- Taymer ----------

/** Navbatdagi o'yinlarga joy bo'lsa, boshlaydi */
function startWaiting(): void {
  for (const id of startQueued(MAX_LIVE - runningLive(), Date.now() + BREATH_MS)) {
    const g = getLive(id)!;
    track('live_start', knownUser(g.started_by), { quiz: g.quiz_id, count: g.question_order.length, seconds: g.seconds, people: readyIn(id) });
  }
}
const knownUser = (id: string | null) => (id && getUser(id) ? id : null);

/** Hozir xabari ketayotgan o'yinlar: keyingi soniyadagi chaqiruv o'sha savolni takrorlamasin */
const busy = new Set<number>();
export async function runLiveTimers(host: Host): Promise<void> {
  startWaiting();
  await Promise.all(dueLive(Date.now()).filter((id) => !busy.has(id)).map(async (id) => {
    busy.add(id);
    try {
      await advance(host, id);
    } catch (e) {
      // Kutilmagan xato: o'yin osilib qolmasin, birozdan keyin yana urinadi
      patchLive(id, { next_at: Date.now() + RESEND_MS });
      reportTelegramError('Guruh quizi', e);
    } finally {
      busy.delete(id);
    }
  }));
}

async function advance(host: Host, id: number): Promise<void> {
  const now = Date.now();
  const due = (g: LiveGame | undefined, status: LiveGame['status']) => g?.status === status && g.next_at !== null && g.next_at <= now;
  if (due(getLive(id), 'waiting')) patchLive(id, { status: 'cancelled', ended: 'expired', next_at: null, redraw_at: now }, 'waiting');
  const g = getLive(id);
  if (g?.redraw_at && g.redraw_at <= now) await redraw(host, g);
  if (due(getLive(id), 'running')) await nextQuestion(host, getLive(id)!);
  if (due(getLive(id), 'ending')) await showResult(host, getLive(id)!);
  if (due(getLive(id), 'saving')) await save(host, getLive(id)!);
}

async function redraw(host: Host, g: LiveGame): Promise<void> {
  const wait = waitForRoom(g.chat_id);
  if (wait) return void patchLive(g.id, { redraw_at: Date.now() + wait });
  // So'rovdan oldin yoziladi: tahrir ketayotganda bosilgan "Tayyorman" keyingisini so'raydi
  patchLive(g.id, { redraw_at: null, drawn_at: Date.now() });
  if (!g.lobby_id) return;
  const { text, ...extra } = lobbyScreen(g, readyIn(g.id));
  try {
    await host.api.editMessageText(g.chat_id, g.lobby_id, text, { ...html, ...extra });
    countSent(g.chat_id);
  } catch (e) {
    const why = failureOf(e);
    if (why.kind === 'wait' || why.kind === 'network') patchLive(g.id, { redraw_at: Date.now() + (why.kind === 'wait' ? why.ms : RESEND_MS) });
    // Xabar o'chirilgan yoki o'zgarmagan: o'yinga xalal bermaydi
  }
}

/** O'yin tugadi: natija shu qadamda yoki, guruh limiti to'lgan bo'lsa, birozdan keyin chiqadi */
const end = (id: number, ended: LiveEnd) => void patchLive(id, { status: 'ending', ended, next_at: Date.now() }, 'running');

async function nextQuestion(host: Host, g: LiveGame): Promise<void> {
  let { current_index: from, empty_run: empty } = g;
  if (g.message_id !== null) {
    closePoll(host, g);
    empty = answersTo(g.id, from) ? 0 : empty + 1;
    if (empty >= MAX_EMPTY) return end(g.id, 'empty');
    from++;
    if (!pointLive(g.id, from, empty, Date.now())) return;
  }
  const order = g.question_order;
  let refused = 0;
  for (let i = from; i < order.length; i++) {
    const question = getQuestion(order[i].id);
    // Test o'yin paytida tahrirlangan yoki o'chirilgan
    const asked = question && resolveOrder([question], [order[i]])[0];
    const parts = asked && askParts(asked, i, order.length);
    if (i !== from && !pointLive(g.id, i, empty, Date.now())) return;
    if (!parts) continue;
    const done = i === g.current_index && g.message_id === null ? g.parts_sent : 0;
    if (!done && (await board(host, g, i))) return;
    // Uzun savolning matni ham, so'rovnomasi ham birga sig'sin: matn chiqib, javoblari bir daqiqa kutilmasin
    const wait = waitForRoom(g.chat_id, costOf(parts.slice(done)));
    if (wait) return void patchLive(g.id, { next_at: Date.now() + wait }, 'running');
    try {
      return await deliver(host, g, i, parts, done, asked!.correct);
    } catch (e) {
      const why = failureOf(e);
      if (why.kind === 'wait') return void patchLive(g.id, { next_at: Date.now() + why.ms }, 'running');
      if (why.kind !== 'network') reportTelegramError('Guruh quizi: savol', e);
      if (why.kind === 'network') return void patchLive(g.id, { next_at: Date.now() + RESEND_MS }, 'running');
      if (why.kind === 'fatal') return end(g.id, 'gone');
      if (why.movedTo) {
        moveLive(g.chat_id, why.movedTo);
        return void patchLive(g.id, { next_at: Date.now() }, 'running');
      }
      if (++refused === MAX_REFUSED) return end(g.id, 'refused');
      g.app_only++;
      patchLive(g.id, { app_only: g.app_only });
    }
  }
  end(g.id, 'done');
}

async function deliver(host: Host, g: LiveGame, index: number, parts: AskPart[], done: number, correct: number): Promise<void> {
  for (let p = done; p < parts.length; p++) {
    const message = await sendPart(host.api, g.chat_id, parts[p], g.seconds);
    countSent(g.chat_id, costOf([parts[p]]));
    if (p < parts.length - 1) patchLive(g.id, { parts_sent: p + 1 }, 'running');
    else if (!liveQuestionSent(g, index, { id: message.poll!.id, messageId: message.message_id, correct }, Date.now() + g.seconds * 1000 + LATE_MS)) {
      await host.api.deleteMessage(g.chat_id, message.message_id).catch(() => {});
    }
  }
}

/** Vaqti tugamagan so'rovnoma yopiladi: endi berilgan javob hisobga kirmaydi. Vaqti tugaganini Telegram'ning o'zi yopadi */
function closePoll({ api }: Host, g: LiveGame): void {
  if (g.message_id !== null && Date.now() < g.asked_at! + g.seconds * 1000) api.stopPoll(g.chat_id, g.message_id).catch(() => {});
}

/** Har 10 savolda oraliq natija. Yangisi chiqsa, eskisi o'chadi: guruhda doim bitta. true: keyingi savol birozdan keyin */
async function board(host: Host, g: LiveGame, index: number): Promise<boolean> {
  if (Math.floor(index / BOARD_EVERY) <= Math.floor(g.board_at / BOARD_EVERY)) return false;
  const wait = waitForRoom(g.chat_id);
  if (wait) return patchLive(g.id, { next_at: Date.now() + wait }, 'running') || true;
  try {
    const { message_id } = await say(host, g.chat_id, boardScreen(g, askedInLive(g.id).length, liveRanking(g.id)));
    countSent(g.chat_id);
    if (g.board_id) host.api.deleteMessage(g.chat_id, g.board_id).catch(() => {});
    patchLive(g.id, { board_id: message_id, board_at: index });
    patchLive(g.id, { next_at: Date.now() + BREATH_MS }, 'running');
    return true;
  } catch (e) {
    const why = failureOf(e);
    if (why.kind === 'wait' || why.kind === 'network') return patchLive(g.id, { next_at: Date.now() + (why.kind === 'wait' ? why.ms : RESEND_MS) }, 'running') || true;
    // Oraliq natijasiz ham o'ynasa bo'ladi
    patchLive(g.id, { board_at: index });
    return false;
  }
}

async function showResult(host: Host, g: LiveGame): Promise<void> {
  closePoll(host, g);
  if (g.ended !== 'gone') {
    const wait = waitForRoom(g.chat_id);
    if (wait) return void patchLive(g.id, { next_at: Date.now() + wait });
    const quiz = getQuizCard(g.quiz_id);
    const screen = liveResultScreen(g, {
      asked: askedInLive(g.id).length, places: liveRanking(g.id), hardest: hardestInLive(g.id), open: Boolean(quiz && canViewQuiz(quiz, null)), gone: !quiz,
    }, { appUrl: host.appUrl, botUsername: host.username });
    try {
      await say(host, g.chat_id, screen);
      countSent(g.chat_id);
      if (g.board_id) host.api.deleteMessage(g.chat_id, g.board_id).catch(() => {});
    } catch (e) {
      const why = failureOf(e);
      if (why.kind === 'wait' || why.kind === 'network') return void patchLive(g.id, { next_at: Date.now() + (why.kind === 'wait' ? why.ms : RESEND_MS) });
      reportTelegramError('Guruh quizi: natija', e);
      if (why.kind === 'refused' && why.movedTo) return void moveLive(g.chat_id, why.movedTo);
    }
  }
  patchLive(g.id, { status: 'saving', next_at: Date.now(), message_id: null, redraw_at: Date.now() });
}

/** Javoblar hisobi bor odamlarning tarixiga yoziladi. Katta guruhda ham server to'xtab qolmasin: har odamdan keyin nafas beriladi */
async function save({ token }: Host, g: LiveGame): Promise<void> {
  const people = liveRanking(g.id);
  let saved = 0;
  for (const p of people) {
    await new Promise((r) => setImmediate(r));
    try {
      if (saveLiveAnswers(token, g, p.userId)) saved++;
    } catch (e) {
      reportTelegramError('Guruh quizi: tarixga yozish', e);
    }
  }
  patchLive(g.id, { status: 'done', next_at: null });
  track('live_finish', knownUser(g.started_by), { quiz: g.quiz_id, how: g.ended, asked: askedInLive(g.id).length, people: people.length, known: saved });
}
