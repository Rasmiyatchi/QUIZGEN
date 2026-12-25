/**
 * Admin panel: to'lov sozlamalari (karta, Telegram Stars), buyurtmalar, pulni qaytarish va tushum.
 * Kirish huquqini admin.ts tekshiradi. HAR o'zgarish audit_log ga yoziladi, karta o'zgarsa hamma adminga xabar ketadi.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { cardLast4 } from '../../shared/card.ts';
import { validateBody } from '../lib/validate.ts';
import { env } from '../lib/env.ts';
import { addAuditLog, exportOrdersCsv, getDatabase, getOrder, getOrderForAdmin, listOrders, ordersWithSameProof, reopenRejectedOrder, revenueReport } from '../lib/db.ts';
import { loadPlansFromDb, PRICING_PLANS, type PaidPlanId } from '../lib/plan-defaults.ts';
import { isStarsEnabled, paymentCard, savePaymentCard, setSetting } from '../lib/settings.ts';
import { notifyAdminsCardChanged, refundManual } from '../services/payments/manual.ts';
import { refundStars } from '../services/payments/stars.ts';
import { sendTelegramMessage } from '../services/telegram-bot.ts';

const cardSchema = z.object({
  number: z.string().max(40).transform((v) => v.replace(/[\s-]/g, '')).pipe(z.string().regex(/^(\d{16})?$/, "Karta raqami 16 ta raqamdan iborat bo'lsin.")),
  holder: z.string().trim().max(60),
  bank: z.string().trim().max(60),
  enabled: z.boolean(),
}).refine((c) => !c.enabled || (c.number && c.holder.length >= 3), { message: 'Karta raqami va egasining ismini kiriting.' });

const starsAmount = z.number().int().min(1).max(100_000).nullable();
const starsSchema = z.object({
  enabled: z.boolean(),
  prices: z.object({ start: starsAmount, pro: starsAmount, master: starsAmount }).partial().strict(),
});

export function createAdminPaymentsRouter({ botToken }: { botToken: string }): Router {
  const router = Router();
  const actor = (req: Request) => String(req.user!.uid);

  // ---------- Karta va Stars ----------
  const settings = () => ({
    card: paymentCard(),
    stars: {
      enabled: isStarsEnabled(),
      /** Stars'ni bot orqali Telegram oladi: token bo'lmasa yoqilgan bo'lsa ham ishlamaydi */
      botConnected: Boolean(env.TELEGRAM_BOT_TOKEN),
      plans: (Object.keys(PRICING_PLANS) as PaidPlanId[]).map((id) => {
        const { name, price, starsPrice, isActive } = PRICING_PLANS[id];
        return { id, name, priceSom: price, starsPrice, isActive };
      }),
    },
    /** Shartnoma va kalit talab qiladigan usullar, .env da yoqiladi */
    others: {
      click: Boolean(env.CLICK_SERVICE_ID && env.CLICK_MERCHANT_ID && env.CLICK_SECRET_KEY),
      payme: Boolean(env.PAYME_MERCHANT_ID && env.PAYME_KEY),
    },
  });

  router.get('/payment-settings', (_req, res) => {
    res.json({ success: true, ...settings() });
  });

  router.put('/payment-settings/card', validateBody(cardSchema), (req, res) => {
    const before = paymentCard();
    savePaymentCard(req.body, actor(req));
    const now = paymentCard();
    const changed = (['number', 'holder', 'bank', 'enabled'] as const).some((k) => before[k] !== now[k]);
    if (changed) {
      addAuditLog(actor(req), 'payment_card_update', 'settings', 'payment_card', { from: cardLast4(before.number), to: cardLast4(now.number), holder: now.holder, enabled: now.enabled });
      notifyAdminsCardChanged(now, actor(req), botToken, env.APP_URL).catch((e) => console.warn("Karta o'zgargani adminga yuborilmadi:", e?.message));
    }
    res.json({ success: true, ...settings() });
  });

  router.put('/payment-settings/stars', validateBody(starsSchema), (req, res) => {
    const { enabled, prices } = req.body as z.infer<typeof starsSchema>;
    const db = getDatabase();
    for (const [id, price] of Object.entries(prices)) db.prepare('UPDATE plans SET stars_price = ? WHERE id = ?').run(price as number | null, id);
    loadPlansFromDb(db);
    setSetting('stars_enabled', String(enabled), actor(req));
    addAuditLog(actor(req), 'stars_update', 'settings', 'stars_enabled', { enabled, ...prices });
    res.json({ success: true, ...settings() });
  });

  // ---------- Buyurtmalar ----------
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 100) : '');
  router.get('/orders', (req, res) => {
    const { q, status, limit, offset } = req.query;
    res.json({ success: true, ...listOrders({ q: text(q), status: text(status), limit: Number(limit) || 50, offset: Number(offset) || 0 }) });
  });

  router.get('/orders/:id', (req, res) => {
    const order = getOrderForAdmin(req.params.id);
    if (!order) return res.status(404).json({ error: 'Buyurtma topilmadi.' });
    res.json({ success: true, order, sameProof: ordersWithSameProof(order.id) });
  });

  router.post('/orders/:id/reopen', (req, res) => {
    if (!reopenRejectedOrder(req.params.id)) return res.status(409).json({ error: "Faqat rad etilgan va cheki bor buyurtma ko'rikka qaytariladi." });
    addAuditLog(actor(req), 'order_reopen', 'order', req.params.id);
    res.json({ success: true, message: "Chek yana ko'rikka qaytdi." });
  });

  /** Stars'ni Telegram qaytaradi. Kartaga qaytarishni admin o'z bankida qiladi, bu yerda belgilanadi. */
  router.post('/orders/:id/refund', async (req, res) => {
    const order = getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Buyurtma topilmadi.' });
    if (order.payment_method !== 'stars' && order.payment_method !== 'manual') {
      return res.status(400).json({ error: "Bu usuldagi to'lov to'lov tizimining o'z kabinetidan qaytariladi." });
    }
    const stars = order.payment_method === 'stars';
    const r = stars ? await refundStars(order.id, actor(req)) : refundManual(order.id, actor(req));
    if (!r.ok) return res.status(400).json({ error: r.message });
    addAuditLog(actor(req), stars ? 'refund_stars' : 'refund_manual', 'order', order.id);
    if (botToken && /^\d+$/.test(order.user_id)) {
      sendTelegramMessage(botToken, order.user_id, `<b>To'lovingiz qaytarildi, tarif yopildi.</b>\n\nBuyurtma: <code>${order.id}</code>\nSavolingiz bo'lsa: /paysupport`).catch(() => {});
    }
    res.json({ success: true, message: r.message });
  });

  router.get('/export/orders.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizgen_orders.csv"');
    res.send(exportOrdersCsv());
  });

  // ---------- Tushum ----------
  router.get('/revenue', (req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    res.json({ success: true, ...revenueReport(days) });
  });

  return router;
}
