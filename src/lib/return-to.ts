/**
 * v5/F1.7 — Mehmon kirgandan keyin o'zi turgan sahifaga qaytadi: /login?next=/quiz/…
 *
 * Telegram vidjeti foydalanuvchini `/login#tg?…` manziliga qaytaradi va `?next=` yo'qoladi,
 * shuning uchun manzil shu varaqning xotirasida ham turadi.
 */
const KEY = 'loginNext';
let memory: string | null = null;

/** Faqat shu saytning ichki manzili. "//boshqa.sayt", "/\boshqa.sayt" va /login ning o'zi qabul qilinmaydi. */
export function safeNext(value: string | null | undefined): string | null {
  if (!value || value.length > 500) return null;
  if (!/^\/(?![/\\])/.test(value) || /[\\\u0000-\u001f]/.test(value)) return null;
  if (/^\/login(?:[/?#]|$)/.test(value)) return null;
  return value;
}

export function loginPath(next: string): string {
  const safe = safeNext(next);
  return safe && safe !== '/' ? `/login?next=${encodeURIComponent(safe)}` : '/login';
}

/** Login sahifasi ochilganda bir marta chaqiriladi. Kirish tugagach qaysi sahifaga qaytishni beradi. */
export function resolveNext(search: string, hash: string): string {
  let next = safeNext(new URLSearchParams(search).get('next'));
  try {
    // Vidjetdan qaytish: avval eslab qolingan manzil. Oddiy /login da eskisi o'chadi.
    if (!next && hash.startsWith('#tg?')) next = safeNext(sessionStorage.getItem(KEY));
    if (next) sessionStorage.setItem(KEY, next);
    else sessionStorage.removeItem(KEY);
  } catch {
    if (!next && hash.startsWith('#tg?')) next = memory; // xotira to'silgan (iframe, maxfiy rejim)
  }
  memory = next;
  return next || '/';
}
