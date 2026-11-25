/**
 * M2 — Tizim sozlamalari (admin o'zgartiradi): AI o'chirgich (kill switch) va h.k.
 * Qiymatlar `app_settings` jadvalida; o'qish har safar bazadan (sozlama o'zgarsa darhol kuchga kiradi).
 */
import { getDatabase } from './db.ts';

export function getSetting(key: string, fallback: string | null = null): string | null {
  const row = getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string, updatedBy = 'system'): void {
  getDatabase()
    .prepare(`
      INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
    `)
    .run(key, value, updatedBy);
}

/** AI o'chirgich: admin o'chirsa barcha AI generatsiya (web + bot) to'xtaydi. Standart: yoqilgan. */
export function isAiEnabled(): boolean {
  return getSetting('ai_enabled', 'true') !== 'false';
}

export const AI_DISABLED_MESSAGE = "AI test yaratish vaqtincha o'chirilgan. Iltimos, keyinroq urinib ko'ring yoki HEMIS fayldan foydalaning.";
