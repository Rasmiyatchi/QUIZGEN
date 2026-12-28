/**
 * M1 — Obuna yadrosi va entitlements (YAGONA haqiqat manbai, FAQAT serverda).
 *
 *  - Tariflar va ruxsatlar `plans` jadvalidan (plan-defaults.ts orqali jonli obyektlarga yuklanadi).
 *  - Barcha obuna berish yo'llari (to'lov, admin, promo, trial) FAQAT `activateSubscription()` orqali o'tadi.
 *  - Cheklangan amal -> HTTP 402 + paywall ma'lumoti.
 *  - AI kvotasi atomik (bitta SQL), xatoda qaytariladi.
 */
import type { Request, Response, NextFunction } from 'express';
import { getDatabase, getUser, upsertUser, generateId, addAuditLog, keepTemporary } from './db.ts';
import { isAiEnabled, isExplainEnabled, AI_DISABLED_MESSAGE } from './settings.ts';
import { tashkentDay } from '../../shared/tashkent.ts';
import {
  PRICING_PLANS,
  PLAN_ENTITLEMENTS,
  PLAN_NAMES,
  type PlanEntitlements,
  type PlanId,
  type PaidPlanId,
} from './plan-defaults.ts';

export { PRICING_PLANS };
export type { PlanEntitlements, PlanId, PaidPlanId };
/** Moslik uchun nom: jonli (DB dan yuklangan) ruxsatlar matritsasi */
export const DEFAULT_ENTITLEMENTS = PLAN_ENTITLEMENTS;

const DAY_MS = 24 * 60 * 60 * 1000;
export const PLAN_LEVEL: Record<string, number> = { free: 0, start: 1, pro: 2, master: 3 };

export interface EffectiveEntitlements {
  plan: PlanId;
  planName: string;
  is_active: boolean;
  starts_at: number;
  expires_at: number;
  days_left: number;
  entitlements: PlanEntitlements;
  ai_today: number;
  ai_remaining: number;
}

/**
 * Tariflar sahifasi uchun haqiqiy cheklovlar (server aynan shularni tekshiradi). share_links va priority kiritilmagan:
 * ular hali hech narsani cheklamaydi, sahifada va'daga aylanib qolmasin.
 */
export function publicPlanLimits() {
  const explain = isExplainEnabled();
  return Object.fromEntries(
    Object.entries(PLAN_ENTITLEMENTS).map(([id, e]) => [id, {
      aiPerDay: e.ai_daily_limit,
      // Yoqilmagan imkoniyat tariflar sahifasida ko'rinmaydi
      ...(explain && { explainPerDay: e.ai_explain_daily }),
      maxQuizzes: e.max_quizzes,
      maxQuestions: e.max_questions,
      librarySaves: e.library_saves,
      /** Xona tahlili shuncha kishigacha yechgan xonada ochiladi */
      roomAnalysis: e.room_analysis_people,
      wrongOnly: e.wrong_only,
      flashcards: e.flashcards,
      editor: e.editor,
      exportFormats: e.export_formats,
    }]),
  );
}

/** Moslik: eski kod kesh tozalashni chaqiradi. Kesh yo'q (har so'rovda bazadan) — shuning uchun hech narsa qilmaydi. */
export function clearEntitlementsCache(_userId?: string) {}

// ---------------------------------------------------------------------------
// Tranzaksiya yordamchisi (ichma-ich chaqirilganda tashqi tranzaksiyaga qo'shiladi)
// ---------------------------------------------------------------------------
let txDepth = 0;
export function inTransaction<T>(fn: () => T): T {
  const db = getDatabase();
  if (txDepth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  } finally {
    txDepth--;
  }
}

// ---------------------------------------------------------------------------
// AI kvotasi
// ---------------------------------------------------------------------------
/** Kunlik hisob alohida yuradigan AI ishlari: test tuzish va savolga izoh */
export type AiFeature = 'ai_generation' | 'ai_explain';

export function getDailyAiUsage(userId: string, feature: AiFeature = 'ai_generation'): number {
  const row = getDatabase()
    .prepare('SELECT count FROM usage_counters WHERE user_id = ? AND feature = ? AND day = ?')
    .get(userId, feature, tashkentDay()) as { count: number } | undefined;
  return row ? row.count : 0;
}

