/** v6/F2 — savoldagi rasmlar: server, bot va klient uchun umumiy. */

/**
 * Rasm turgan joy. Bazadagi matnda rasm saqlangan bo'lsa ham qoladi: .txt va Excel nusxada, eslatmada va rasmni bilmaydigan
 * eski versiyada savol "rasmsiz, lekin butun" bo'lib ko'rinmasin.
 */
export const IMAGE_MARK = '[rasm]';

/** file: tasodifiy nom, undan savol, variant yoki javob haqida hech narsa bilinmaydi. w, h: ekranda joyni oldindan ajratish uchun */
export interface Img { file: string; w: number; h: number }
export interface WithImages {
  images?: Img[];
  /** Har variantga bitta ro'yxat, variantlar bilan bir tartibda. Rasmi yo'q variantda bo'sh */
  optionImages?: Img[][];
}

/** Bitta rasm shundan katta bo'lmaydi. Muharrir kattasini o'zi kichraytirib yuboradi */
export const MAX_IMAGE_BYTES = 1024 * 1024;
/** Savolning o'zida yoki bitta variantida */
export const MAX_IMAGES_PER_PLACE = 6;

/** Katta faylning hajmi deyarli doim rasmlardan: ularni olib tashlash emas, siqish maslahat beriladi */
export const tooBigFile = (mb: number) => `Fayl ${mb} MB dan katta. Word'da rasmlarni siqing (Compress Pictures, «Сжать рисунки») yoki faylni ikkiga bo'lib yuboring.`;

export const imageUrl = (file: string) => `/api/media/${file}`;
export const hasImages = (q: WithImages) => Boolean(q.images?.length || q.optionImages?.some((list) => list.length));

/** Rasm yonida turadigan matn: rasmning o'zi ko'ringan joyda [rasm] belgisi ortiqcha */
export const textBeside = (text: string, images?: Img[]) =>
  (images?.length ? text.split(IMAGE_MARK).join(' ').replace(/ {2,}/g, ' ').trim() : text);
/** Variantning gapda aytiladigan nomi: matni, faqat rasmdan iborat bo'lsa "B variant" */
export const optionName = (q: WithImages & { options: string[] }, k: number) => textBeside(q.options[k] ?? '', q.optionImages?.[k]) || `${String.fromCharCode(65 + k)} variant`;
/** Bazaga yoziladigan matn: rasmi bor joyda belgi doim turadi */
export const markedText = (text: string, images?: Img[]) =>
  (images?.length && !text.includes(IMAGE_MARK) ? `${text} ${IMAGE_MARK}`.trim() : text);
