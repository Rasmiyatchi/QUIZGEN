/** v6/F9.2 — Loyiha muallifi haqidagi ma'lumot: server, bot va sahifa uchun umumiy. Telefon raqam va manzil uchun maydon yo'q. */
import type { Img } from './media.ts';

export const ABOUT_MAX = { name: 60, bio: 500, links: 5, label: 30, url: 300 };

/** url: https:// manzil yoki pochta */
export interface AboutLink { label: string; url: string }
interface AboutText {
  name: string;
  bio: string;
  /** Telegram nomi, @ siz. Bo'sh bo'lsa, tugmasi chiqmaydi */
  telegram: string;
  /** Kanal nomi yoki yopiq kanal taklifi (+...) */
  channel: string;
  links: AboutLink[];
}
/** Admin to'ldiradigan maydonlar. photo: media/ dagi fayl nomi */
export interface AboutForm extends AboutText { show: boolean; photo: string | null }
/** Hamma ko'radigan qismi */
export interface About extends AboutText { photo: Img | null }

/** "@nom", "t.me/nom", "https://t.me/nom" -> "nom" */
export const tgName = (text: string) => text.trim().replace(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//i, '').replace(/^@/, '').replace(/\/+$/, '');
export const TG_USER = /^[A-Za-z]\w{3,31}$/;
export const TG_CHANNEL = /^(?:[A-Za-z]\w{3,31}|\+[\w-]{8,64})$/;
export const tgUrl = (name: string) => `https://t.me/${name}`;

const EMAIL = /^[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i;
export const isEmail = (url: string) => EMAIL.test(url);
export const linkHref = (url: string) => (isEmail(url) ? `mailto:${url}` : url);

/** Havola ro'yxatiga yozilgan matn: https://, t.me/ yoki pochta. Boshqasi null */
export function cleanLink(text: string): string | null {
  const raw = text.trim();
  if (isEmail(raw)) return raw;
  const full = /^(?:t|telegram)\.me\//i.test(raw) ? `https://${raw}` : raw;
  if (!/^https:\/\//i.test(full) || /\s/.test(full)) return null;
  try {
    const u = new URL(full);
    // "https://google.com@boshqa.uz" boshqa saytni ochadi, lekin google.com ga o'xshab ko'rinadi
    return u.username || u.password || !/\.[a-z\d-]{2,}$/i.test(u.hostname) ? null : u.href;
  } catch { return null; }
}
