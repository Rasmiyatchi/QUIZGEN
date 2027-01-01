/** v6/F9.1 — Promokod: server, bot va klient uchun umumiy qism. */

/** Katta-kichik harf va bo'sh joy farq qilmaydi: "talaba 2027" = "TALABA2027" */
export const cleanPromo = (code: unknown): string => String(code ?? '').replace(/\s+/g, '').toUpperCase();

/** Odam kod o'rniga butun havolani qo'ysa ham bo'ladi */
export const promoFromText = (text: string): string => cleanPromo(/(?:promo_|[?&]promo=)([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? text);

/** /pricing sahifasi, kod o'zi kiritilgan holda */
export const promoPath = (code: string) => `/pricing?promo=${code}`;

export type PromoReason = 'missing' | 'expired' | 'exhausted' | 'used' | 'closed' | 'tries';
type PaidPlan = 'start' | 'pro' | 'master';

/** Kod nima berishi. Summalarni doim server hisoblaydi */
export type PromoOffer =
  | { valid: false; reason: PromoReason; message: string }
  /** Bepul kun. later: odamda yuqoriroq tarif bor, kunlar u tugagach boshlanadi */
  | { valid: true; kind: 'days'; code: string; planId: PaidPlan; planName: string; days: number; later: boolean }
  /** Chegirma. planId null: hamma tarifga. prices: qaysi tarif qancha bo'ladi, so'mda */
  | { valid: true; kind: 'discount'; code: string; text: string; planId: PaidPlan | null; planName: string; prices: Partial<Record<PaidPlan, number>> };
export type PromoDiscount = Extract<PromoOffer, { kind: 'discount' }>;
export type PromoDays = Extract<PromoOffer, { kind: 'days' }>;

/** Bepul kun havola bosilishi bilan ochilmaydi: avval shu so'raladi */
export const daysQuestion = (o: PromoDays) => `${o.planName} tarifi ${o.days} kunga ochiladi. Ishlataymi?`;
export const DAYS_LATER = 'Sizda yuqoriroq tarif bor. Bu kunlar u tugagach boshlanadi.';
/** Kod boshqa tarifga tegishli bo'lsa */
export const onlyFor = (o: PromoDiscount) => `Promokod faqat «${o.planName}» tarifi uchun`;