/**
 * Kvotani ATOMIK sarflaydi: bitta INSERT..ON CONFLICT DO UPDATE ... WHERE count < limit.
 * Qaytaradi: sarflangan kun (qaytarish uchun kerak) yoki null (limit tugagan).
 */
export function consumeAiQuota(userId: string, limit: number, feature: AiFeature = 'ai_generation'): string | null {
  if (limit <= 0) return null;
  const day = tashkentDay();
  const res = getDatabase()
    .prepare(`
      INSERT INTO usage_counters (id, user_id, feature, day, count) VALUES (?, ?, ?, ?, 1)
      ON CONFLICT(user_id, feature, day) DO UPDATE SET count = count + 1 WHERE count < ?
    `)
    .run(generateId(), userId, feature, day, limit);
  return Number(res.changes) === 1 ? day : null;
}

/** AI xatosida kvotani qaytaradi (hech qachon 0 dan pastga tushmaydi). */
export function refundAiQuota(userId: string, day: string, feature: AiFeature = 'ai_generation'): void {
  getDatabase()
    .prepare('UPDATE usage_counters SET count = MAX(count - 1, 0) WHERE user_id = ? AND feature = ? AND day = ?')
    .run(userId, feature, day);
}

/** Moslik: eski nom. */
export function incrementAiUsage(userId: string, limit: number): boolean {
  return consumeAiQuota(userId, limit) !== null;
}

// ---------------------------------------------------------------------------
// Joriy (effektiv) huquqlar
// ---------------------------------------------------------------------------
interface SubRow {
  id: string;
  user_id: string;
  plan_id: PaidPlanId;
  starts_at: number;
  expires_at: number;
  status: string;
}

/** Hozir amal qilayotgan obuna: eng yuqori daraja, teng bo'lsa eng kech tugaydigani. */
function pickCurrent(userId: string, now: number): SubRow | null {
  const rows = getDatabase()
    .prepare(`
      SELECT * FROM subscriptions
      WHERE user_id = ? AND status IN ('active', 'scheduled') AND starts_at <= ? AND expires_at > ?
    `)
    .all(userId, now, now) as unknown as SubRow[];
  if (!rows.length) return null;
  rows.sort((a, b) => (PLAN_LEVEL[b.plan_id] - PLAN_LEVEL[a.plan_id]) || (b.expires_at - a.expires_at));
  return rows[0];
}

export function getEffectiveEntitlements(userId: string): EffectiveEntitlements {
  const now = Date.now();
  const cur = pickCurrent(userId, now);
  const plan: PlanId = cur ? cur.plan_id : 'free';
  let ent = PLAN_ENTITLEMENTS[plan] || PLAN_ENTITLEMENTS.free;
  // Admin qo'lda o'rnatgan shaxsiy AI limiti (tarifdan ustun)
  const ov = (getDatabase().prepare('SELECT ai_limit_override AS v FROM users WHERE id = ?').get(userId) as any)?.v;
  if (typeof ov === 'number' && ov >= 0) ent = { ...ent, ai_daily_limit: ov };
  const used = getDailyAiUsage(userId);
  return {
    plan,
    planName: PLAN_NAMES[plan] || plan,
    is_active: Boolean(cur),
    starts_at: cur?.starts_at || 0,
    expires_at: cur?.expires_at || 0,
    days_left: cur ? Math.max(0, Math.ceil((cur.expires_at - now) / DAY_MS)) : 0,
    entitlements: ent,
    ai_today: used,
    ai_remaining: Math.max(0, ent.ai_daily_limit - used),
  };
}

/** `users.subscription_*` — faqat tezkor ko'rsatish uchun keshlangan nusxa; haqiqat manbai `subscriptions`. */
export function syncUserPlan(userId: string): void {
  const eff = getEffectiveEntitlements(userId);
  getDatabase()
    .prepare('UPDATE users SET subscription_plan = ?, subscription_expires_at = ? WHERE id = ?')
    .run(eff.plan, eff.expires_at, userId);
}

