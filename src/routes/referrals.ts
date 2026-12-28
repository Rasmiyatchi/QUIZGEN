/** v6/F6 — "Do'stlarni taklif qilish" (/api/me/referral). Doim so'rayotgan odamning o'ziniki. */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { miniAppLink } from '../bot/buttons.ts';
import { env } from '../lib/env.ts';
import { refCode, referralOf } from '../lib/referrals.ts';

export function createReferralRouter(): Router {
  const router = Router();
  router.get('/', requireAuth, (req, res) => {
    const code = refCode(req.user!.uid);
    // Bot ulanmagan bo'lsa havola ham yo'q: do'st faqat Telegram orqali kiradi
    res.json({ success: true, link: code && env.TELEGRAM_BOT_TOKEN ? miniAppLink(`/ref/${code}`) : null, ...referralOf(req.user!.uid) });
  });
  return router;
}
