import { lazy, type ComponentType } from 'react';

/** Sahifa fayli yuklanmadi: internet uzilgan yoki yangi versiya chiqib, eski fayl o'chgan. */
export class PageLoadError extends Error {
  override name = 'PageLoadError';
}

const KEY = 'pageReloadAt';

/** Yangi versiya chiqqan bo'lsa, bir marta yangilash yetadi. Bir daqiqada ikkinchi marta yangilanmaydi: aylanib qolmasin. */
export function shouldReload(now: number, last: number, online: boolean): boolean {
  return online && now - last > 60_000;
}

/** `React.lazy`, lekin eskirgan fayl tufayli sahifa ochilmasa, sayt o'zi yangilanadi. */
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => load().catch((err) => {
    try {
      if (shouldReload(Date.now(), Number(sessionStorage.getItem(KEY)) || 0, navigator.onLine !== false)) {
        sessionStorage.setItem(KEY, String(Date.now()));
        window.location.reload();
        return new Promise<{ default: T }>(() => {}); // sahifa yangilanguncha "Yuklanmoqda" turadi
      }
    } catch { /* sessionStorage yopiq: yangilamaymiz */ }
    throw new PageLoadError(String(err?.message || err));
  }));
}