/** Eski javob shakli (token, /api/subscriptions/status va h.k.) uchun. */
export function getSubscriptionStatus(userId: string) {
  const e = getEffectiveEntitlements(userId);
  return {
    plan: e.plan,
    is_active: e.is_active,
    expires_at: e.expires_at,
    days_left: e.days_left,
    daily_ai_limit: e.entitlements.ai_daily_limit,
    ai_tests_today: e.ai_today,
    ai_tests_remaining: e.ai_remaining,
  };
}

// ---------------------------------------------------------------------------
// activateSubscription — to'lov, admin, promo, trial uchun YAGONA kirish nuqtasi
// ---------------------------------------------------------------------------
export interface ActivateOptions {
  source?: 'payment' | 'admin_grant' | 'promo' | 'trial' | 'referral';
  orderId?: string;
  grantedBy?: string;
  note?: string;
  customDays?: number;
}

export interface ActivateResult {
  success: boolean;
  subscription?: { id: string; user_id: string; plan_id: string; starts_at: number; expires_at: number; status: string; mode: string };
  message?: string;
}

export function activateSubscription(userId: string, planId: PaidPlanId, options: ActivateOptions = {}): ActivateResult {
  const planInfo = PRICING_PLANS[planId];
  if (!planInfo) return { success: false, message: "Tarif ma'lumoti topilmadi." };
  const days = options.customDays ?? planInfo.durationDays;
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    return { success: false, message: "Kunlar soni 1..3650 oralig'ida butun son bo'lishi kerak." };
  }
  const db = getDatabase();
  const durationMs = days * DAY_MS;

  if (!getUser(userId)) upsertUser({ id: userId, first_name: 'Foydalanuvchi', role: 'student' });

  const result = inTransaction<ActivateResult>(() => {
    const now = Date.now();
    const cur = pickCurrent(userId, now);
    const newLevel = PLAN_LEVEL[planId];
    const source = options.source || 'payment';
    const subId = generateId();
    const insert = (starts: number, expires: number, status: 'active' | 'scheduled') =>
      db.prepare(`
        INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at, status, source, order_id, granted_by, note, reminded_3d, reminded_1d)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
      `).run(subId, userId, planId, starts, expires, status, source, options.orderId || null, options.grantedBy || null, options.note || null);
    const shiftScheduled = (delta: number, exceptId?: string) =>
      db.prepare(`
        UPDATE subscriptions SET starts_at = starts_at + ?, expires_at = expires_at + ?
        WHERE user_id = ? AND status = 'scheduled' AND id <> ?
      `).run(delta, delta, userId, exceptId || '');

    let starts = now, expires = now + durationMs, status: 'active' | 'scheduled' = 'active', mode = 'new';

    if (!cur) {
      insert(starts, expires, 'active');
    } else if (PLAN_LEVEL[cur.plan_id] === newLevel) {
      // 1) Bir xil tarif: muddat mavjud tugash sanasi ustiga qo'shiladi (joyida uzaytirish)
      mode = 'extend';
      starts = cur.starts_at;
      expires = cur.expires_at + durationMs;
      db.prepare(`
        UPDATE subscriptions SET expires_at = ?, reminded_3d = 0, reminded_1d = 0, order_id = COALESCE(?, order_id), note = COALESCE(?, note)
        WHERE id = ?
      `).run(expires, options.orderId || null, options.note || null, cur.id);
      shiftScheduled(durationMs);
      return {
        success: true,
        subscription: { id: cur.id, user_id: userId, plan_id: planId, starts_at: starts, expires_at: expires, status: 'active', mode },
      };
    } else if (newLevel > PLAN_LEVEL[cur.plan_id]) {
      // 2) Yuqori tarifga o'tish: eski tarifning QOLGAN KUNLARI yangisiga qo'shiladi
      mode = 'upgrade';
      const remaining = Math.max(0, cur.expires_at - now);
      expires = now + durationMs + remaining;
      db.prepare(`
        UPDATE subscriptions SET status = 'cancelled', note = COALESCE(note || ' | ', '') || ?
        WHERE user_id = ? AND status = 'active' AND plan_id <> ?
      `).run(`Upgraded to ${planId}`, userId, planId);
      insert(starts, expires, 'active');
      // Navbatdagi (past tarif) obunalar yangi tugash sanasidan keyin boshlanadi
      shiftScheduled(expires - cur.expires_at, subId);
    } else {
      // 3) Past tarif: joriy tugagach boshlanadigan navbatga qo'yiladi
      mode = 'scheduled';
      const lastEnd = (db.prepare(`SELECT MAX(expires_at) AS m FROM subscriptions WHERE user_id = ? AND status IN ('active','scheduled')`).get(userId) as any).m as number;
      const queued = db.prepare(`SELECT * FROM subscriptions WHERE user_id = ? AND status = 'scheduled' AND plan_id = ? AND expires_at = ?`).get(userId, planId, lastEnd) as SubRow | undefined;
      if (queued) {
        // Navbat oxiridagi shu tarif uzaytiriladi
        expires = queued.expires_at + durationMs;
        starts = queued.starts_at;
        db.prepare('UPDATE subscriptions SET expires_at = ? WHERE id = ?').run(expires, queued.id);
        return { success: true, subscription: { id: queued.id, user_id: userId, plan_id: planId, starts_at: starts, expires_at: expires, status: 'scheduled', mode } };
      }
      starts = lastEnd;
      expires = lastEnd + durationMs;
      status = 'scheduled';
      insert(starts, expires, 'scheduled');
    }

    return { success: true, subscription: { id: subId, user_id: userId, plan_id: planId, starts_at: starts, expires_at: expires, status, mode } };
  });

  if (result.success) {
    syncUserPlan(userId);
    // Tarif oshdi: joy yetmagani uchun vaqtincha turgan testlar endi saqlanadi
    keepTemporary(userId);
    // Admin amallarini chaqiruvchi (route/bot) o'zi audit ga yozadi; qolgan manbalar shu yerda yoziladi
    if (options.source !== 'admin_grant') try {
      addAuditLog(options.grantedBy || 'system', 'subscription_activated', 'user', userId, {
        plan: planId, days, source: options.source || 'payment', orderId: options.orderId, mode: result.subscription?.mode, note: options.note,
      });
    } catch {}
  }
  return result;
}

