/**
 * v5/F8.6 — O'lchov: odamlar qayerda to'xtab qolyapti va qaytib kelyaptimi. Hammasi o'z bazamizda, tashqi analitika yo'q.
 *
 * Yozuvda faqat voqea nomi, kim va kichik raqamlar turadi: savol matni, fayl nomi va shaxsiy ma'lumot yozilmaydi.
 * Voqea yozilmay qolsa, foydalanuvchining ishi to'xtamaydi.
 */
import { getDatabase } from './db.ts';
import { reportError } from './error-report.ts';
import { SQL_TASHKENT, TASHKENT_MS, addDays, tashkentDay } from '../../shared/tashkent.ts';

/** Voronka qadamlari, tartibi bilan */
export const EVENTS = ['file_upload', 'review_done', 'quiz_start', 'quiz_finish', 'room_join', 'paywall_view', 'payment_done'] as const;
/** Voronkaga kirmaydigan, faqat sanab boriladigan voqealar */
type CountedName = 'tg_quiz_start' | 'tg_quiz_finish' | 'live_start' | 'live_finish' | 'live_to_app' | 'gate_view' | 'gate_pass' | 'gate_leave';
export type EventName = (typeof EVENTS)[number] | CountedName;
/** Odamning o'zi qilmagan, server yozib qo'ygan voqea: u shu kuni kelgan deb sanalmaydi */
export const NOT_A_VISIT = "name <> 'gate_leave'";
type Props = Record<string, string | number | boolean | null | undefined>;

export function track(name: EventName, userId: string | null, props?: Props): void {
  try {
    if (userId?.startsWith('demo_')) return;
    getDatabase().prepare('INSERT INTO events (name, user_id, props) VALUES (?, ?, ?)').run(name, userId, props ? JSON.stringify(props) : null);
  } catch (e: any) {
    reportError('Voqeani yozish', e);
  }
}

/** Toshkent bo'yicha `day` kuni boshlanishi, bazadagi ko'rinishda (UTC) */
const startOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - TASHKENT_MS).toISOString().slice(0, 19).replace('T', ' ');

export interface FunnelStep { name: EventName; people: number; times: number }
export interface Retention { size: number; back: number }
export interface UsageReport {
  days: number;
  funnel: FunnelStep[];
  /** 1 va 7 kundan keyin qaytganlar */
  day1: Retention;
  day7: Retention;
}

/**
 * Voronka: oxirgi `days` kunda har bir qadamni nechta odam bosib o'tgan.
 * Qaytish: birinchi kunidan roppa-rosa 1 (7) kun o'tib yana kelganlar. Shu kuni hali tugamaganlar hisobga olinmaydi.
 */
export function usageReport(days: number, now = Date.now()): UsageReport {
  const db = getDatabase();
  const today = tashkentDay(now);
  const from = addDays(today, 1 - days);
  const rows = db.prepare('SELECT name, COUNT(DISTINCT user_id) AS people, COUNT(*) AS times FROM events WHERE created_at >= ? GROUP BY name').all(startOf(from)) as any[];
  const by = new Map(rows.map((r) => [r.name, r]));
  const back = (gap: number): Retention => {
    const r = db.prepare(`
      WITH visits AS (
        SELECT DISTINCT user_id, date(created_at, '${SQL_TASHKENT}') AS day FROM events WHERE user_id IS NOT NULL AND ${NOT_A_VISIT}
      ), first AS (
        SELECT user_id, MIN(day) AS day FROM visits GROUP BY user_id
      )
      SELECT COUNT(*) AS size, COUNT(v.user_id) AS back
      FROM first f LEFT JOIN visits v ON v.user_id = f.user_id AND v.day = date(f.day, '+${gap} days')
      WHERE f.day >= ? AND f.day <= ?
    `).get(addDays(from, -gap), addDays(today, -gap - 1)) as any;
    return { size: Number(r.size), back: Number(r.back) };
  };
  return {
    days,
    funnel: EVENTS.map((name) => ({ name, people: Number(by.get(name)?.people ?? 0), times: Number(by.get(name)?.times ?? 0) })),
    day1: back(1),
    day7: back(7),
  };
}

