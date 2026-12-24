/**
 * M4 — "Chatda yechish": testni Telegram quiz-poll (sendPoll) ko'rinishida ketma-ket yuboradi.
 * Natija serverdagi attempt orqali hisoblanadi (web/Mini App bilan bir xil ball, XP va tarix).
 * Holat bazada (bot_polls): poll_answer qaysi urinish va savolga tegishli ekani shu yerdan topiladi.
 */
import type { Api } from 'grammy';
import { getDatabase, getQuiz, getAttemptQuiz, getAttempt, createAttempt, updateAttemptAnswers } from '../lib/db.ts';
import { canViewQuiz } from '../lib/access.ts';
import { escapeHtml } from '../lib/security.ts';
import { buildOrder, resolveOrder } from '../lib/question-order.ts';
import { finalizeAttempt } from '../routes/attempts.ts';
import { miniAppButton } from './buttons.ts';

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Telegram cheklovlari: savol <=300, variant <=100, tushuntirish <=200 belgi. */
export function buildPoll(q: { question: string; options: string[]; correctAnswer: number; explanation?: string }, index: number, total: number) {
  const header = `${index + 1}/${total}. `;
  const full = header + q.question;
  const long = full.length > 300;
  return {
    longQuestionText: long ? q.question : null,
    question: long ? `${header}Savol (matn yuqorida)` : full,
    options: q.options.map((o) => trunc(o, 100)),
    correct_option_id: q.correctAnswer,
    explanation: q.explanation ? trunc(q.explanation, 200) : undefined,
  };
}

export async function sendQuestionPoll(api: Api, chatId: number | string, userId: string, attemptId: string, index: number) {
  const attempt = getAttempt(attemptId);
  const quiz = attempt && getAttemptQuiz(attempt);
  if (!attempt || !quiz) return;
  const asked = resolveOrder(quiz.questions!, attempt.question_order);
  const { question, options, correct } = asked[index] ?? {};
  if (!question) return;
  const p = buildPoll({ ...question, options, correctAnswer: correct }, index, asked.length);
  if (p.longQuestionText) await api.sendMessage(chatId, `<b>${index + 1}-savol:</b>\n${escapeHtml(p.longQuestionText)}`, { parse_mode: 'HTML' });
  const msg = await api.sendPoll(chatId, p.question, p.options.map((text) => ({ text })), {
    type: 'quiz',
    is_anonymous: false,
    correct_option_id: p.correct_option_id,
    explanation: p.explanation,
  });
  getDatabase()
    .prepare('INSERT OR REPLACE INTO bot_polls (poll_id, user_id, attempt_id, question_index, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(msg.poll.id, userId, attemptId, index, Date.now());
}

/** Chatda yechishni boshlaydi. Ruxsat bo'lmasa xabar matnini qaytaradi. */
export async function startChatSolve(api: Api, chatId: number | string, user: { id: number | string }, quizId: string): Promise<string | null> {
  const uid = String(user.id);
  const quiz = getQuiz(quizId);
  if (!quiz || !canViewQuiz(quiz, { uid })) return 'Test topilmadi yoki yopiq.';
  const total = quiz.questions?.length || 0;
  if (!total) return "Testda savollar yo'q.";
  const attempt = createAttempt({
    user_id: uid, quiz_id: quiz.id, mode: 'exam', total, time_limit_minutes: 0, question_order: buildOrder(quiz.questions!),
  });
  await api.sendMessage(chatId, `▶️ <b>${escapeHtml(quiz.title)}</b>\n${total} ta savol. Har bir savolga javob bering — keyingisi avtomatik keladi.`, { parse_mode: 'HTML' });
  await sendQuestionPoll(api, chatId, uid, attempt.id, 0);
  return null;
}

/** poll_answer: javobni saqlaydi, keyingi savolni yuboradi yoki yakunlaydi. */
export async function handlePollAnswer(
  api: Api,
  botToken: string,
  appUrl: string,
  pa: { poll_id: string; user: { id: number }; option_ids: number[] }
) {
  if (!pa.option_ids.length) return; // ovoz qaytarib olindi
  const row = getDatabase().prepare('SELECT * FROM bot_polls WHERE poll_id = ?').get(pa.poll_id) as any;
  if (!row || row.user_id !== String(pa.user.id)) return;
  const attempt = getAttempt(row.attempt_id);
  if (!attempt || attempt.status !== 'in_progress') return;

  const answers = [...attempt.answers_given];
  if (typeof answers[row.question_index] === 'number' && answers[row.question_index] >= 0) return; // takroriy javob
  answers[row.question_index] = pa.option_ids[0];
  updateAttemptAnswers(attempt.id, answers);

  const next = row.question_index + 1;
  const chatId = pa.user.id;
  if (next < attempt.total) {
    await sendQuestionPoll(api, chatId, row.user_id, attempt.id, next);
    return;
  }
  const secs = Math.max(1, Math.round((Date.now() - new Date(attempt.started_at || Date.now()).getTime()) / 1000));
  const res = finalizeAttempt(botToken, attempt, answers, secs, 'completed', false);
  if (!res) return;
  const g = res.grade;
  // Natija doim shaxsiy chatga yuboriladi (chatId = foydalanuvchi ID si)
  const button = miniAppButton(`/result/${attempt.id}`, 'private', { text: '📊 Batafsil natija', appUrl });
  const kb = button ? { inline_keyboard: [[button]] } : undefined;
  await api.sendMessage(
    chatId,
    `🏁 <b>Test yakunlandi!</b>\n\n🎯 Natija: <b>${g.score} / ${g.total}</b> (${g.percentage}%)\n❌ Xatolar: ${g.wrong.length} ta` +
      (res.gamification ? `\n⭐ XP: ${res.gamification.xp} · 🔥 Seriya: ${res.gamification.streak_days} kun` : '') +
      `\n\n${g.percentage >= 60 ? '🎉 Ajoyib natija!' : "📚 Xatolar ustida ishlab, qayta urinib ko'ring."}`,
    { parse_mode: 'HTML', reply_markup: kb }
  );
}
