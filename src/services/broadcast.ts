/**
 * v5/F1.1 — Ommaviy xabar. Bot buyrug'i (/broadcast) va admin panel shu xizmatdan foydalanadi.
 *
 *  - fonda ishlaydi: chaqiruvchi darhol javob oladi;
 *  - sekundiga ko'pi bilan 25 ta xabar (Telegram ommaviy xabarga taxminan 30 tagacha ruxsat beradi);
 *  - 429 kelsa `retry_after` sekund hamma yuborish to'xtaydi, xabar navbat boshiga qaytadi;
 *  - 403 (bot bloklangan yoki akkaunt o'chirilgan): foydalanuvchi belgilanadi va keyingi xabarlarga kirmaydi.
 *    U botga yana yozsa, belgi olinadi (src/bot/index.ts).
 *  - bir vaqtda bitta xabarnoma: aks holda tezlik chegarasi ikki barobar oshib ketadi.
 */
import { createBroadcast, getBroadcastRecipients, markBotBlocked, updateBroadcast, type BroadcastSegment } from '../lib/db.ts';
import { escapeHtml } from '../lib/security.ts';
import { reportError } from '../lib/error-report.ts';

export const BROADCAST_PER_SECOND = 25;
/** Telegram xabar chegarasi */
export const BROADCAST_MAX_LENGTH = 4096;
const INTERVAL_MS = 1000 / BROADCAST_PER_SECOND;
const MAX_PARALLEL = 10;
const MAX_ATTEMPTS = 5;

export interface TelegramReply {
  ok: boolean;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}
export interface BroadcastResult {
  total: number;
  sent: number;
  blocked: number;
  failed: number;
  status: 'completed' | 'interrupted';
}
export type StartResult =
  | { ok: true; broadcast: any; done: Promise<BroadcastResult> }
  | { ok: false; code: 'BUSY' | 'NO_BOT' | 'EMPTY' | 'TOO_LONG'; message: string };

let active: Promise<BroadcastResult> | null = null;
let stopping = false;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function callSendMessage(botToken: string, chatId: string, text: string): Promise<TelegramReply> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
  });
  return (await res.json()) as TelegramReply;
}

async function deliverAll(id: string, userIds: string[], text: string, botToken: string): Promise<BroadcastResult> {
  const r: BroadcastResult = { total: userIds.length, sent: 0, blocked: 0, failed: 0, status: 'completed' };
  const queue = userIds.map((userId) => ({ userId, attempts: 0 }));
  const inFlight = new Set<Promise<void>>();
  let nextAt = 0;
  let pausedUntil = 0;
  let savedAt = Date.now();

  const deliver = async (item: { userId: string; attempts: number }) => {
    item.attempts++;
    try {
      const reply = await callSendMessage(botToken, item.userId, text);
      if (reply.ok) { r.sent++; return; }
      if (reply.error_code === 429 && item.attempts < MAX_ATTEMPTS) {
        pausedUntil = Math.max(pausedUntil, Date.now() + (reply.parameters?.retry_after ?? 1) * 1000);
        queue.unshift(item);
        return;
      }
      if (reply.error_code === 403) { markBotBlocked(item.userId); r.blocked++; return; }
      r.failed++;
      console.warn(`[Broadcast] ${item.userId}: ${reply.error_code} ${reply.description}`);
    } catch (e: any) {
      // Javob kelmadi: xabar yetgan bo'lishi mumkin, shuning uchun qayta yuborilmaydi (ikki marta bormasin)
      r.failed++;
      console.warn(`[Broadcast] ${item.userId}: ${e?.message || e}`);
    }
  };

  while (queue.length || inFlight.size) {
    if (stopping && queue.length) { r.status = 'interrupted'; queue.length = 0; continue; }
    if (!queue.length || inFlight.size >= MAX_PARALLEL) { await Promise.race(inFlight); continue; }
    const wait = Math.max(nextAt, pausedUntil) - Date.now();
    if (wait > 0) { await sleep(Math.min(wait, 500)); continue; }
    nextAt = Date.now() + INTERVAL_MS;
    const job: Promise<void> = deliver(queue.shift()!).finally(() => inFlight.delete(job));
    inFlight.add(job);
    if (Date.now() - savedAt > 2000) { savedAt = Date.now(); updateBroadcast(id, { sent: r.sent, failed: r.blocked + r.failed }); }
  }
  updateBroadcast(id, { sent: r.sent, failed: r.blocked + r.failed, status: r.status });
  return r;
}

export function startBroadcast(opts: { adminId: string; message: string; segment?: BroadcastSegment; botToken: string }): StartResult {
  const message = (opts.message || '').trim();
  if (!message) return { ok: false, code: 'EMPTY', message: 'Xabar matni kerak.' };
  if (message.length > BROADCAST_MAX_LENGTH) return { ok: false, code: 'TOO_LONG', message: `Xabar ${BROADCAST_MAX_LENGTH} belgidan oshmasin.` };
  if (!opts.botToken) return { ok: false, code: 'NO_BOT', message: "Bot sozlanmagan, xabar yuborib bo'lmaydi." };
  if (active) return { ok: false, code: 'BUSY', message: 'Avvalgi xabarnoma hali yuborilmoqda. Tugashini kuting.' };

  const segment = opts.segment || 'all';
  const recipients = getBroadcastRecipients(segment);
  const broadcast = createBroadcast(opts.adminId, message, segment, recipients.length);
  const done = deliverAll(broadcast.id, recipients, escapeHtml(message), opts.botToken).finally(() => { active = null; });
  active = done;
  done.catch((e) => reportError('Xabarnoma yuborish', e));
  return { ok: true, broadcast, done };
}

/** Server to'xtaganda: yangi xabar yuborilmaydi, yo'ldagilari tugaydi, hisob bazaga yoziladi. */
export async function stopBroadcast(): Promise<void> {
  if (!active) return;
  stopping = true;
  await active.catch(() => {});
  stopping = false;
}
