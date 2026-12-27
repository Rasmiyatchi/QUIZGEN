/**
 * v5/F1.3 — Sayt yoki Mini App sahifasini ochadigan tugma. Bot tugmalari faqat shu yerda yasaladi.
 *
 * Telegram qoidasi: `web_app` tugmasi faqat bot bilan shaxsiy chatda va faqat HTTPS manzilda ishlaydi.
 * Guruhda va inline natijada uning o'rniga t.me havolasi beriladi.
 */
import { env } from '../lib/env.ts';
import { roomParam, type RoomSetup } from '../../shared/exam.ts';
import { pathToStartParam } from '../../shared/start-param.ts';

export type ChatType = 'private' | 'group' | 'supergroup' | 'channel' | 'inline' | (string & {});
export type MiniAppButton = { text: string; web_app: { url: string } } | { text: string; url: string };

/** Telegram `localhost` manzilli tugmani qabul qilmaydi va butun xabarni rad etadi. */
function isLocalUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === 'localhost' || hostname === '[::1]' || /^127\./.test(hostname);
  } catch {
    return true;
  }
}

/** Botning BotFather'dagi sozlamalari. launchBot() getMe javobidan to'ldiradi. */
export const botFeatures = { inline: true, mainApp: true };

/**
 * t.me havolasi: BotFather'da ochilgan ilova nomi bo'lsa `/<app>`, bo'lmasa botning asosiy Mini App'i.
 * Ikkalasi ham yo'q bo'lsa `startapp` hech narsa ochmaydi: o'rniga bot chati ochiladi va u yerda ilova tugmasi chiqadi.
 */
export function miniAppLink(path: string, botUsername = env.TELEGRAM_BOT_USERNAME): string | null {
  const param = pathToStartParam(path);
  if (param === null || !botUsername) return null;
  const app = env.TELEGRAM_MINI_APP_NAME;
  const base = `https://t.me/${botUsername}${app ? `/${app}` : ''}`;
  if (!app && !botFeatures.mainApp) return `${base}${param && `?start=${pathToStartParam(path, true)}`}`;
  if (!param) return app ? base : `${base}?startapp`;
  return `${base}?startapp=${param}`;
}

/** Saytga oddiy havola tugmasi (admin panel, chek yuklash). Mahalliy manzilda `null`. */
export function siteButton(path: string, text: string, appUrl = env.APP_URL): { text: string; url: string } | null {
  const url = `${appUrl.replace(/\/+$/, '')}${path}`;
  return isLocalUrl(url) ? null : { text, url };
}

/** `null`: bu manzil uchun tugma ko'rsatib bo'lmaydi (masalan, dasturchi kompyuterida). */
export function miniAppButton(
  path: string,
  chatType: ChatType | undefined,
  opts: { text: string; appUrl?: string; botUsername?: string }
): MiniAppButton | null {
  const appUrl = (opts.appUrl ?? env.APP_URL).replace(/\/+$/, '');
  const url = `${appUrl}${path === '/' ? '' : path}`;
  if (!url.startsWith('https://')) return isLocalUrl(url) ? null : { text: opts.text, url };
  if (chatType === 'private') return { text: opts.text, web_app: { url } };
  return { text: opts.text, url: miniAppLink(path, opts.botUsername) ?? url };
}

/**
 * "Guruhga yuborish": odam guruhni tanlaydi, inline natijada shu test chiqadi va u yerdagi tugma Mini App'da testni ochadi.
 * Inline rejim o'chiq bo'lsa Telegram bunday tugmani rad etadi, o'rniga oddiy ulashish oynasi ochiladi.
 */
export function groupButton(quiz: { id: string; slug?: string; title: string }, botUsername?: string, text = 'Guruhga yuborish') {
  if (botFeatures.inline) return { text, switch_inline_query_chosen_chat: { query: quiz.slug || quiz.id, allow_group_chats: true } };
  const link = miniAppLink(`/quiz/${quiz.id}`, botUsername);
  return link && { text, url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(quiz.title)}` };
}

/**
 * "Guruh xonasi ochish": Telegram guruhni tanlatadi, botni qo'shadi va u yerga `/start@bot quiz_<id>` yuboradi.
 * Sozlama tanlangan bo'lsa, u ham shu qiymatda ketadi (shared/exam.ts, roomParam).
 * https://core.telegram.org/bots/features#deep-linking
 */
export const roomInviteUrl = (quizId: string, botUsername = env.TELEGRAM_BOT_USERNAME, setup?: RoomSetup) => `https://t.me/${botUsername}?startgroup=${roomParam(quizId, setup)}`;

/** Tugmalar qatorlari: `null` tugmalar va bo'sh qatorlar tushib qoladi. */
export function keyboardRows<T>(rows: (T | null | false | undefined)[][]): T[][] {
  return rows.map((r) => r.filter(Boolean) as T[]).filter((r) => r.length > 0);
}
