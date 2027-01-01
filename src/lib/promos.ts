/**
 * v6/F9.1 — Promokodlar: tekshirish, chegirma hisobi, ishlatish va admin ro'yxati.
 *
 * Bir odam bitta kodni bir marta ishlatadi: promo_redemptions da (promo_id, user_id) yagona.
 * Bepul kun darhol ishlatiladi. Chegirma esa buyurtma to'langanda: to'lanmagan buyurtma kodni sarflamaydi.
 */
import crypto from 'node:crypto';
import { cleanPromo, type PromoOffer, type PromoReason } from '../../shared/promo.ts';
import { momentText } from '../../shared/tashkent.ts';
import { getDatabase, type OrderRecord } from './db.ts';
import { activateSubscription, getEffectiveEntitlements, inTransaction, PLAN_LEVEL } from './entitlements.ts';
import { env } from './env.ts';
import { formatSom, PLAN_NAMES, PRICING_PLANS } from './plan-defaults.ts';

type PlanId = OrderRecord['plan'];
export interface PromoRow {
  id: string;
  code: string;
  type: 'percent' | 'fixed' | 'free_days';
  value: number;
  plan_id: PlanId | null;
  /** 0: chegarasiz */
  max_uses: number;
  current_uses: number;
  /** 0: muddatsiz */
  expires_at: number;
  is_active: number;
  created_at: string;
}

export const PROMO_ERRORS: Record<PromoReason, string> = {
  missing: "Bunday promokod yo'q. Harflarini tekshiring.",
  expired: 'Promokod muddati tugagan.',
  exhausted: "Promokodni boshqalar ishlatib bo'lgan.",
  used: 'Bu promokodni oldin ishlatgansiz.',
  closed: 'Promokod tegishli tarif hozir sotuvda emas.',
  tries: "Juda ko'p urinish. Bir soatdan keyin qayta urinib ko'ring.",
};

/** To'lov tizimlari nol so'mlik buyurtmani olmaydi: chegirma qancha bo'lsa ham shuncha qoladi */
export const MIN_ORDER_SOM = 1000;

const one = (sql: string, ...values: any[]) => getDatabase().prepare(sql).get(...values) as any;
export const promoByCode = (code: string) => one('SELECT * FROM promo_codes WHERE code = ?', cleanPromo(code)) as PromoRow | undefined;
export const promoCodeById = (id: string): string | undefined => one('SELECT code FROM promo_codes WHERE id = ?', id)?.code;
const usedBy = (promoId: string, userId: string) => Boolean(one('SELECT 1 FROM promo_redemptions WHERE promo_id = ? AND user_id = ?', promoId, userId));
const exhausted = (p: PromoRow) => p.max_uses > 0 && p.current_uses >= p.max_uses;

// ---------- Tekshirish ----------

/** O'zi ishlatgan odamga "boshqalar ishlatib bo'lgan" emas, o'z sababi aytiladi: shuning uchun `used` birinchi */
function problem(p: PromoRow | undefined, userId?: string): PromoReason | null {
  if (!p) return 'missing';
  if (userId && usedBy(p.id, userId)) return 'used';
  // Admin to'xtatgan kod ham tugagan hisoblanadi: harflari to'g'ri, qayta yozish yordam bermaydi
  if (!p.is_active || (p.expires_at > 0 && p.expires_at < Date.now())) return 'expired';
  return exhausted(p) ? 'exhausted' : null;
}

function discountOf(p: PromoRow, price: number): number {
  const off = p.type === 'percent' ? Math.round((price * p.value) / 100) : p.type === 'fixed' ? Math.round(p.value) : 0;
  return Math.max(0, Math.min(off, price - MIN_ORDER_SOM));
}
const planOf = (p: PromoRow) => p.plan_id || 'start';
const discountText = (p: PromoRow) => (p.type === 'percent' ? `${p.value}% chegirma` : `${formatSom(p.value)} chegirma`);

