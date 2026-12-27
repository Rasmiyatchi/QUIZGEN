/** v6/F1.4 — Saqlash joyi to'lganda tuzilgan test haqida: bot va sahifalar bir xil gapiradi */
import { momentText } from './tashkent.ts';

/** Ro'yxatdagi qisqa belgi */
export const temporaryShort = (expiresAt: number) => `vaqtincha, ${momentText(expiresAt)} da o'chadi`;
export const temporaryText = (expiresAt: number) =>
  `Testlar limitingiz to'lgan, shuning uchun bu test vaqtincha turibdi: ${momentText(expiresAt)} da o'chadi. Natijangiz tarixda qoladi. Joy bo'shasa, test ham saqlanib qoladi.`;
