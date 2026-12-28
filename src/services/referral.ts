/** v6/F6 — Taklif qilgan odamga botdan xabar. Do'stning ismi yozilmaydi: u test yechganini boshqalar bilishini xohlamasligi mumkin. */
import { sendTelegramMessage } from './telegram-bot.ts';
import { qualifyFriend } from '../lib/referrals.ts';
import { reportError } from '../lib/error-report.ts';
import { PLAN_NAMES, REFERRAL } from '../lib/plan-defaults.ts';
import { escapeHtml } from '../lib/security.ts';

/** Test tugaganda chaqiriladi. Bu yerdagi xato natijani saqlashga xalal bermaydi */
export function friendFinished(botToken: string, friendId: string, attempt: { id: string; answered: number; total: number }): void {
  if (friendId.startsWith('demo_')) return;
  try {
    const done = qualifyFriend(friendId, attempt);
    if (!done) return;
    const { referrerId, counted, settled } = done;
    const { friends, days, plan, max } = REFERRAL;
    // Mukofotlar tugagan bo'lsa, har do'st uchun xabar yuborilmaydi
    if (!botToken || counted > friends * max) return;
    const planName = escapeHtml(PLAN_NAMES[plan] || plan);
    const text = settled.given
      ? `<b>Do'stlaringiz uchun ${days} kunlik «${planName}» berildi.</b>\n${settled.scheduled ? 'Hozirgi tarifingiz tugagach boshlanadi. ' : ''}Muddati: /hisobim`
      : `<b>Taklifingiz bilan kelgan do'st birinchi testini yechdi.</b>\nYana ${friends - (counted % friends)} ta do'st, va sizga ${days} kunlik «${planName}» beriladi.`;
    sendTelegramMessage(botToken, referrerId, text).catch(() => {});
  } catch (err: any) {
    reportError("Do'st taklifini hisoblash", err);
  }
}
