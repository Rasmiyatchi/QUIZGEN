/**
 * M1 — Obuna cron: muddati tugaganlarni yopadi, navbatdagilarni faollashtiradi va
 * foydalanuvchilarga Telegram orqali eslatma yuboradi (tugashiga 3 kun, 1 kun qolganda va tugagach).
 */
import { checkAndExpireSubscriptions, type CronNotice } from '../lib/entitlements.ts';
import { PRICING_PLANS } from '../lib/plan-defaults.ts';
import { escapeHtml } from '../lib/security.ts';
import { sendTelegramMessage } from './telegram-bot.ts';

export function buildNoticeText(n: CronNotice): string {
  const plan = escapeHtml(PRICING_PLANS[n.planId as 'start' | 'pro' | 'master']?.name || n.planId);
  const date = new Date(n.expiresAt).toISOString().slice(0, 10);
  switch (n.kind) {
    case 'expiring_3d':
      return `⏳ <b>Obunangiz tugashiga 3 kun qoldi</b>\n\nTarif: <b>${plan}</b>\nTugash sanasi: <b>${date}</b>\n\nUzluksiz foydalanish uchun obunani oldindan uzaytiring: /start → 💎 Obuna`;
    case 'expiring_1d':
      return `⚠️ <b>Obunangiz ertaga tugaydi</b>\n\nTarif: <b>${plan}</b>\nTugash sanasi: <b>${date}</b>\n\nEditor, Flashcards va eksport imkoniyatlarini yo'qotmaslik uchun hoziroq uzaytiring: /start → 💎 Obuna`;
    case 'expired':
      return `🔔 <b>Obunangiz muddati tugadi</b>\n\nTarif: <b>${plan}</b>\n\nBepul tarifga o'tkazildingiz. Testlaringiz saqlanib qoladi. Qayta faollashtirish: /start → 💎 Obuna`;
  }
}

export async function runSubscriptionCron(
  botToken: string,
  send: (token: string, chatId: string, text: string) => Promise<unknown> = (t, c, x) => sendTelegramMessage(t, c, x)
): Promise<{ expiredCount: number; scheduledActivated: number; notified: number }> {
  const res = checkAndExpireSubscriptions();
  let notified = 0;
  if (botToken) {
    for (const n of res.notices) {
      if (n.userId.startsWith('demo_')) continue;
      try {
        await send(botToken, n.userId, buildNoticeText(n));
        notified++;
      } catch {
        // Foydalanuvchi botni bloklagan bo'lishi mumkin — keyingi kunlar uchun to'xtatmaymiz
      }
    }
  }
  if (res.expiredCount || res.scheduledActivated || notified) {
    console.log(`[Subscription Cron] tugadi: ${res.expiredCount}, faollashtirildi: ${res.scheduledActivated}, eslatma: ${notified}`);
  }
  return { expiredCount: res.expiredCount, scheduledActivated: res.scheduledActivated, notified };
}