/**
 * Shu obunaga ilgari qo'shilgan kunlarni qaytarib oladi (bekor qilingan taklif mukofoti). Qaytaradi: nechta kun olindi.
 * O'tib ketgan kunlar olinmaydi. untilMs: obuna boshidan shu kunlar tugaguncha; undan keyin sotib olingan kunlarga tegilmaydi. Obuna tugagan yoki yuqori tarifga o'tib yopilgan bo'lsa 0: kunlari endi boshqa obunada.
 */
export function takeBackDays(subscriptionId: string, days: number, note: string, untilMs?: number | null): number {
  const db = getDatabase();
  const now = Date.now();
  const { taken, userId } = inTransaction(() => {
    const sub = db.prepare("SELECT * FROM subscriptions WHERE id = ? AND status IN ('active', 'scheduled') AND expires_at > ?").get(subscriptionId, now) as SubRow | undefined;
    if (!sub) return { taken: 0, userId: null };
    const end = Math.min(sub.expires_at, untilMs ? sub.starts_at + untilMs : sub.expires_at);
    const left = Math.min(days * DAY_MS, end - Math.max(now, sub.starts_at));
    if (left <= 0) return { taken: 0, userId: null };
    const ends = sub.expires_at - left;
    const over = ends <= Math.max(now, sub.starts_at);
    db.prepare("UPDATE subscriptions SET expires_at = ?, status = CASE WHEN ? THEN 'cancelled' ELSE status END, note = COALESCE(note || ' | ', '') || ? WHERE id = ?").run(ends, over ? 1 : 0, note, sub.id);
    // Undan keyin navbatda turgan obuna shuncha oldin boshlanadi: orada bo'sh kun qolmaydi
    db.prepare("UPDATE subscriptions SET starts_at = starts_at - ?, expires_at = expires_at - ? WHERE user_id = ? AND status = 'scheduled' AND starts_at >= ?").run(left, left, sub.user_id, sub.expires_at);
    return { taken: Math.ceil(left / DAY_MS), userId: sub.user_id };
  });
  if (userId) syncUserPlan(userId);
  return taken;
}