/** Bitta tarif uchun tekshiruv: buyurtma shu bilan ochiladi */
export function validatePromoCode(code: string, planId: string, userId?: string): { valid: boolean; discountAmount: number; freeDays?: number; promo?: PromoRow; message?: string } {
  const promo = promoByCode(code);
  const why = problem(promo, userId);
  if (why) return { valid: false, discountAmount: 0, message: PROMO_ERRORS[why] };
  if (promo!.plan_id && promo!.plan_id !== planId) {
    return { valid: false, discountAmount: 0, message: `Bu promokod faqat «${PLAN_NAMES[promo!.plan_id] || promo!.plan_id}» tarifi uchun.` };
  }
  return { valid: true, discountAmount: discountOf(promo!, PRICING_PLANS[planId as PlanId]?.price || 0), freeDays: promo!.type === 'free_days' ? promo!.value : 0, promo };
}

/** Kod nima beradi: odamga ko'rsatiladigan taklif. Hech narsa sarflanmaydi */
export function promoOffer(code: string, userId?: string): PromoOffer {
  const p = promoByCode(code);
  const why = problem(p, userId);
  if (why) return { valid: false, reason: why, message: PROMO_ERRORS[why] };
  const planId = planOf(p!), planName = PLAN_NAMES[planId] || planId;
  if (p!.type === 'free_days') {
    const now = userId ? getEffectiveEntitlements(userId).plan : 'free';
    return { valid: true, kind: 'days', code: p!.code, planId, planName, days: daysOf(p!), later: PLAN_LEVEL[now] > PLAN_LEVEL[planId] };
  }
  const prices = Object.fromEntries((Object.keys(PRICING_PLANS) as PlanId[])
    .filter((id) => PRICING_PLANS[id].isActive && (!p!.plan_id || p!.plan_id === id))
    .map((id) => [id, PRICING_PLANS[id].price - discountOf(p!, PRICING_PLANS[id].price)]));
  if (!Object.keys(prices).length) return { valid: false, reason: 'closed', message: PROMO_ERRORS.closed };
  return { valid: true, kind: 'discount', code: p!.code, text: discountText(p!), planId: p!.plan_id || null, planName: p!.plan_id ? planName : '', prices };
}

// ---------- Ishlatish ----------

const daysOf = (p: PromoRow) => Math.max(1, Math.round(Number(p.value)));

