/** v6/F9.3 — Majburiy obuna: bot, sayt va admin panel uchun umumiy matn va turlar. Qaror serverda (src/services/gate.ts). */

export const GATE_MAX = 3;

/** second: birinchi fayl erkin, first: birinchi fayldan, start: /start dan keyin */
export type GateWhen = 'second' | 'first' | 'start';
/** Odam nima qilmoqchi edi: botni ochish, fayl yuborish yoki testni boshqa yo'l bilan tuzish */
export type GateAction = 'start' | 'file' | 'create';
export const GATE_STOPS: Record<GateWhen, GateAction[]> = { second: ['file'], first: ['file'], start: ['start', 'file', 'create'] };

/** Odamga ko'rinadigani */
export interface GateChat { title: string; url: string; kind: 'channel' | 'group' }

const both = (chats: GateChat[], channel: string, group: string, mixed: string) =>
  chats.every((c) => c.kind === 'channel') ? channel : chats.every((c) => c.kind === 'group') ? group : mixed;

export const gateTitle = (chats: GateChat[]) => `Davom etish uchun ${chats.length === 1
  ? both(chats, 'kanalimizga', 'guruhimizga', '')
  : both(chats, 'kanallarimizga', 'guruhlarimizga', 'kanal va guruhlarimizga')} a'zo bo'ling`;

/** "A'zo bo'ldim" bosildi, lekin bu kanallarda odam ko'rinmadi. names: matnda ko'rsatishga tayyor nomlar */
export const gateLeft = (names: string[]) => `Hali a'zo emassiz: ${names.join(', ')}.`;

/** Yuborilgan fayl qayta so'ralmaydi */
export const keptFiles = (n: number) => `${n > 1 ? `${n} ta faylingiz` : 'Faylingiz'} saqlanib turibdi, qayta yuborish shart emas.`;

/** Admin paneldagi tanlov nomlari */
export const GATE_WHEN: Record<GateWhen, string> = { second: 'Ikkinchi fayldan', first: 'Birinchi fayldan', start: 'Boshidan' };
