/**
 * v5/F8.3 — Kunlik eslatma: odam tanlagan vaqtda bot 10 ta ochiq xatosini yuboradi. Faqat o'zi yoqqan odamga.
 * Imtihoniga test bog'langan bo'lsa, xatolar o'rniga bugungi reja yoziladi (v6/F4.1). Baribir kuniga bitta xabar.
 *
 *  - Har daqiqada tekshiriladi. Kun avval belgilanadi, xabar keyin ketadi: server o'rtada o'chsa ham bir kunda ikki marta bormaydi.
 *  - Server o'chib turgan bo'lsa, vaqti ko'pi bilan bir soat oldin o'tganlarga yuboriladi. Ertalabki eslatma kechqurun kelmaydi.
 *  - Ochiq xatosi yo'q yoki bugungi rejasini bajarib bo'lgan odamga xabar ketmaydi. Botni bloklagan odam belgilanadi va keyingi kunlarda ham o'tkazib yuboriladi.
 */
import { getDatabase, getQuizCard, markBotBlocked } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { getEffectiveEntitlements } from '../lib/entitlements.ts';
import { countOpenMistakes, listOpenMistakes } from '../lib/mistakes.ts';
import { REMINDER_QUESTIONS } from '../lib/planner.ts';
import { getPlan } from '../lib/progress.ts';
import { planScreen, reminderScreen, type Screen } from '../bot/cards.ts';
import type { TelegramReply } from './broadcast.ts';
import { sendTelegramMessage } from './telegram-bot.ts';
import { tashkentDay, tashkentTime } from '../../shared/tashkent.ts';

const LATE_MS = 60 * 60_000;
const MAX_TRIES = 3;
type Send = (chatId: string, screen: Screen) => Promise<TelegramReply | undefined>;

/** null — ochiq xato ham, bugungi ish ham yo'q: yuboriladigan narsa yo'q */
export function buildReminder(userId: string, appUrl = env.APP_URL, now = Date.now()): Screen | null {
  const db = getDatabase();
  const plan = getPlan(userId, now);
  if (plan) return plan.sealed || !plan.tasks.some((t) => t.done < t.goal) ? null : planScreen(plan, { uid: userId, appUrl, chatType: 'private' });
  const list = listOpenMistakes(db, userId, { limit: REMINDER_QUESTIONS });
  if (!list.length) return null;
  const text = db.prepare('SELECT question_text AS t FROM questions WHERE id = ?');
  const perQuiz = new Map<string, number>();
  for (const m of list) perQuiz.set(m.quiz_id, (perQuiz.get(m.quiz_id) ?? 0) + 1);
  const [quizId] = [...perQuiz].sort((a, b) => b[1] - a[1])[0];
  return reminderScreen({
    questions: list.map((m) => String((text.get(m.question_id) as any)?.t ?? '')),
    total: countOpenMistakes(db, userId),
    // Xatolarni alohida yechish tarifga bog'liq. Bepul odamga yopiq sahifa emas, shu testning o'zi ochiladi.
    path: getEffectiveEntitlements(userId).entitlements.wrong_only ? `/mistakes?n=${list.length}` : `/quiz/${quizId}`,
    quizTitle: getQuizCard(quizId)?.title ?? 'Test',
  }, { uid: userId, appUrl, chatType: 'private' });
}

let running = false;

/** Qaytaradi: yuborilgan xabarlar soni */
export async function runReminders(botToken: string, now = Date.now(), send: Send = (id, s) => sendTelegramMessage(botToken, id, s.text, s.reply_markup)): Promise<number> {
  if (!botToken || running) return 0;
  running = true;
  try {
    const db = getDatabase();
    const today = tashkentDay(now);
    const from = tashkentDay(now - LATE_MS) === today ? tashkentTime(now - LATE_MS) : '00:00';
    const due = db.prepare(`
      SELECT r.user_id AS id FROM reminders r JOIN users u ON u.id = r.user_id
      WHERE r.enabled = 1 AND r.send_at <= ? AND r.send_at >= ? AND COALESCE(r.last_sent_on, '') < ?
        AND u.id NOT GLOB '*[^0-9]*' AND COALESCE(u.is_banned, 0) = 0 AND u.bot_blocked_at IS NULL
      ORDER BY r.send_at, r.rowid
    `).all(tashkentTime(now), from, today) as any[];
    const claim = db.prepare("UPDATE reminders SET last_sent_on = ? WHERE user_id = ? AND enabled = 1 AND COALESCE(last_sent_on, '') < ?");
    let sent = 0;
    for (const { id } of due) {
      if (Number(claim.run(today, id, today).changes) !== 1) continue;
      const screen = buildReminder(id, env.APP_URL, now);
      if (!screen) continue;
      for (let i = 1; i <= MAX_TRIES; i++) {
        const reply = await send(id, screen).catch(() => undefined);
        if (reply?.ok) sent++;
        if (reply?.error_code === 403) markBotBlocked(id);
        // Telegram "kuting" degandagina qaytariladi: boshqa xatoda xabar yetgan bo'lishi mumkin
        if (reply?.error_code !== 429 || i === MAX_TRIES) break;
        await new Promise((r) => setTimeout(r, Math.min(60, reply.parameters?.retry_after ?? 1) * 1000));
      }
    }
    if (sent) console.log(`[Eslatma] yuborildi: ${sent}`);
    return sent;
  } finally {
    running = false;
  }
}
