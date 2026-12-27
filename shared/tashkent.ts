/**
 * Toshkent kuni va soati: server va klient uchun umumiy (v5/F8).
 *
 * O'zbekistonda soat yil bo'yi UTC+5. Kun "2026-12-25" ko'rinishida yuradi: matn bo'lib solishtiriladi va telefon soat mintaqasiga bog'liq emas.
 */
export const DAY_MS = 86_400_000;
export const TASHKENT_MS = 5 * 3_600_000;
/** SQLite'da UTC vaqtni Toshkent kuniga aylantirish: date(ustun, SQL_TASHKENT) */
export const SQL_TASHKENT = '+5 hours';

export const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
export const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const tashkentDay = (ms = Date.now()) => new Date(ms + TASHKENT_MS).toISOString().slice(0, 10);
/** "09:05" */
export const tashkentTime = (ms = Date.now()) => new Date(ms + TASHKENT_MS).toISOString().slice(11, 16);
/** "29-dekabr, 14:30" */
export const momentText = (ms: number) => { const day = tashkentDay(ms); return `${Number(day.slice(8))}-${MONTHS[Number(day.slice(5, 7)) - 1]}, ${tashkentTime(ms)}`; };
/** Shu Toshkent kuni boshlangan payt, ms */
export const dayStart = (day: string) => utc(day) - TASHKENT_MS;
export const addDays = (day: string, n: number) => new Date(utc(day) + n * DAY_MS).toISOString().slice(0, 10);
/** Bugundan o'sha kungacha: ertaga 1, bugun 0, kecha -1 */
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS);
/** Shu kun turgan haftaning dushanbasi */
export const monday = (day: string) => addDays(day, -((new Date(utc(day)).getUTCDay() + 6) % 7));
/** Haqiqiy sana ("2026-02-30" emas) */
export const isDay = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(utc(v)) && new Date(utc(v)).toISOString().slice(0, 10) === v;

/** "5-yanvar, seshanba", boshqa yil bo'lsa ham yil yozilmaydi: sessiya bir necha haftada */
export function examDayText(day: string): string {
  const d = new Date(utc(day));
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}, ${WEEKDAYS[d.getUTCDay()]}`;
}
