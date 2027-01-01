/**
 * v6/F9.2 — Odam botga yozgan savol qaysi adminga qaysi xabar bo'lib borgani. Admin o'sha xabarga javob (reply) qilsa, kimga yuborish shu yerdan olinadi.
 * Kimligi xabar matnidan o'qilmaydi: uni odamning o'zi yozadi. Savolning matni bazada saqlanmaydi.
 */
import { getDatabase } from './db.ts';
import { inTransaction } from './entitlements.ts';

/** ask: "Savol yozish", pay: /paysupport. Har birining hisobi alohida: to'lov murojaati oddiy savolni kutib qolmaydi */
export type SupportKind = 'ask' | 'pay';
export interface Asked { user_id: string; user_message_id: number; kind: SupportKind }

const EVERY_MS = 10 * 60_000;

/** Shu turdagi keyingi xabargacha qancha qoldi, ms. 0: hozir yozsa bo'ladi */
export function supportWait(userId: string, kind: SupportKind, now = Date.now()): number {
  const { at } = getDatabase().prepare('SELECT MAX(created_at) AS at FROM support_messages WHERE user_id = ? AND kind = ?').get(userId, kind) as { at: number | null };
  return Math.max(0, (at ?? 0) + EVERY_MS - now);
}

export function saveSupport(asked: Asked, copies: { adminId: string; messageId: number }[], now = Date.now()): void {
  const add = getDatabase().prepare('INSERT OR REPLACE INTO support_messages (admin_id, message_id, user_id, user_message_id, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  inTransaction(() => copies.forEach((c) => add.run(c.adminId, c.messageId, asked.user_id, asked.user_message_id, asked.kind, now)));
}

/** Adminning chatidagi shu xabar kimning savoli edi */
export function askedBy(adminId: string, messageId: number): Asked | null {
  const row = getDatabase().prepare('SELECT user_id, user_message_id, kind FROM support_messages WHERE admin_id = ? AND message_id = ?').get(adminId, messageId);
  return (row as unknown as Asked) ?? null;
}
