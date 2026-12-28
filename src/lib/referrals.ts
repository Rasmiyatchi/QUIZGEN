/**
 * v6/F6 — Do'st taklif qilish.
 *
 * Do'st hisoblanadi: havola bilan kelgan, hisobi shu payt ochilgan va birinchi testini tugatgan odam. O'zini o'zi taklif qilib
 * bo'lmaydi: hisob Telegram ID bilan ochiladi, ilgari kirgan ID esa yangi emas. Shartlar va mukofot: plan-defaults.ts, REFERRAL.
 *
 * Mukofotlar soni doim hisobdagi do'stlar soniga teng yuritiladi (`settle`). Admin soxta do'stni chiqarsa, ortiqcha mukofotning
 * ishlatilmagan kunlari qaytarib olinadi. Keyin son yana yetsa, faqat o'sha olingan kunlar qaytariladi: jami kunlar oshib ketmaydi.
 */
import crypto from 'crypto';
import { getDatabase, generateId, getUser } from './db.ts';
import { activateSubscription, inTransaction, takeBackDays } from './entitlements.ts';
import { PLAN_NAMES, REFERRAL, type PaidPlanId } from './plan-defaults.ts';
import { STREAK_MIN } from '../../shared/progress.ts';

const DEMO = (id: string) => id.startsWith('demo_');
/** Adashtirmaydigan belgilar: 0 va o, 1 va l yo'q */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Odamning havolasidagi kod. Birinchi so'ralganda beriladi. Telegram ID emas: havolani ko'rgan odam uni bilmasligi kerak */
export function refCode(userId: string): string {
  const db = getDatabase();
  const mine = () => (db.prepare('SELECT ref_code AS c FROM users WHERE id = ?').get(userId) as { c: string | null } | undefined)?.c;
  for (let i = 0; i < 5 && !mine(); i++) {
    const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    db.prepare('UPDATE OR IGNORE users SET ref_code = ? WHERE id = ? AND ref_code IS NULL').run(code, userId);
  }
  return mine() || '';
}

/** Yangi hisob taklif havolasi bilan ochildi. Hisob yangi ekanini chaqiruvchi biladi (yozishdan oldin tekshirgan). */
export function joinByLink(friendId: string, startParam: string | null | undefined): boolean {
  const code = /^ref_([a-z0-9]{4,20})$/.exec(startParam || '')?.[1];
  if (!code || DEMO(friendId)) return false;
  const referrer = getDatabase().prepare('SELECT id, is_banned FROM users WHERE ref_code = ?').get(code) as { id: string; is_banned: number | null } | undefined;
  if (!referrer || referrer.is_banned || referrer.id === friendId) return false;
  return Number(getDatabase().prepare('INSERT OR IGNORE INTO referrals (friend_id, referrer_id, created_at) VALUES (?, ?, ?)').run(friendId, referrer.id, Date.now()).changes) === 1;
}

const countFriends = (referrerId: string): { counted: number; waiting: number } => {
  const r = getDatabase().prepare(`
    SELECT COUNT(qualified_at) AS counted, COUNT(*) - COUNT(qualified_at) AS waiting FROM referrals WHERE referrer_id = ? AND cancelled_at IS NULL
  `).get(referrerId) as any;
  return { counted: Number(r.counted), waiting: Number(r.waiting) };
};
interface Reward { id: string; user_id: string; subscription_id: string; plan_id: PaidPlanId; days: number; until_ms: number | null; created_at: number; revoked_at: number | null; days_taken: number | null }
const rewardsOf = (userId: string) => getDatabase().prepare('SELECT * FROM referral_rewards WHERE user_id = ? ORDER BY created_at DESC, rowid DESC').all(userId) as unknown as Reward[];
const earned = (counted: number) => Math.min(REFERRAL.max, Math.floor(counted / REFERRAL.friends));

export interface Settled { given: number; scheduled: boolean; takenBack: { days: number; of: number }[] }

