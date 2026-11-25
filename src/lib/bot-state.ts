/**
 * M4 — Bot holati (wizard) bazada: server qayta ishga tushsa ham, webhook bir nechta nusxada ishlasa ham
 * foydalanuvchi ustasi yo'qolmaydi. Holat 2 soatdan keyin eskiradi.
 */
import { getDatabase } from './db.ts';

export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

export interface BotSession {
  state: string;
  data: Record<string, any>;
}

export function getSession(userId: string | number): BotSession {
  const row = getDatabase().prepare('SELECT state, data, updated_at FROM bot_sessions WHERE user_id = ?').get(String(userId)) as any;
  if (!row || Date.now() - Number(row.updated_at) > SESSION_TTL_MS) return { state: 'idle', data: {} };
  try {
    return { state: row.state, data: JSON.parse(row.data || '{}') };
  } catch {
    return { state: 'idle', data: {} };
  }
}

export function setSession(userId: string | number, state: string, data: Record<string, any> = {}): void {
  getDatabase()
    .prepare(`
      INSERT INTO bot_sessions (user_id, state, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, data = excluded.data, updated_at = excluded.updated_at
    `)
    .run(String(userId), state, JSON.stringify(data), Date.now());
}

/** Holatning faqat bir qismini yangilaydi (state o'zgarmaydi, data birlashtiriladi). */
export function patchSession(userId: string | number, patch: Record<string, any>, state?: string): BotSession {
  const cur = getSession(userId);
  const next = { state: state ?? cur.state, data: { ...cur.data, ...patch } };
  setSession(userId, next.state, next.data);
  return next;
}

export function clearSession(userId: string | number): void {
  getDatabase().prepare('DELETE FROM bot_sessions WHERE user_id = ?').run(String(userId));
}

export function purgeExpiredSessions(): number {
  return Number(getDatabase().prepare('DELETE FROM bot_sessions WHERE updated_at < ?').run(Date.now() - SESSION_TTL_MS).changes);
}
