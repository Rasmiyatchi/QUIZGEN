/**
 * M2 — Admin panel (v3 qo'shimchalari): tariflar CRUD, shaxsiy AI limiti, AI o'chirgich, promo tahrirlash,
 * ommaviy obuna (ID/@username/CSV), foydalanuvchilar, obunalar, audit. To'lovlar: admin-payments.ts.
 * Faqat admin; HAR amal audit_log ga yoziladi.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireAdmin } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { escapeHtml } from '../lib/security.ts';
import {
  getDatabase, getUser, addAuditLog, updatePromoCode, promoCodeById, bulkGrantSubscriptions, listUsers, getUserOverview, listSubscriptions, getAuditLogs, markBotBlocked, type UserSegment,
} from '../lib/db.ts';
import { MAX_QUESTIONS_CEILING, PLAN_SEEDS, PRICING_PLANS, loadPlansFromDb, PLAN_ENTITLEMENTS, realFeatures, type PaidPlanId } from '../lib/plan-defaults.ts';
import { getEffectiveEntitlements, clearEntitlementsCache } from '../lib/entitlements.ts';
import { usageReport } from '../lib/events.ts';
import { aboutForm, aboutSchema, saveAbout } from '../lib/about.ts';
import { getSetting, isAiEnabled, isStarsEnabled, setSetting } from '../lib/settings.ts';
import { getReportedNotes, resolveNote } from '../lib/notes.ts';
import { cacheStats } from '../lib/file-cache.ts';
import { aiUsageSummary } from '../services/ai.service.ts';
import { giftText, sendTelegramMessage } from '../services/telegram-bot.ts';
import { createAdminGateRouter } from './admin-gate.ts';
import { createAdminGrowthRouter } from './admin-growth.ts';
import { createAdminPaymentsRouter } from './admin-payments.ts';
import { tashkentDay } from '../../shared/tashkent.ts';

const planIdSchema = z.enum(['free', 'start', 'pro', 'master']);

const entitlementsPatch = z
  .object({
    hemis_import: z.boolean(),
    ai_daily_limit: z.number().int().min(0).max(100000),
    ai_explain_daily: z.number().int().min(0).max(100000),
    room_analysis_people: z.number().int().min(0).max(100000),
    max_quizzes: z.number().int().min(1).max(1_000_000),
    max_questions: z.number().int().min(1).max(MAX_QUESTIONS_CEILING),
    editor: z.boolean(),
    flashcards: z.boolean(),
    wrong_only: z.boolean(),
    export_formats: z.array(z.enum(['txt', 'docx', 'xlsx', 'json'])).max(4),
    share_links: z.number().int().min(0).max(1_000_000),
    library_saves: z.number().int().min(0).max(1_000_000),
    priority: z.boolean(),
  })
  .partial()
  .strict();

const planUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    subtitle: z.string().trim().max(120).optional(),
    priceSom: z.number().int().min(1000).max(100_000_000).optional(),
    /** Telegram Stars narxi; null — Stars bilan sotilmaydi */
    starsPrice: z.number().int().min(1).max(100_000).nullable().optional(),
    durationDays: z.number().int().min(1).max(3650).optional(),
    isActive: z.boolean().optional(),
    badge: z.string().trim().max(30).nullable().optional(),
    popular: z.boolean().optional(),
    features: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
    entitlements: entitlementsPatch.optional(),
  })
  .strict();

function listPlans() {
  const rows = getDatabase().prepare('SELECT * FROM plans ORDER BY sort ASC').all() as any[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    subtitle: r.description,
    priceSom: Math.round(r.price_tiyin / 100),
    starsPrice: r.stars_price ?? null,
    durationDays: r.duration_days,
    isActive: Boolean(r.is_active),
    badge: r.badge,
    popular: Boolean(r.popular),
    features: realFeatures(r.features),
    // Keyin qo'shilgan maydon bazadagi yozuvda bo'lmasligi mumkin: amaldagi qiymati ko'rsatiladi
    entitlements: { ...PLAN_ENTITLEMENTS[r.id], ...JSON.parse(r.entitlements) },
  }));
}