/** Mukofotlarni hisobdagi do'stlar soniga moslaydi: yetishmasa beradi, ortiq bo'lsa qaytarib oladi */
function settle(referrerId: string, by?: string): Settled {
  const db = getDatabase();
  const result: Settled = { given: 0, scheduled: false, takenBack: [] };
  const give = (days: number) => {
    const res = activateSubscription(referrerId, REFERRAL.plan, { source: 'referral', customDays: days, grantedBy: by, note: "Do'st taklif qilgani uchun" });
    if (!res.success) throw new Error(res.message);
    result.scheduled ||= res.subscription!.mode === 'scheduled';
    return { subscription: res.subscription!.id, until: res.subscription!.expires_at - res.subscription!.starts_at };
  };
  inTransaction(() => {
    const rewards = rewardsOf(referrerId);
    const active = rewards.filter((r) => !r.revoked_at);
    // Eng yangisi birinchi olinadi, eng eskisi birinchi qaytadi: kunlar obunada mukofotlar tartibida turadi
    const revoked = rewards.filter((r) => r.revoked_at).reverse();
    const due = earned(countFriends(referrerId).counted) - active.length;
    for (let i = 0; i < due; i++) {
      const old = revoked[i];
      if (old) {
        const again = old.days_taken ? { ...give(old.days_taken), days: old.days_taken } : { subscription: old.subscription_id, until: old.until_ms, days: old.days };
        db.prepare('UPDATE referral_rewards SET revoked_at = NULL, days_taken = NULL, subscription_id = ?, until_ms = ?, days = ? WHERE id = ?').run(again.subscription, again.until, again.days, old.id);
        if (old.days_taken) result.given++;
      } else {
        const fresh = give(REFERRAL.days);
        db.prepare('INSERT INTO referral_rewards (id, user_id, subscription_id, plan_id, days, until_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(generateId(), referrerId, fresh.subscription, REFERRAL.plan, REFERRAL.days, fresh.until, Date.now());
        result.given++;
      }
    }
    for (const extra of active.slice(0, Math.max(0, -due))) {
      const days = takeBackDays(extra.subscription_id, extra.days, 'Taklif mukofoti bekor qilindi', extra.until_ms);
      db.prepare('UPDATE referral_rewards SET revoked_at = ?, days_taken = ? WHERE id = ?').run(Date.now(), days, extra.id);
      result.takenBack.push({ days, of: extra.days });
    }
  });
  return result;
}

/**
 * Odam test tugatdi. Taklif bilan kelgan bo'lsa va bu uning birinchi to'liq urinishi bo'lsa, do'st hisoblanadi.
 * Deyarli bo'sh topshirilgan urinish sanalmaydi: ketma-ketlik kabi, kamida STREAK_MIN ta javob (kichik testda hammasi).
 */
export function qualifyFriend(friendId: string, attempt: { id: string; answered: number; total: number }): { referrerId: string; counted: number; settled: Settled } | null {
  if (!attempt.total || attempt.answered < Math.min(STREAK_MIN, attempt.total)) return null;
  return inTransaction(() => {
    const row = getDatabase().prepare(`
      UPDATE referrals SET qualified_at = ?, attempt_id = ? WHERE friend_id = ? AND qualified_at IS NULL RETURNING referrer_id, cancelled_at
    `).get(Date.now(), attempt.id, friendId) as { referrer_id: string; cancelled_at: number | null } | undefined;
    if (!row || row.cancelled_at || (getUser(row.referrer_id) as any)?.is_banned) return null;
    return { referrerId: row.referrer_id, counted: countFriends(row.referrer_id).counted, settled: settle(row.referrer_id) };
  });
}

/** Odamning o'ziga ko'rsatiladigan holati. Do'stlarning ismi chiqmaydi */
export function referralOf(userId: string) {
  const { friends, days, plan, max } = REFERRAL;
  const rewards = rewardsOf(userId).filter((r) => !r.revoked_at).length;
  return { friends, days, planName: PLAN_NAMES[plan] || plan, max, ...countFriends(userId), rewards };
}

// ---------- Admin ----------
export interface Referrer { id: string; first_name: string | null; username: string | null; is_banned: number | null; joined: number; counted: number; cancelled: number; rewards: number; last_at: number }
export function listReferrers({ q = '', limit = 30, offset = 0 }: { q?: string; limit?: number; offset?: number }): { referrers: Referrer[]; total: number; totals: { joined: number; counted: number; rewards: number } } {
  const db = getDatabase();
  const like = `%${q.trim().replace(/^@/, '').replace(/[\\%_]/g, '\\$&')}%`;
  const where = `(${['r.referrer_id', 'u.first_name', 'u.username'].map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`;
  const from = `FROM referrals r LEFT JOIN users u ON u.id = r.referrer_id WHERE ${where}`;
  const [take, skip] = [Math.min(Math.max(Math.trunc(limit) || 30, 1), 200), Math.max(Math.trunc(offset) || 0, 0)];
  const referrers = db.prepare(`
    SELECT r.referrer_id AS id, u.first_name, u.username, u.is_banned, COUNT(*) AS joined,
           SUM(r.qualified_at IS NOT NULL AND r.cancelled_at IS NULL) AS counted, COUNT(r.cancelled_at) AS cancelled,
           (SELECT COUNT(*) FROM referral_rewards w WHERE w.user_id = r.referrer_id AND w.revoked_at IS NULL) AS rewards,
           MAX(COALESCE(r.qualified_at, r.created_at)) AS last_at
    ${from} GROUP BY r.referrer_id ORDER BY last_at DESC LIMIT ? OFFSET ?
  `).all(like, like, like, take, skip) as any[];
  const total = Number((db.prepare(`SELECT COUNT(DISTINCT r.referrer_id) AS c ${from}`).get(like, like, like) as any).c);
  const t = db.prepare(`
    SELECT COUNT(*) AS joined, COALESCE(SUM(qualified_at IS NOT NULL AND cancelled_at IS NULL), 0) AS counted,
           (SELECT COUNT(*) FROM referral_rewards WHERE revoked_at IS NULL) AS rewards FROM referrals
  `).get() as any;
  return { referrers, total, totals: { joined: Number(t.joined), counted: Number(t.counted), rewards: Number(t.rewards) } };
}

/** Bitta odam taklif qilganlar: har birining birinchi testi bilan. Soxta hisobni shundan bilsa bo'ladi: bir necha soniyada topshirilgan test */
export function friendsOf(referrerId: string) {
  return getDatabase().prepare(`
    SELECT r.friend_id AS id, u.first_name, u.username, r.created_at, r.qualified_at, r.cancelled_at,
           a.total, a.percentage, a.time_spent_seconds, z.title AS quiz_title, z.user_id = r.friend_id AS own_quiz,
           (SELECT COUNT(*) FROM attempts x WHERE x.user_id = r.friend_id AND x.status = 'completed') AS attempts
    FROM referrals r LEFT JOIN users u ON u.id = r.friend_id LEFT JOIN attempts a ON a.id = r.attempt_id LEFT JOIN quizzes z ON z.id = a.quiz_id
    WHERE r.referrer_id = ? ORDER BY r.created_at DESC LIMIT 500
  `).all(referrerId) as any[];
}

/** Do'stlarni hisobdan chiqaradi yoki qaytaradi, mukofotlarni shunga moslaydi. friendId berilmasa, shu odam taklif qilganlarning hammasi */
export function setCancelled(referrerId: string, cancelled: boolean, by: string, friendId?: string): { changed: number; settled: Settled } {
  return inTransaction(() => {
    const changed = Number(getDatabase().prepare(`
      UPDATE referrals SET cancelled_at = ?, cancelled_by = ? WHERE referrer_id = ? AND (cancelled_at IS NULL) = ? ${friendId ? 'AND friend_id = ?' : ''}
    `).run(cancelled ? Date.now() : null, cancelled ? by : null, referrerId, cancelled ? 1 : 0, ...(friendId ? [friendId] : [])).changes);
    return { changed, settled: changed ? settle(referrerId, by) : { given: 0, scheduled: false, takenBack: [] } };
  });
}
