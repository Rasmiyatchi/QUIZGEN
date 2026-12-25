/** v5/F8.2, F8.3 — Sessiya taqvimi (/api/exams) va kunlik eslatma (/api/me/reminder). Har yozuv faqat egasiniki. */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { addExam, deleteExam, getReminder, listExams, setReminder, updateExam } from '../lib/planner.ts';
import { reminderOnScreen, type Screen } from '../bot/cards.ts';
import type { TelegramReply } from '../services/broadcast.ts';
import { sendTelegramMessage } from '../services/telegram-bot.ts';
import { isDay } from '../../shared/tashkent.ts';

const examSchema = z.object({
  title: z.string().trim().min(2, 'Fan nomini yozing.').max(80, 'Fan nomi juda uzun.'),
  date: z.string().refine(isDay, 'Sanani tanlang.'),
  quizId: z.string().max(100).nullish(),
});
const reminderSchema = z.object({ enabled: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqt noto'g'ri.") });

export function createPlannerRouter(opts: { botToken: string; send?: (chatId: string, s: Screen) => Promise<TelegramReply | undefined> }): Router {
  const send = opts.send ?? ((id: string, s: Screen) => sendTelegramMessage(opts.botToken, id, s.text, s.reply_markup));
  const router = Router();

  const saved = (res: any, uid: string, r: ReturnType<typeof addExam>) =>
    r.ok === false ? res.status(r.status).json({ error: r.error }) : res.json({ success: true, id: r.id, exams: listExams(uid) });
  router.get('/exams', requireAuth, (req, res) => res.json({ success: true, exams: listExams(req.user!.uid) }));
  router.post('/exams', requireAuth, validateBody(examSchema), (req, res) => saved(res, req.user!.uid, addExam(req.user!.uid, req.body)));
  router.put('/exams/:id', requireAuth, validateBody(examSchema), (req, res) => saved(res, req.user!.uid, updateExam(req.user!.uid, req.params.id, req.body)));
  router.delete('/exams/:id', requireAuth, (req, res) => saved(res, req.user!.uid, deleteExam(req.user!.uid, req.params.id)));

  router.get('/me/reminder', requireAuth, (req, res) => res.json({ success: true, reminder: getReminder(req.user!.uid) }));

  /**
   * Yoqilganda bot shu zahoti tasdiq yozadi: Telegram bot chatini ochmagan odamga yozdirmaydi (403),
   * buni eslatma kelmay qolgan kuni emas, hozir bilish kerak.
   */
  router.put('/me/reminder', requireAuth, validateBody(reminderSchema), async (req, res) => {
    const uid = req.user!.uid;
    const { enabled, time } = req.body as z.infer<typeof reminderSchema>;
    if (enabled && !getReminder(uid).enabled) {
      if (!opts.botToken || !/^\d+$/.test(uid)) return res.status(503).json({ error: "Bot sozlanmagan, eslatma yuborib bo'lmaydi.", code: 'BOT_OFF' });
      const reply = await send(uid, reminderOnScreen(time)).catch(() => undefined);
      if (reply?.error_code === 403 || reply?.error_code === 400) return res.status(409).json({ error: 'Bot sizga yoza olmayapti. Botni oching, Start ni bosing va qayta yoqing.', code: 'BOT_CLOSED' });
      if (!reply?.ok) return res.status(502).json({ error: "Telegram javob bermadi. Birozdan keyin qayta urinib ko'ring." });
    }
    res.json({ success: true, reminder: setReminder(uid, enabled, time) });
  });

  return router;
}
