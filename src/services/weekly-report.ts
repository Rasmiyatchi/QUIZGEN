/**
 * v6/F7.3 — Haftalik hisobot: dushanba 09:00 da (Toshkent) adminlarga o'tgan haftaning bitta xabari.
 *
 *  - Hafta avval belgilanadi, xabar keyin ketadi: server o'rtada o'chsa ham ikki marta bormaydi.
 *  - 09:00 da server o'chib turgan bo'lsa, shu dushanbaning o'zida keyinroq yuboriladi. Seshanbaga qolib ketgani yuborilmaydi.
 *  - Faqat sonlar: hech kimning ismi, testi yoki yozgani xabarga tushmaydi.
 */
import fs from 'node:fs';
import { DATA_DIR, getDatabase } from '../lib/db.ts';
import { NOT_A_VISIT } from '../lib/events.ts';
import { cacheStats } from '../lib/file-cache.ts';
import { mediaBytes } from '../lib/media.ts';
import { getSetting, setSetting } from '../lib/settings.ts';
import { tellAdmins } from './telegram-bot.ts';
import { addDays, dayStart, monday, MONTHS, tashkentDay, tashkentTime } from '../../shared/tashkent.ts';

const SEND_AT = '09:00';
const SETTING = 'weekly_report_on';
const RETRY_MS = 10 * 60_000;
const MAX_TRIES = 6;

export interface WeekNumbers {
  newUsers: number;
  /** Shu haftadan oldin ro'yxatdan o'tib, shu haftada yana ishlatganlar */
  returned: number;
  files: number;
  payments: number;
  som: number;
  stars: number;
  aiUsd: number;
}

/** `from` dushanbasidan boshlangan yetti kun */
export function weekNumbers(from: string): WeekNumbers {
  const db = getDatabase();
  const start = dayStart(from);
  const end = dayStart(addDays(from, 7));
  const text = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const range = [text(start), text(end)];
  const row = (sql: string, ...args: (string | number)[]) => db.prepare(sql).get(...args) as any;
  const paid = row(`
    SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN payment_method = 'stars' THEN 0 ELSE amount END), 0) AS som,
           COALESCE(SUM(CASE WHEN payment_method = 'stars' THEN stars_amount ELSE 0 END), 0) AS stars
    FROM orders WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?`, ...range);
  return {
    newUsers: row("SELECT COUNT(*) AS n FROM users WHERE id NOT LIKE 'demo_%' AND created_at >= ? AND created_at < ?", ...range).n,
    returned: row(`
      SELECT COUNT(DISTINCT e.user_id) AS n FROM events e JOIN users u ON u.id = e.user_id
      WHERE e.created_at >= ? AND e.created_at < ? AND u.created_at < ? AND ${NOT_A_VISIT}`, ...range, range[0]).n,
    files: row("SELECT COUNT(*) AS n FROM events WHERE name = 'file_upload' AND created_at >= ? AND created_at < ?", ...range).n,
    payments: paid.n,
    som: paid.som,
    stars: paid.stars,
    aiUsd: row('SELECT COALESCE(SUM(cost_usd_micro), 0) AS n FROM ai_usage WHERE created_at >= ? AND created_at < ?', start, end).n / 1e6,
  };
}

const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const size = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);

function money(w: WeekNumbers): string {
  if (!w.payments) return "yo'q";
  const sums = [...(w.som ? [`${grouped(w.som)} so'm`] : []), ...(w.stars ? [`${grouped(w.stars)} Stars`] : [])];
  return `${w.payments} ta${sums.length ? `, ${sums.join(' va ')}` : ''}`;
}

/** "21-dekabr – 27-dekabr" */
function weekText(from: string): string {
  const day = (d: string) => `${Number(d.slice(8))}-${MONTHS[Number(d.slice(5, 7)) - 1]}`;
  return `${day(from)} – ${day(addDays(from, 6))}`;
}

export function buildWeeklyReport(now = Date.now()): string {
  const from = addDays(monday(tashkentDay(now)), -7);
  const w = weekNumbers(from);
  const p = weekNumbers(addDays(from, -7));
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const disk = fs.statfsSync(DATA_DIR);
  const dbBytes = Number((getDatabase().prepare('SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size').get() as any).n);
  return [
    `<b>Haftalik hisobot</b>\n${weekText(from)}. Qavs ichida undan oldingi hafta.`,
    [
      `Yangi odam: <b>${w.newUsers}</b> (${p.newUsers})`,
      `Qaytganlar: <b>${w.returned}</b> (${p.returned})`,
      `Yuklangan fayl: <b>${w.files}</b> (${p.files})`,
      `To'lov: <b>${money(w)}</b> (${money(p)})`,
      `AI xarajati: <b>${usd(w.aiUsd)}</b> (${usd(p.aiUsd)})`,
    ].join('\n'),
    `Diskda <b>${size(disk.bavail * disk.bsize)}</b> bo'sh, jami ${size(disk.blocks * disk.bsize)}.\nBaza ${size(dbBytes)} (shundan fayl keshi ${size(cacheStats().bytes)}), rasmlar ${size(mediaBytes())}.`,
  ].join('\n\n');
}

let retryAt = 0;
let tries = 0;
let running = false;

/** Har daqiqada chaqiriladi. true: hisobot hozir yuborildi */
export async function sendWeeklyReport(now = Date.now(), send: (text: string) => Promise<boolean> = tellAdmins): Promise<boolean> {
  const today = tashkentDay(now);
  if (running || today !== monday(today) || tashkentTime(now) < SEND_AT || now < retryAt) return false;
  const last = getSetting(SETTING);
  if (last === today) return false;
  running = true;
  try {
    const text = buildWeeklyReport(now);
    setSetting(SETTING, today);
    if (await send(text).catch(() => false)) {
      tries = 0;
      return true;
    }
    // Telegram javob bermadi: bir necha marta qayta uriniladi, keyin shu hafta tashlab ketiladi
    if (++tries < MAX_TRIES) {
      retryAt = now + RETRY_MS;
      setSetting(SETTING, last ?? '');
    } else tries = 0;
    return false;
  } finally {
    running = false;
  }
}
