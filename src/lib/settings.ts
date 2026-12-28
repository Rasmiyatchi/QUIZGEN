/**
 * M2 — Tizim sozlamalari (admin o'zgartiradi): AI o'chirgich (kill switch), to'lov kartasi, Telegram Stars.
 * Qiymatlar `app_settings` jadvalida; o'qish har safar bazadan (sozlama o'zgarsa darhol kuchga kiradi).
 */
import { cardText } from '../../shared/card.ts';
import { getDatabase } from './db.ts';
import { env } from './env.ts';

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

/** AI izoh (v6/F3.3). Standart: o'chiq. AI ning o'zi o'chirilgan yoki kalit yo'q bo'lsa, bu ham ishlamaydi. */
export function isExplainEnabled(): boolean {
  return getSetting('ai_explain_enabled', 'false') === 'true' && isAiEnabled() && Boolean(env.GEMINI_API_KEY);
}

export interface PaymentCard { number: string; holder: string; bank: string; enabled: boolean }

/** Karta admin panelda kiritiladi. Hali kiritilmagan bo'lsa, `.env` dagi qiymat ishlaydi. */
export function paymentCard(): PaymentCard & { source: 'panel' | 'env' | null } {
  const saved = getSetting('payment_card');
  if (saved) return { ...(JSON.parse(saved) as PaymentCard), source: 'panel' };
  const number = env.MANUAL_PAYMENT_CARD || env.MANUAL_PAYMENT_CARD_NUMBER || '';
  return { number: cardText(number), holder: env.MANUAL_PAYMENT_CARD_HOLDER || '', bank: env.MANUAL_PAYMENT_BANK || '', enabled: Boolean(number), source: number ? 'env' : null };
}

export function savePaymentCard(card: PaymentCard, adminId: string): void {
  setSetting('payment_card', JSON.stringify({ ...card, number: cardText(card.number) }), adminId);
}

/** Stars yoqilganmi. Admin panelda belgilanmagan bo'lsa, `.env` dagi STARS_ENABLED. Narxi bo'sh tarifda baribir ko'rinmaydi. */
export function isStarsEnabled(): boolean {
  const saved = getSetting('stars_enabled');
  return saved === null ? env.STARS_ENABLED : saved === 'true';
}

export const AI_DISABLED_MESSAGE = "AI test yaratish vaqtincha o'chirilgan. Iltimos, keyinroq urinib ko'ring yoki HEMIS fayldan foydalaning.";