export function createAdminRouter(opts: { botToken: string }): Router {
  const router = Router();
  router.use(requireAuth, requireAdmin);
  router.use(createAdminPaymentsRouter(opts));
  router.use(createAdminGrowthRouter());
  router.use('/gate', createAdminGateRouter());
  const actor = (req: any) => String(req.user.uid);
  /** Ro'yxat so'rovi: ?q=&limit=&offset= */
  const listQuery = (req: any) => ({ q: String(req.query.q ?? '').slice(0, 100), limit: Number(req.query.limit) || 30, offset: Number(req.query.offset) || 0 });

  // ---------- Foydalanuvchilar, obunalar, audit ----------
  router.get('/users', (req, res) => {
    const segment = (['paid', 'banned'].includes(String(req.query.segment)) ? req.query.segment : 'all') as UserSegment;
    res.json({ success: true, ...listUsers({ ...listQuery(req), segment }) });
  });

  router.get('/users/:id', (req, res) => {
    const overview = getUserOverview(req.params.id);
    if (!overview.user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
    res.json({ success: true, ...overview, entitlements: getEffectiveEntitlements(req.params.id) });
  });

  router.post('/users/:id/message', validateBody(z.object({ text: z.string().trim().min(1, 'Xabar matni kerak.').max(3500) })), async (req, res) => {
    const user = getUser(req.params.id);
    if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
    if (!opts.botToken) return res.status(503).json({ error: "Bot ulanmagan, xabar yuborib bo'lmaydi." });
    const sent = await sendTelegramMessage(opts.botToken, user.id, escapeHtml(req.body.text));
    if (sent?.error_code === 403) markBotBlocked(user.id);
    if (!sent?.ok) return res.status(502).json({ error: sent?.error_code === 403 || sent?.error_code === 400 ? 'Xabar yetmadi: foydalanuvchi botni ochmagan yoki bloklagan.' : "Telegram javob bermadi. Birozdan keyin qayta urinib ko'ring." });
    addAuditLog(actor(req), 'send_message', 'user', user.id, { text: req.body.text });
    res.json({ success: true, message: 'Xabar yetkazildi.' });
  });

  router.get('/subscriptions', (req, res) => {
    const status = ['active', 'scheduled', 'expired', 'cancelled'].includes(String(req.query.status)) ? String(req.query.status) : '';
    res.json({ success: true, ...listSubscriptions({ ...listQuery(req), status }) });
  });

  router.get('/audit', (req, res) => {
    const { limit, offset } = listQuery(req);
    res.json({ success: true, logs: getAuditLogs(Math.min(limit, 200), Math.max(offset, 0)) });
  });

  // ---------- Loyiha haqida (v6/F9.2) ----------
  router.get('/about', (_req, res) => res.json({ success: true, about: aboutForm() }));
  router.put('/about', validateBody(aboutSchema), (req, res) => {
    saveAbout(req.body, actor(req));
    addAuditLog(actor(req), 'about_update', 'settings', 'about', { name: req.body.name, enabled: req.body.show });
    res.json({ success: true, about: aboutForm() });
  });

  // ---------- Tariflar CRUD ----------
  router.get('/plans', (_req, res) => {
    res.json({ success: true, plans: listPlans() });
  });

  router.put('/plans/:id', validateBody(planUpdateSchema), (req, res) => {
    const idParsed = planIdSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(404).json({ error: 'Tarif topilmadi.' });
    const id = idParsed.data;
    const b = req.body as z.infer<typeof planUpdateSchema>;
    const db = getDatabase();
    const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as any;
    if (!row) return res.status(404).json({ error: 'Tarif topilmadi.' });

    if (id === 'free' && (b.priceSom !== undefined || b.starsPrice || b.durationDays !== undefined || b.isActive === false)) {
      return res.status(400).json({ error: "Bepul tarifning narxi, muddati va faolligini o'zgartirib bo'lmaydi." });
    }
    const ent = { ...JSON.parse(row.entitlements), ...(b.entitlements || {}) };

    db.prepare(`
      UPDATE plans SET name = ?, description = ?, price_tiyin = ?, stars_price = ?, duration_days = ?, is_active = ?,
        badge = ?, popular = ?, features = ?, entitlements = ?
      WHERE id = ?
    `).run(
      b.name ?? row.name,
      b.subtitle ?? row.description,
      b.priceSom !== undefined ? b.priceSom * 100 : row.price_tiyin,
      b.starsPrice !== undefined ? b.starsPrice : row.stars_price,
      b.durationDays ?? row.duration_days,
      b.isActive !== undefined ? (b.isActive ? 1 : 0) : row.is_active,
      b.badge !== undefined ? b.badge : row.badge,
      b.popular !== undefined ? (b.popular ? 1 : 0) : row.popular,
      b.features ? JSON.stringify(b.features) : row.features,
      JSON.stringify(ent),
      id
    );
    loadPlansFromDb(db);
    clearEntitlementsCache();
    // Jurnalga faqat o'zgargani tushadi, eski qiymati bilan: narxni kim qachon necha pulga almashtirgani ko'rinsin
    const { entitlements, ...fields } = b;
    const was: Record<string, unknown> = {
      name: row.name, subtitle: row.description, priceSom: row.price_tiyin / 100, starsPrice: row.stars_price, durationDays: row.duration_days,
      isActive: Boolean(row.is_active), badge: row.badge, popular: Boolean(row.popular), features: JSON.parse(row.features || '[]'), ...JSON.parse(row.entitlements),
    };
    const say = (v: unknown) => (v === true ? 'ha' : v === false ? "yo'q" : Array.isArray(v) ? v.join(' ') : v || v === 0 ? String(v) : "bo'sh");
    addAuditLog(actor(req), 'plan_update', 'plan', id, Object.fromEntries(
      Object.entries({ ...fields, ...entitlements }).filter(([k, v]) => JSON.stringify(was[k] ?? null) !== JSON.stringify(v ?? null))
        .map(([k, v]) => [k, k === 'features' ? 'yangilandi' : `${say(was[k])} → ${say(v)}`]),
    ));
    res.json({ success: true, plan: listPlans().find((p) => p.id === id) });
  });

  /** Tarifni boshlang'ich (seed) qiymatlarga qaytarish */
  router.post('/plans/:id/reset', (req, res) => {
    const idParsed = planIdSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(404).json({ error: 'Tarif topilmadi.' });
    const seed = PLAN_SEEDS.find((s) => s.id === idParsed.data)!;
    const db = getDatabase();
    db.prepare(`
      UPDATE plans SET name = ?, description = ?, price_tiyin = ?, duration_days = ?, is_active = 1,
        badge = ?, popular = ?, features = ?, entitlements = ? WHERE id = ?
    `).run(seed.name, seed.subtitle, seed.price * 100, seed.durationDays, seed.badge || null, seed.popular ? 1 : 0,
      JSON.stringify(seed.features), JSON.stringify(seed.entitlements), seed.id);
    loadPlansFromDb(db);
    addAuditLog(actor(req), 'plan_reset', 'plan', seed.id);
    res.json({ success: true, plan: listPlans().find((p) => p.id === seed.id) });
  });

  // ---------- O'lchov: voronka va qaytish (v5/F8.6) ----------
  router.get('/usage', (req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    res.json({ success: true, starsEnabled: isStarsEnabled(), ...usageReport(days) });
  });

  // ---------- Shaxsiy AI limiti (qo'lda) ----------
  const limitSchema = z.object({
    limit: z.number().int().min(0).max(100000).nullable(),
    resetToday: z.boolean().optional(),
    reason: z.string().trim().max(300).optional(),
  });
  router.post('/users/:id/ai-limit', validateBody(limitSchema), (req, res) => {
    const user = getUser(req.params.id);
    if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi.' });
    const { limit, resetToday, reason } = req.body as z.infer<typeof limitSchema>;
    const db = getDatabase();
    db.prepare('UPDATE users SET ai_limit_override = ? WHERE id = ?').run(limit, user.id);
    if (resetToday) {
      db.prepare(`DELETE FROM usage_counters WHERE user_id = ? AND feature = 'ai_generation' AND day = ?`)
        .run(user.id, tashkentDay());
    }
    addAuditLog(actor(req), 'set_ai_limit', 'user', user.id, { limit, resetToday: Boolean(resetToday), reason });
    res.json({ success: true, entitlements: getEffectiveEntitlements(user.id) });
  });

  // ---------- AI o'chirgich ----------
  router.get('/settings/ai', (_req, res) => {
    res.json({ success: true, enabled: isAiEnabled(), explain: getSetting('ai_explain_enabled') === 'true' });
  });
  const aiSwitchSchema = z.object({ enabled: z.boolean() });
  router.post('/settings/ai', validateBody(aiSwitchSchema), (req, res) => {
    const { enabled } = req.body as z.infer<typeof aiSwitchSchema>;
    setSetting('ai_enabled', enabled ? 'true' : 'false', actor(req));
    addAuditLog(actor(req), enabled ? 'ai_enable' : 'ai_disable', 'settings', 'ai_enabled');
    res.json({ success: true, enabled });
  });

  // Savolga AI izohi (v6/F3.3): standart holatda o'chiq
  router.post('/settings/ai-explain', validateBody(aiSwitchSchema), (req, res) => {
    const { enabled } = req.body as z.infer<typeof aiSwitchSchema>;
    setSetting('ai_explain_enabled', enabled ? 'true' : 'false', actor(req));
    addAuditLog(actor(req), enabled ? 'ai_explain_enable' : 'ai_explain_disable', 'settings', 'ai_explain_enabled');
    res.json({ success: true, enabled });
  });

  // ---------- Izohlardan shikoyat (v6/F3.2) ----------
  router.get('/note-reports', (_req, res) => {
    res.json({ success: true, notes: getReportedNotes() });
  });
  router.post('/note-reports/:noteId/resolve', validateBody(z.object({ action: z.enum(['dismiss', 'delete']) })), (req, res) => {
    if (!resolveNote(req.params.noteId, req.body.action, actor(req))) return res.status(404).json({ error: 'Izoh topilmadi: muallifi o\'chirgan bo\'lishi mumkin.' });
    res.json({ success: true });
  });

  // ---------- AI xarajati (v5/F2.7) ----------
  router.get('/ai-usage', (_req, res) => {
    res.json({ success: true, usage: { ...aiUsageSummary(), cache: cacheStats() } });
  });

  // ---------- Promo tahrirlash ----------
  const promoPatch = z
    .object({
      isActive: z.boolean().optional(),
      maxUses: z.number().int().min(0).max(1_000_000).optional(),
      expiresAt: z.number().int().min(0).optional(),
      value: z.number().min(0).max(100_000_000).optional(),
    })
    .strict();
  router.put('/promo-codes/:id', validateBody(promoPatch), (req, res) => {
    const ok = updatePromoCode(req.params.id, req.body);
    if (!ok) return res.status(404).json({ error: 'Promokod topilmadi yoki o\'zgarish yo\'q.' });
    addAuditLog(actor(req), 'promo_update', 'promo', req.params.id, { code: promoCodeById(req.params.id), ...req.body });
    res.json({ success: true });
  });

  // ---------- Ommaviy obuna: ID / @username / CSV ----------
  const bulkSchema = z
    .object({
      users: z.array(z.string().trim().min(1).max(64)).max(1000).optional(),
      csv: z.string().max(200_000).optional(),
      plan: z.enum(['start', 'pro', 'master']),
      durationDays: z.number().int().min(1).max(3650).optional(),
      reason: z.string().trim().max(300).optional(),
      notifyUsers: z.boolean().optional(),
    })
    .refine((v) => (v.users && v.users.length) || v.csv, { message: 'users yoki csv talab qilinadi' });

  /** CSV: har qatorda birinchi ustun — ID yoki @username (sarlavha qatori va bo'sh qatorlar tashlab ketiladi). */
  function parseCsvIds(csv: string): string[] {
    return csv
      .split(/\r?\n/)
      .map((l) => l.split(/[,;\t]/)[0].trim().replace(/^"|"$/g, ''))
      .filter((v) => v && !/^(id|user_?id|username|telegram_?id)$/i.test(v));
  }

  router.post('/subscriptions/bulk', validateBody(bulkSchema), (req, res) => {
    const b = req.body as z.infer<typeof bulkSchema>;
    const ids = Array.from(new Set([...(b.users || []), ...(b.csv ? parseCsvIds(b.csv) : [])]));
    if (!ids.length) return res.status(400).json({ error: "Ro'yxat bo'sh." });
    const days = b.durationDays ?? PRICING_PLANS[b.plan as PaidPlanId].durationDays;
    const result = bulkGrantSubscriptions(ids, b.plan, days, actor(req), b.reason || 'Admin ommaviy obunasi');

    if (b.notifyUsers !== false && opts.botToken) {
      const planName = PRICING_PLANS[b.plan as PaidPlanId].name;
      for (const r of result.results) {
        if (r.success && r.id && !String(r.id).startsWith('demo_')) {
          sendTelegramMessage(opts.botToken, r.id, giftText(planName, days)).catch(() => {});
        }
      }
    }
    res.json({ success: true, ...result, total: ids.length });
  });

  return router;
}

export { PLAN_ENTITLEMENTS };
