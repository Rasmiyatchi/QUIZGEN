/**
 * v6/F8.3 — Guruh o'yinidagi javoblar odamning o'z tarixiga va "Xatolarim"iga o'tadi.
 *
 * Hisobi bor odamniki o'yin tugashi bilan yoziladi. Hisobi yo'q odamniki yozilmaydi: hisob uning xabarisiz ochilmaydi.
 * U natijadagi "Xatolarimni yechish"ni bosib o'zi kirsa, shu testdagi javoblari o'shanda yoziladi.
 */
import { createAttempt, getAttempt, getDatabase, getQuizCard, getUser } from '../lib/db.ts';
import { reportError } from '../lib/error-report.ts';
import { track } from '../lib/events.ts';
import { askedInLive, finishedLiveOf, getLive, liveAnswersOf, type LiveGame } from '../lib/live-games.ts';
import { finalizeAttempt } from '../routes/attempts.ts';

/** Urinish raqami o'yin va odamdan tuziladi: server yozayotib o'chsa ham, ikkinchi marta yozilmaydi */
export function saveLiveAnswers(token: string, g: LiveGame, userId: string): boolean {
  const user = getUser(userId);
  if (!user || (user as any).is_banned || !getQuizCard(g.quiz_id)) return false;
  const id = `live-${g.id}-${userId}`;
  const old = getAttempt(id);
  if (old && old.status !== 'in_progress') return false;
  const given = new Map(liveAnswersOf(g.id, userId).map((a) => [a.index, a]));
  if (!given.size) return false;
  const asked = askedInLive(g.id);
  // Javob darrov ko'ringan: bu imtihon emas, o'rganish. Reyting va xonaga kirmaydi
  const attempt = old ?? createAttempt({ id, user_id: userId, quiz_id: g.quiz_id, mode: 'study', scope: 'bot', total: asked.length, question_order: asked.map((i) => g.question_order[i]), setup: { count: asked.length, pick: 'random' } });
  if (!old) track('quiz_start', userId, { quiz: g.quiz_id, mode: 'study', scope: 'bot' });
  const seconds = [...given.values()].reduce((sum, a) => sum + a.ms, 0) / 1000;
  return Boolean(finalizeAttempt(token, attempt, asked.map((i) => given.get(i)?.option ?? -1), Math.max(1, Math.round(seconds)), 'completed', false));
}

/**
 * Odam guruhdagi natija tugmasidan ilovaga (yoki bot chatiga) kirdi. Kirish har safar tekshiriladi, voqea esa kuniga bir marta yoziladi.
 * startParam: shared/start-param.ts, liveq_ va livex_
 */
export function cameFromLive(token: string, userId: string, startParam: string | null | undefined): void {
  const m = /^live([qx])_([\w-]{3,100})$/.exec(startParam || '');
  if (!m) return;
  const [, kind, quizId] = m;
  try {
    const counted = getDatabase().prepare("SELECT 1 FROM events WHERE user_id = ? AND name = 'live_to_app' AND created_at > datetime('now', '-1 day')").get(userId);
    if (!counted) track('live_to_app', userId, { quiz: quizId, button: kind === 'x' ? 'mistakes' : 'quiz' });
    if (kind === 'x') for (const id of finishedLiveOf(userId, quizId)) saveLiveAnswers(token, getLive(id)!, userId);
  } catch (e) {
    // Kirish shu sabab to'xtab qolmasin
    reportError('Guruh quizidan ilovaga kirish', e);
  }
}