/** Ishlatilganini yozadi. false: bu odam kodni oldin ishlatgan yoki kod o'chirilgan. Tranzaksiya ichida chaqiriladi */
export function recordPromoRedemption(code: string, userId: string, orderId?: string): boolean {
  const promo = promoByCode(code);
  if (!promo) return false;
  const ins = getDatabase().prepare('INSERT OR IGNORE INTO promo_redemptions (id, promo_id, user_id, order_id) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), promo.id, userId, orderId || null);
  if (Number(ins.changes) !== 1) return false;
  getDatabase().prepare('UPDATE promo_codes SET current_uses = current_uses + 1 WHERE id = ?').run(promo.id);
  return true;
}

/** Bepul kun: tarif shu zahoti ochiladi. Tekshiruv ham, yozuv ham bitta tranzaksiyada */
export function redeemFreeDaysPromo(userId: string, code: string): { success: boolean; message: string; plan?: PlanId; days?: number; starts?: number; until?: number; later?: boolean } {
  try {
    return inTransaction(() => {
      const promo = promoByCode(code);
      const why = problem(promo, userId);
      if (why) return { success: false, message: PROMO_ERRORS[why] };
      if (promo!.type !== 'free_days') return { success: false, message: "Bu promokod chegirma uchun: tarifni tanlab, to'lov paytida kiriting." };
      const plan = planOf(promo!), days = daysOf(promo!);
      if (!recordPromoRedemption(promo!.code, userId)) return { success: false, message: PROMO_ERRORS.used };
      const act = activateSubscription(userId, plan, { source: 'promo', customDays: days, note: `Promo: ${promo!.code}` });
      if (!act.success) throw new Error(act.message || 'Obuna faollashtirilmadi');
      const { starts_at: starts, expires_at: until, status } = act.subscription!;
      const later = status === 'scheduled';
      return {
        success: true, plan, days, starts, until, later,
        message: later ? `Qo'shildi. Hozirgi tarifingiz tugagach, ${momentText(starts)} da boshlanadi.` : `Ochildi. ${momentText(until)} gacha.`,
      };
    });
  } catch (e: any) {
    return { success: false, message: e.message };
  }
}

// ---------- Chegirmali buyurtma ----------

/** Shu odamning boshqa buyurtmasi kodni ishlatib bo'lgan yoki cheki ko'rikda turibdi */
function takenByOther(o: { id?: string; user_id: string; promo_code: string }): boolean {
  const promo = promoByCode(o.promo_code);
  return Boolean(promo && one('SELECT 1 FROM promo_redemptions WHERE promo_id = ? AND user_id = ? AND order_id IS NOT ?', promo.id, o.user_id, o.id ?? null))
    || Boolean(one("SELECT 1 FROM orders WHERE user_id = ? AND promo_code = ? AND status = 'pending_review' AND id IS NOT ?", o.user_id, o.promo_code, o.id ?? null));
}
type PromoOrder = Pick<OrderRecord, 'id' | 'user_id' | 'promo_code'>;
/** Bitta kod bilan ikkita buyurtma ochib, ikkalasini ham arzon to'lab bo'lmaydi */
export const promoTaken = (o: PromoOrder): boolean => Boolean(o.promo_code) && takenByOther({ ...o, promo_code: o.promo_code! });

/**
 * Pul o'tishidan oldingi tekshiruv. null: to'lasa bo'ladi.
 * Muddati tekshirilmaydi: buyurtma kod amalda paytida ochilgan, odam shu summani ko'rgan.
 */
export function promoProblem(o: PromoOrder): string | null {
  if (!o.promo_code) return null;
  if (takenByOther({ ...o, promo_code: o.promo_code })) return PROMO_ERRORS.used;
  const promo = promoByCode(o.promo_code);
  return promo && exhausted(promo) ? PROMO_ERRORS.exhausted : null;
}

/** Yangi buyurtma uchun chegirma. Yaroqsiz kod xato beradi: odam to'liq narxni bilmay to'lab qo'ymasin */
export function orderDiscount(code: string, plan: PlanId, userId: string): { code: string; discount: number } {
  const chk = validatePromoCode(code, plan, userId);
  if (!chk.valid) throw new Error(chk.message);
  if (chk.freeDays) throw new Error("Bu promokod bepul kun beradi, to'lov kerak emas: uni tariflar sahifasida ishlating.");
  if (takenByOther({ user_id: userId, promo_code: chk.promo!.code })) throw new Error("Shu promokod bilan yuborgan chekingiz tekshirilyapti.");
  return { code: chk.promo!.code, discount: chk.discountAmount };
}

// ---------- Kodni tanlab topishga qarshi ----------

/** Soatiga: kirgan odam uid bo'yicha, mehmon IP bo'yicha. Yotoqxonada yuzlab odam bitta IP'da, shuning uchun mehmonniki keng */
export const PROMO_TRIES = { user: 20, guest: 100 };
const HOUR = 3_600_000;
const tries = new Map<string, { n: number; until: number }>();
/** Sayt, Mini App va bot bitta hisobdan yuradi. false: urinishlar tugagan. count false: faqat so'raladi, sanalmaydi */
export function promoTry(key: string, max: number, { count = true, now = Date.now() } = {}): boolean {
  if (tries.size > 5000) for (const [k, t] of tries) if (t.until <= now) tries.delete(k);
  let t = tries.get(key);
  if (!t || t.until <= now) tries.set(key, (t = { n: 0, until: now + HOUR }));
  if (!count) return t.n < max;
  return ++t.n <= max;
}

/** Bot uchun taklif. Yozilgan kod va havola doim sanaladi, tugmadagi kod (oldin tekshirilgan) faqat yaroqsiz chiqsa */
export function countedOffer(userId: string, code: string, typed: boolean): PromoOffer {
  const key = `u:${userId}`;
  if (!promoTry(key, PROMO_TRIES.user, { count: typed })) return { valid: false, reason: 'tries', message: PROMO_ERRORS.tries };
  const offer = promoOffer(code, userId);
  if (!typed && !offer.valid) promoTry(key, PROMO_TRIES.user);
  return offer;
}

// ---------- Admin ----------

/** expiresDays 0: muddatsiz. Kod band bo'lsa xato beradi: eskisi va uning hisobi jim almashib ketmaydi */
export function createPromoCode(code: string, type: PromoRow['type'], value: number, planId?: string, maxUses = 100, expiresDays = 30) {
  const id = crypto.randomUUID(), clean = cleanPromo(code);
  const expiresAt = expiresDays > 0 ? Date.now() + expiresDays * 24 * HOUR : 0;
  getDatabase().prepare(`
    INSERT INTO promo_codes (id, code, type, value, plan_id, max_uses, current_uses, expires_at, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, datetime('now'))
  `).run(id, clean, type, value, planId || null, maxUses, expiresAt);
  return { id, code: clean, type, value, plan_id: planId, max_uses: maxUses, expires_at: expiresAt };
}
export const getPromoCodes = () => getDatabase().prepare('SELECT * FROM promo_codes ORDER BY created_at DESC, rowid DESC').all() as unknown as PromoRow[];
export const deletePromoCode = (id: string) => Number(getDatabase().prepare('DELETE FROM promo_codes WHERE id = ?').run(id).changes) > 0;
export function updatePromoCode(id: string, patch: { isActive?: boolean; maxUses?: number; expiresAt?: number; value?: number }): boolean {
  const { isActive, maxUses, expiresAt, value } = patch;
  const sets = Object.entries({ is_active: isActive === undefined ? undefined : Number(isActive), max_uses: maxUses, expires_at: expiresAt, value }).filter(([, v]) => v !== undefined) as [string, number][];
  if (!sets.length) return false;
  return Number(getDatabase().prepare(`UPDATE promo_codes SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...sets.map(([, v]) => v), id).changes) > 0;
}

/** Tarqatiladigan havola: bot chatini ochadi, kodni o'zi kiritadi. Bot ulanmagan bo'lsa saytniki */
export const promoLink = (code: string) => (env.TELEGRAM_BOT_TOKEN ? `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=promo_${code}` : `${env.APP_URL}/pricing?promo=${code}`);
/** Kanalga qo'yiladigan tayyor matn */
export function promoPost(p: PromoRow): string {
  const plan = `«${PLAN_NAMES[planOf(p)] || planOf(p)}»`;
  return [
    `QUIZGEN promokodi: ${p.code}`,
    p.type === 'free_days' ? `${plan} tarifi ${daysOf(p)} kunga bepul ochiladi.` : p.plan_id ? `${plan} tarifiga ${discountText(p)}.` : `Tariflarga ${discountText(p)}.`,
    p.max_uses > 0 && `Birinchi ${p.max_uses} kishi uchun.`,
    p.expires_at > 0 && `Muddati: ${momentText(p.expires_at)} gacha.`,
    `\nIshlatish: ${promoLink(p.code)}`,
  ].filter(Boolean).join('\n');
}

export interface PromoUse { user_id: string; first_name: string | null; username: string | null; created_at: string; order_id: string | null; plan: PlanId | null; amount: number | null; status: OrderRecord['status'] | null }
/** Kim qachon ishlatgani. Chegirmada buyurtmasi bilan */
export function promoUses(id: string, limit = 30, offset = 0): { uses: PromoUse[]; total: number } {
  const uses = getDatabase().prepare(`
    SELECT r.user_id, u.first_name, u.username, r.created_at, r.order_id, o.plan, o.amount, o.status
    FROM promo_redemptions r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN orders o ON o.id = r.order_id
    WHERE r.promo_id = ? ORDER BY r.created_at DESC, r.rowid DESC LIMIT ? OFFSET ?
  `).all(id, Math.min(limit, 100), offset) as unknown as PromoUse[];
  return { uses, total: Number(one('SELECT COUNT(*) AS n FROM promo_redemptions WHERE promo_id = ?', id).n) };
}