/** Barcha faol/navbatdagi obunalarni bekor qiladi (admin, qaytarish). */
export function cancelSubscription(userId: string, reason = 'Bekor qilindi', actorId = 'system'): boolean {
  const res = getDatabase()
    .prepare(`UPDATE subscriptions SET status = 'cancelled', note = ? WHERE user_id = ? AND status IN ('active','scheduled')`)
    .run(reason, userId);
  syncUserPlan(userId);
  try { addAuditLog(actorId, 'subscription_cancelled', 'user', userId, { reason }); } catch {}
  return Number(res.changes) > 0;
}

// ---------------------------------------------------------------------------
// Cron: tugash + eslatmalar
// ---------------------------------------------------------------------------
export interface CronNotice {
  userId: string;
  kind: 'expiring_3d' | 'expiring_1d' | 'expired';
  planId: string;
  expiresAt: number;
}

/**
 * Muddati o'tganlarni 'expired' qiladi, navbatdagilarni faollashtiradi va yuborilishi kerak bo'lgan
 * bildirishnomalar ro'yxatini qaytaradi (yuborish — services/subscription-cron.ts da).
 * Har bildirishnoma bir martadan chiqadi (reminded_* belgilari).
 */
export function checkAndExpireSubscriptions(now = Date.now()): { expiredCount: number; scheduledActivated: number; notices: CronNotice[] } {
  const db = getDatabase();
  const notices: CronNotice[] = [];

  const activated = db.prepare(`UPDATE subscriptions SET status = 'active' WHERE status = 'scheduled' AND starts_at <= ? AND expires_at > ?`).run(now, now);

  const toExpire = db.prepare(`SELECT * FROM subscriptions WHERE status = 'active' AND expires_at <= ?`).all(now) as unknown as SubRow[];
  db.prepare(`UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND expires_at <= ?`).run(now);

  const affected = new Set<string>(toExpire.map((s) => s.user_id));
  for (const s of toExpire) {
    // Navbatda davomi bo'lsa — "tugadi" emas, shunchaki almashadi
    const hasNext = pickCurrent(s.user_id, now);
    if (!hasNext) notices.push({ userId: s.user_id, kind: 'expired', planId: s.plan_id, expiresAt: s.expires_at });
  }

  // Eslatmalar: faqat oxirgi obuna (davomi yo'q) uchun
  const soon = db.prepare(`SELECT * FROM subscriptions WHERE status = 'active' AND expires_at > ? AND expires_at <= ?`).all(now, now + 3 * DAY_MS) as unknown as (SubRow & { reminded_3d: number; reminded_1d: number })[];
  for (const s of soon) {
    const hasLater = db.prepare(`SELECT 1 FROM subscriptions WHERE user_id = ? AND status = 'scheduled'`).get(s.user_id);
    if (hasLater) continue;
    const left = s.expires_at - now;
    if (left <= DAY_MS && !s.reminded_1d) {
      db.prepare('UPDATE subscriptions SET reminded_1d = 1, reminded_3d = 1 WHERE id = ?').run(s.id);
      notices.push({ userId: s.user_id, kind: 'expiring_1d', planId: s.plan_id, expiresAt: s.expires_at });
    } else if (left > DAY_MS && !s.reminded_3d) {
      db.prepare('UPDATE subscriptions SET reminded_3d = 1 WHERE id = ?').run(s.id);
      notices.push({ userId: s.user_id, kind: 'expiring_3d', planId: s.plan_id, expiresAt: s.expires_at });
    }
  }

  for (const uid of affected) syncUserPlan(uid);
  return { expiredCount: toExpire.length, scheduledActivated: Number(activated.changes), notices };
}

// ---------------------------------------------------------------------------
// Express middleware: paywall (402)
// ---------------------------------------------------------------------------
/** Imkoniyat uchun talab qilinadigan eng past tarif (paywall xabari uchun). */
export function minimumPlanFor(feature: keyof PlanEntitlements): PaidPlanId {
  for (const p of ['start', 'pro', 'master'] as PaidPlanId[]) {
    const v = PLAN_ENTITLEMENTS[p]?.[feature];
    if (Array.isArray(v) ? v.length > 0 : Boolean(v)) return p;
  }
  return 'master';
}

