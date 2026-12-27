/** v6/F4.5 — Muhrlar: har biri bitta aniq ish uchun, bir marta beriladi. Tasodifiy sovg'a yo'q, hech qanday funksiyani ochmaydi. */

/** Shundan kichik testda "to'lgan daftar" va "xatosiz varaq" muhri berilmaydi */
export const SEAL_MIN_QUESTIONS = 20;

export const SEALS = [
  { id: 'first_file', title: 'Birinchi fayl', how: 'Fayldan birinchi testingizni tuzing' },
  { id: 'first_exam', title: 'Birinchi imtihon', how: 'Bitta imtihonni yakunlang' },
  { id: 'clean', title: 'Xatosiz varaq', how: `Kamida ${SEAL_MIN_QUESTIONS} savolli imtihonni xatosiz yakunlang` },
  { id: 'day', title: 'Kun muhri', how: 'Bir kunning hamma vazifasini bajaring' },
  { id: 'week', title: '7 kun', how: '7 kun ketma-ket yeching' },
  { id: 'month', title: '30 kun', how: '30 kun ketma-ket yeching' },
  { id: 'cells_100', title: '100 katak', how: "Daftarda 100 ta katakni to'ldiring" },
  { id: 'cells_1000', title: '1000 katak', how: "Daftarda 1000 ta katakni to'ldiring" },
  { id: 'closed_100', title: '100 xato', how: 'Oldin adashgan 100 ta savolingizni to\'g\'ri toping' },
  { id: 'page', title: "To'lgan daftar", how: "Bitta testning hamma katagini to'ldiring" },
  { id: 'room', title: 'Guruh xonasi', how: 'Guruhingizda xona oching' },
  { id: 'goal', title: 'Guruh maqsadi', how: "Guruhingiz bilan birga maqsadga yeting" },
] as const;

export type SealId = (typeof SEALS)[number]['id'];
export const sealTitle = (id: SealId) => SEALS.find((s) => s.id === id)?.title ?? '';
