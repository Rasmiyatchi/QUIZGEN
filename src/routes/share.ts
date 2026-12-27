/**
 * Mini App'dagi "Ulashish": bot xabarni tugmasi bilan tayyorlaydi, qaysi chatga yuborishni odam Telegram oynasida tanlaydi.
 * https://core.telegram.org/bots/api#savepreparedinlinemessage
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { canViewQuiz } from '../lib/access.ts';
import { getAttempt, getAttemptQuiz, getQuiz } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { escapeHtml } from '../lib/security.ts';
import { miniAppButton } from '../bot/buttons.ts';
import { savePreparedMessage } from '../services/telegram-bot.ts';
import { percentText } from '../../shared/percent.ts';

const schema = z.object({ kind: z.enum(['quiz', 'attempt']), id: z.string().min(1).max(100) });

export function createShareRouter({ botToken, appUrl = env.APP_URL }: { botToken: string; appUrl?: string }): Router {
  const router = Router();
  router.post('/', requireAuth, validateBody(schema), async (req, res) => {
    const uid = req.user!.uid;
    const { kind, id } = req.body as z.infer<typeof schema>;

    const attempt = kind === 'attempt' ? getAttempt(id) : null;
    if (kind === 'attempt') {
      if (!attempt) return res.status(404).json({ error: 'Natija topilmadi.' });
      if (attempt.user_id !== uid) return res.status(403).json({ error: 'Bu natija sizga tegishli emas.', code: 'FORBIDDEN' });
      if (attempt.status === 'in_progress') return res.status(409).json({ error: 'Test hali yakunlanmagan.', code: 'NOT_FINISHED' });
    }
    const quiz = attempt ? getAttemptQuiz(attempt) : getQuiz(id);
    if (!quiz) return res.status(404).json({ error: 'Test topilmadi.' });
    // Yopiq testning natijasini ulashsa bo'ladi, o'zini esa boshqalar ocha olmaydi
    const open = attempt?.scope !== 'mistakes' && attempt?.scope !== 'bundle' && canViewQuiz(quiz, null);
    if (!attempt && !open) return res.status(403).json({ error: 'Bu test yopiq.', code: 'FORBIDDEN' });
    // Demo foydalanuvchining Telegram'da chati yo'q
    if (!botToken || !/^\d+$/.test(uid)) return res.status(503).json({ error: 'Bot sozlanmagan.', code: 'BOT_OFF' });

    const title = `<b>${escapeHtml(quiz.title)}</b>`;
    const text = attempt ? `${title}\n${attempt.total} tadan ${attempt.score} ta to'g'ri, ${escapeHtml(percentText(attempt.percentage, attempt.score))} foiz.` : `${title}\n${quiz.total_questions} ta savol.`;
    const button = miniAppButton(open ? `/q/${quiz.slug || quiz.id}` : '/', 'inline', { text: open ? 'Testni yechish' : "QUIZGEN'ni ochish", appUrl });
    const messageId = await savePreparedMessage(botToken, uid, {
      type: 'article',
      id: 'share',
      title: quiz.title.slice(0, 200) || 'QUIZGEN',
      input_message_content: { message_text: text, parse_mode: 'HTML' },
      ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
    });
    if (!messageId) return res.status(502).json({ error: "Telegram xabarni tayyorlab bera olmadi.", code: 'SHARE_FAILED' });
    res.json({ success: true, id: messageId });
  });
  return router;
}