/** Xona tahlili yopiq bo'lsa 402 javobining tanasi, ochiq bo'lsa null. people — xonada yechganlar soni */
export function roomAnalysisLock(userId: string, people: number) {
  const { plan, entitlements } = getEffectiveEntitlements(userId);
  const limit = entitlements.room_analysis_people;
  if (people <= limit) return null;
  const need = (['start', 'pro', 'master'] as PaidPlanId[]).find((p) => PLAN_ENTITLEMENTS[p].room_analysis_people >= people);
  return {
    error: `Xona tahlili ${limit} kishigacha ochiq, bu xonada ${people} kishi yechdi.${need ? ` ${PRICING_PLANS[need].name} tarifida ochiladi.` : ''}`,
    code: 'FEATURE_LOCKED', feature: 'room_analysis_people', limit, people, requiredPlan: need, currentPlan: plan, paywall: true,
  };
}

export function requireFeature(feature: keyof PlanEntitlements, requiredPlan?: PaidPlanId) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Avval tizimga kiring.', code: 'UNAUTHORIZED' });
      return;
    }
    const eff = getEffectiveEntitlements(req.user.uid);
    const v = eff.entitlements[feature];
    const ok = Array.isArray(v) ? v.length > 0 : Boolean(v);
    if (!ok) {
      const need = requiredPlan || minimumPlanFor(feature);
      res.status(402).json({
        error: `Ushbu imkoniyat uchun ${PRICING_PLANS[need]?.name || need} tarifi (yoki yuqorisi) kerak.`,
        code: 'FEATURE_LOCKED',
        feature,
        requiredPlan: need,
        currentPlan: eff.plan,
        paywall: true,
      });
      return;
    }
    next();
  };
}

/** Eksport formati uchun paywall: `:format` yoki `?format=` bo'yicha. */
export function requireExportFormat(getFormat: (req: Request) => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Avval tizimga kiring.', code: 'UNAUTHORIZED' });
      return;
    }
    const fmt = getFormat(req);
    const eff = getEffectiveEntitlements(req.user.uid);
    if (!eff.entitlements.export_formats.includes(fmt)) {
      const need = (['pro', 'master'] as PaidPlanId[]).find((p) => PLAN_ENTITLEMENTS[p].export_formats.includes(fmt)) || 'pro';
      res.status(402).json({
        error: `"${fmt}" formatida eksport uchun ${PRICING_PLANS[need]?.name || need} tarifi kerak.`,
        code: 'FEATURE_LOCKED',
        feature: 'export_formats',
        format: fmt,
        requiredPlan: need,
        currentPlan: eff.plan,
        paywall: true,
      });
      return;
    }
    next();
  };
}

/**
 * AI kvotasini atomik sarflaydi. Handler 4xx/5xx bilan tugasa, kvota avtomatik qaytariladi
 * (javob "finish" bo'lganda status >= 400 bo'lsa).
 */
export function requireAiQuota(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.uid) {
    res.status(401).json({ error: 'AI test yaratish uchun avval tizimga kiring.', code: 'UNAUTHORIZED' });
    return;
  }
  const uid = req.user.uid;
  if (!isAiEnabled()) {
    res.status(503).json({ error: AI_DISABLED_MESSAGE, code: 'AI_DISABLED' });
    return;
  }
  const eff = getEffectiveEntitlements(uid);
  const limit = eff.entitlements.ai_daily_limit;
  const day = consumeAiQuota(uid, limit);
  if (!day) {
    res.status(402).json({
      error: `Bugungi AI test limitingiz (${limit} ta) tugadi. Tarifingizni oshiring yoki HEMIS testlaridan bepul foydalaning.`,
      code: 'QUOTA_EXCEEDED',
      feature: 'ai_generation',
      limit,
      used: eff.ai_today,
      currentPlan: eff.plan,
      paywall: true,
    });
    return;
  }
  let refunded = false;
  const refund = () => {
    if (!refunded) {
      refunded = true;
      try { refundAiQuota(uid, day); } catch {}
    }
  };
  (res.locals as any).refundAiQuota = refund;
  res.on('finish', () => {
    if (res.statusCode >= 400) refund();
  });
  res.on('close', () => {
    if (!res.writableFinished) refund();
  });
  next();
}
