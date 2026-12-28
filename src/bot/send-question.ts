/** Savolni Telegram'ga yuborish: shaxsiy quiz (chat-solve.ts) va guruhdagi jonli quiz (live-game.ts) uchun bitta joy. */
import { GrammyError, HttpError, InputFile, type Api } from 'grammy';
import { mediaPath } from '../lib/media.ts';
import type { Img } from '../../shared/media.ts';
import type { AskPart } from './poll.ts';

export interface Host {
  api: Api;
  token: string;
  appUrl: string;
  /** Guruhdagi Mini App havolalari uchun */
  username?: string;
}

export const html = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
/** Javobsiz qolgan ulanish quizni daqiqalab ushlab turmasin */
const TIMEOUT_MS = 30_000;

class NoImage extends Error {}
/** Telegram rasm qilib oladigan o'lcham. Uzun formula kabi rasm fayl bo'lib ketadi: u ham ochiladi */
const isPhoto = ({ w, h }: Img) => w + h <= 10_000 && Math.max(w, h) <= 20 * Math.min(w, h);
function inputMedia(images: Img[]): { type: 'photo' | 'document'; media: InputFile }[] {
  // Bitta to'plamda rasm va fayl aralashmaydi
  const type = images.every(isPhoto) ? 'photo' : 'document';
  return images.map(({ file }) => {
    const path = mediaPath(file);
    if (!path) throw new NoImage('Savolning rasmi diskda yo\'q');
    return { type, media: new InputFile(path) };
  });
}

export async function sendPart(api: Api, chatId: number | string, part: AskPart, seconds: number): Promise<{ message_id: number; poll?: { id: string } }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS) as any;
  if (part.kind === 'text') return api.sendMessage(chatId, part.html, html, signal);
  if (part.kind === 'images') {
    const media = inputMedia(part.images);
    const caption = part.caption ? { caption: part.caption, parse_mode: 'HTML' as const } : {};
    if (media.length > 1) return (await api.sendMediaGroup(chatId, [{ ...media[0], ...caption }, ...media.slice(1)] as any, undefined, signal))[0];
    return media[0].type === 'photo' ? api.sendPhoto(chatId, media[0].media, caption, signal) : api.sendDocument(chatId, media[0].media, caption, signal);
  }
  const { question, options, ...rest } = part.poll;
  // grammY turlari Bot API'dan orqada: `correct_option_ids` va `media` ularda hali yo'q
  const extra = { type: 'quiz', is_anonymous: false, ...rest, ...(part.image && { media: inputMedia([part.image])[0] }), ...(seconds && { open_period: seconds }) };
  return api.sendPoll(chatId, question, options, extra as any, signal);
}

/** To'plamdagi har rasm Telegram hisobida alohida xabar */
export const costOf = (parts: AskPart[]) => parts.reduce((n, p) => n + (p.kind === 'images' ? p.images.length : 1), 0);

/**
 * Yuborib bo'lmadi, endi nima qilinadi:
 *  - wait: Telegram kutishni so'radi (429);
 *  - network: tarmoq yoki Telegram'ning o'zi, birozdan keyin qayta yuboriladi;
 *  - refused: aynan shu xabar olinmadi (400) yoki rasmi yo'q. movedTo: guruhning raqami o'zgargan;
 *  - fatal: bu chatga umuman yozib bo'lmaydi (403) yoki kutilmagan xato.
 */
export type Failure = { kind: 'wait'; ms: number } | { kind: 'network' } | { kind: 'refused'; movedTo?: number } | { kind: 'fatal' };
export function failureOf(e: unknown): Failure {
  if (e instanceof NoImage) return { kind: 'refused' };
  if (e instanceof HttpError) return { kind: 'network' };
  if (!(e instanceof GrammyError)) return { kind: 'fatal' };
  if (e.parameters?.retry_after) return { kind: 'wait', ms: e.parameters.retry_after * 1000 };
  if (e.error_code >= 500) return { kind: 'network' };
  return e.error_code === 400 ? { kind: 'refused', movedTo: e.parameters?.migrate_to_chat_id } : { kind: 'fatal' };
}
