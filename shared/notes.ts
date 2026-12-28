/** v6/F3 — savolga talaba izohi va "Javob xato" belgisi: server va klient uchun umumiy. */

export const NOTE_MIN = 3;
export const NOTE_MAX = 300;

/** Izohdan shikoyat sabablari */
export const NOTE_REASONS = [
  ['wrong', "Izoh noto'g'ri"],
  ['offensive_content', 'Nomaqbul yoki haqoratli matn'],
  ['spam', 'Reklama yoki keraksiz gap'],
] as const;
export type NoteReason = (typeof NOTE_REASONS)[number][0];

/** Ko'rinmaydigan belgilar: ular bilan havolani yashirib yozish mumkin */
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
/** Bitta abzas: ortiqcha bo'sh joy va qatorlar izohni cho'zib yubormaydi */
export const cleanNote = (text: string) => text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();

/**
 * Havola yoki @nom. Nuqtadan keyin bo'sh joy qo'yilmagan oddiy gap ("bo'ladi.Me'yor", "java.io") havola deb olinmaydi,
 * shuning uchun domen oxirlari ro'yxat bilan beriladi, qolganlari faqat "/" bilan kelsa ushlanadi.
 */
const LINK = new RegExp([
  String.raw`\b(?:https?|ftp|tg):\/\/`,
  String.raw`\bwww\.`,
  String.raw`\b(?:t|telegram)\.me\b`,
  String.raw`@[a-z][a-z0-9_]{4,}`,
  String.raw`\b[a-z0-9-]{2,}\.(?:com|uz|ru|org|info|biz|xyz|link|site|online|shop|store|click|club|live|app|dev|gg|ly)(?![\w'ʻʼ‘’-])`,
  String.raw`\b[a-z0-9-]{2,}\.[a-z]{2,}\/[a-z0-9_@-]`,
].join('|'), 'i');
export const hasLink = (text: string) => LINK.test(cleanNote(text).normalize('NFKC'));

/** null — yozsa bo'ladi. Matn cleanNote dan o'tgan bo'lishi kerak */
export function noteProblem(text: string): string | null {
  if (text.length < NOTE_MIN) return 'Izoh yozing.';
  if (text.length > NOTE_MAX) return `Izoh ${NOTE_MAX} belgidan oshmasin.`;
  return hasLink(text) ? "Izohda havola va @nom bo'lmaydi. Qoidaning o'zini yozing." : null;
}
