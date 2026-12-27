/** v6/F1 — Imtihon sozlamasi: nechta savol tushadi, qancha vaqt beriladi. Server, bot va sahifalar uchun umumiy. */

import type { Drill } from './progress.ts';

/** Boshlash oynasidagi tayyor tugmalar. Bundan boshqasini odam o'zi yozadi */
export const COUNT_CHOICES = [20, 30, 50];
/** Shundan ko'p savoli bor testda tanlaydigan narsa bor: boshlashdan oldin oyna chiqadi. Kichik test avvalgidek darhol boshlanadi */
export const ASK_FROM = COUNT_CHOICES[0];
/** Bitta imtihonga birlashtiriladigan testlar. Eng katta fayl eng kichik qismlarga bo'linsa ham sig'adi */
export const MAX_TOGETHER = 100;
export const MAX_MINUTES = 600;

/** random — tasodifiy, unseen — hali tushmaganlari oldin, weak — xato qilinganlari oldin */
export type PickOrder = 'random' | 'unseen' | 'weak';
export interface ExamSetup {
  count?: number;
  /** 0 — vaqt chegarasi yo'q */
  minutes?: number;
  /** Savollar oralig'i, 1 dan, ikkala chekkasi ham kiradi */
  from?: number;
  to?: number;
  pick?: PickOrder;
  /** Bir nechta testdan tuzilgan imtihon */
  quizIds?: string[];
  /** Daftar yoki kunlik rejadan ochilgan mashq. Testning o'z urinishiga tegmaydi */
  drill?: Drill;
}

/** Qisqa imtihon vaqti testnikiga mutanosib: 300 savolga 240 daqiqa bo'lsa, 30 tasiga 24. Testda vaqt chegarasi bo'lmasa, 0 */
export const minutesFor = (minutes: number, total: number, count: number) =>
  (minutes && total ? Math.max(1, Math.ceil((minutes * Math.min(count, total)) / total)) : 0);

export interface RoomSetup { count?: number; minutes?: number }
/** Fayl qismining nomi oraliq bilan boshlanadi ("301–600: Tarix"). Faylning o'z nomi: "Tarix" */
export const withoutRange = (title: string) => title.replace(/^\d+–\d+: /, '');

const COUNTS = '(?:__(\\d{1,4})(?:_(\\d{1,3}))?)?';
const ROOM = new RegExp(`^quiz_([\\w-]+?)${COUNTS}$`);
/** Guruhda xona ochadigan havola qiymati: quiz_<id> yoki quiz_<id>__<savol>_<daqiqa>. Savol 0 — hammasi. Telegram 64 belgigacha oladi. */
export const roomParam = (quizId: string, { count = 0, minutes }: RoomSetup = {}) =>
  `quiz_${quizId}${count || minutes !== undefined ? `__${count}${minutes === undefined ? '' : `_${minutes}`}` : ''}`;
export function parseRoomParam(param: string): ({ quizId: string } & RoomSetup) | null {
  const m = ROOM.exec(param);
  if (!m) return null;
  return { quizId: m[1], count: Number(m[2]) || undefined, minutes: m[3] === undefined ? undefined : Math.min(Number(m[3]), MAX_MINUTES) };
}

/** Xona va natija matni: "300 savoldan 30 tasi, 24 daqiqa" */
export function examSize(total: number, count?: number | null, minutes?: number | null): string {
  const size = count && count < total ? `${total} savoldan ${count} tasi` : `${total} savol`;
  return minutes ? `${size}, ${minutes} daqiqa` : size;
}
