/**
 * "Botda 10 ta savol": testdan tasodifiy savollar Telegram so'rovnomasi (sendPoll, quiz) bo'lib ketma-ket keladi.
 * Ball serverdagi urinishdan hisoblanadi, xatolar "Xatolarim"ga tushadi. Urinish turi alohida ('bot'): saytdagi imtihonga aralashmaydi.
 * Holat bazada (bot_polls): poll_answer qaysi urinish va savolga tegishli ekani shu yerdan topiladi.
 */
import type { Api } from 'grammy';
import { abandonBotAttempts, createAttempt, getAttempt, getAttemptQuiz, getDatabase, getQuiz, updateAttemptAnswers } from '../lib/db.ts';
import { canViewQuiz } from '../lib/access.ts';
import { track } from '../lib/events.ts';
import { escapeHtml } from '../lib/security.ts';
import { buildOrder, resolveOrder } from '../lib/question-order.ts';
import { finalizeAttempt } from '../routes/attempts.ts';
import { keyboardRows, miniAppButton } from './buttons.ts';
import { NOT_FOUND } from './cards.ts';
import { BOT_QUESTIONS, botQuestionCount, buildPoll, fitsPoll } from './poll.ts';

async function sendQuestion(api: Api, userId: string, attemptId: string, index: number): Promise<boolean> {
  const attempt = getAttempt(attemptId);
  const quiz = attempt && getAttemptQuiz(attempt);
  const asked = quiz && resolveOrder(quiz.questions!, attempt!.question_order);
  const q = asked?.[index];
  if (!asked || !q?.question) return false;
  const { question, options, ...rest } = buildPoll({ question: q.question.question, options: q.options, correct: q.correct, explanation: q.question.explanation }, index, asked.length);
  // grammY turlari Bot API'dan orqada: `correct_option_ids` ularda hali yo'q
  const msg = await api.sendPoll(userId, question, options, { type: 'quiz', is_anonymous: false, ...rest } as any);
  getDatabase()
    .prepare('INSERT OR REPLACE INTO bot_polls (poll_id, user_id, attempt_id, question_index, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(msg.poll.id, userId, attemptId, index, Date.now());
  return true;
}

/** Mashqni boshlaydi (shaxsiy chatda, chat raqami odamning raqami bilan bir xil). Boshlab bo'lmasa sababini qaytaradi. */
export async function startChatSolve(api: Api, userId: string, quizId: string): Promise<string | null> {
  const quiz = getQuiz(quizId);
  if (!quiz || !canViewQuiz(quiz, { uid: userId })) return NOT_FOUND;
  const fit = (quiz.questions || []).filter(fitsPoll);
  if (!fit.length) return "Bu testning savollari Telegram so'rovnomasiga sig'maydi. Ilovada yeching.";
  const order = buildOrder(fit, true).slice(0, BOT_QUESTIONS);
  abandonBotAttempts(userId);
  // Telegram javobni darhol ko'rsatadi, shuning uchun bu imtihon emas, o'rganish
  const attempt = createAttempt({ user_id: userId, quiz_id: quiz.id, mode: 'study', scope: 'bot', total: order.length, question_order: order });
  track('quiz_start', userId, { quiz: quiz.id, mode: 'study', scope: 'bot' });
  await sendQuestion(api, userId, attempt.id, 0);
  return null;
}

/** poll_answer: javobni saqlaydi, keyingi savolni yuboradi, oxirida bitta xulosa yozadi. */
export async function handlePollAnswer(api: Api, botToken: string, appUrl: string, pa: { poll_id: string; user?: { id: number }; option_ids: number[] }) {
  if (!pa.user || !pa.option_ids.length) return; // ovoz qaytarib olindi
  const row = getDatabase().prepare('SELECT * FROM bot_polls WHERE poll_id = ?').get(pa.poll_id) as any;
  if (!row || row.user_id !== String(pa.user.id)) return;
  const attempt = getAttempt(row.attempt_id);
  if (!attempt || attempt.status !== 'in_progress') return;

  const answers = [...attempt.answers_given];
  if ((answers[row.question_index] ?? -1) >= 0) return; // takroriy javob
  answers[row.question_index] = pa.option_ids[0];
  updateAttemptAnswers(attempt.id, answers);

  // Savol shu orada testdan olib tashlangan bo'lsa, undan keyingisi yuboriladi
  for (let next = row.question_index + 1; next < attempt.total; next++) {
    if (await sendQuestion(api, row.user_id, attempt.id, next)) return;
  }
  const seconds = Math.max(1, Math.round((Date.now() - startedAt(attempt.id)) / 1000));
  const done = finalizeAttempt(botToken, attempt, answers, seconds, 'completed', false);
  if (!done) return void (await api.sendMessage(row.user_id, "Bu test o'chirilgan."));
  const { score, total, wrong } = done.grade;
  const quiz = getQuiz(attempt.quiz_id);
  const again = quiz && canViewQuiz(quiz, { uid: row.user_id }) ? botQuestionCount(quiz) : 0;
  await api.sendMessage(row.user_id, `<b>${total} tadan ${score} tasi to'g'ri</b>\n${escapeHtml(attempt.quiz_title || 'Test')}`, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: keyboardRows<any>([
        [again > 0 && wrong.length > 0 && miniAppButton(`/quiz/${attempt.quiz_id}?mode=retry_wrong`, 'private', { text: 'Xatolarni yechish', appUrl })],
        [again > 0 && { text: `Yana ${again} ta savol`, callback_data: `q:chat:${attempt.quiz_id}` }],
      ]),
    },
  });
}

/** Birinchi savol yuborilgan vaqt */
function startedAt(attemptId: string): number {
  return (getDatabase().prepare('SELECT MIN(created_at) AS at FROM bot_polls WHERE attempt_id = ?').get(attemptId) as any).at;
}
