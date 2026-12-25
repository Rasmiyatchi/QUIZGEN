/** Mini App hook'lari. Telegram tashqarisida hech narsa qilmaydi. Sahifa yopilganda hammasi o'zini tozalaydi. */
import { useEffect, useRef, useState } from 'react';
import { backButton, Layer, mainButton, secondaryButton, type BottomParams, type ButtonStack, type Entry, type Press } from './buttons';
import { haptic, supports, webApp } from './sdk';

/** params = null: bu ekran tugmani ishlatmaydi, pastdagisi (masalan, umumiy "orqaga") ishlayveradi */
function useButton<P extends Press>(stack: ButtonStack<any, P>, params: P | null, look: string, layer: Layer): boolean {
  const entry = useRef<Entry<P> | null>(null);
  const on = params !== null;
  if (params) {
    entry.current ??= { layer, params };
    entry.current.params = params; // bosilganda doim eng yangi onClick ishlaydi
  }
  useEffect(() => {
    const e = entry.current;
    if (!on || !e) return;
    stack.add(e);
    return () => stack.remove(e);
  }, [stack, on]);
  useEffect(() => { if (on) stack.update(); }, [stack, on, look]);
  return stack.available;
}

/** Telegram'ning "orqaga" tugmasi. null: umumiy xatti-harakat (oldingi sahifa). */
export function useBackButton(onClick: (() => void) | null, layer = Layer.Page): boolean {
  return useButton(backButton, onClick && { onClick }, '', layer);
}
const look = (p: BottomParams | null) => p && [p.text, p.visible, p.disabled, p.loading, p.danger].join('|') || '';
/** Pastdagi asosiy tugma. true qaytsa, veb nusxasi chizilmaydi. */
export function useMainButton(params: BottomParams | null, layer = Layer.Page): boolean {
  return useButton(mainButton, params, look(params), layer);
}
/** Pastdagi ikkinchi tugma, Telegram 7.10 dan. false qaytsa, sahifa o'z tugmasini chizadi. */
export function useSecondaryButton(params: BottomParams | null, layer = Layer.Page): boolean {
  return useButton(secondaryButton, params, look(params), layer);
}

const HIDDEN: BottomParams = { text: '', visible: false, onClick() {} };
/** Oyna ochiq: sahifaning pastki tugmalari yashirinadi, "orqaga" oynani yopadi */
export function useDialogButtons(onClose?: () => void) {
  useMainButton(HIDDEN, Layer.Dialog);
  useSecondaryButton(HIDDEN, Layer.Dialog);
  useBackButton(onClose ?? null, Layer.Dialog);
}

export const useHaptic = () => haptic;

/** Imtihon paytida ilova tasodifan yopilib ketmasin */
export function useClosingConfirmation(on = true) {
  useEffect(() => {
    const tg = on && supports('6.2') ? webApp() : undefined;
    if (!tg) return;
    tg.enableClosingConfirmation();
    return () => tg.disableClosingConfirmation();
  }, [on]);
}

/** Pastga surish ilovani yig'ib qo'ymasin. Faqat test va kartochkada: boshqa joyda bu Telegram'ning odatiy harakati. */
export function useNoVerticalSwipes() {
  useEffect(() => {
    const tg = supports('7.7') ? webApp() : undefined;
    if (!tg) return;
    tg.disableVerticalSwipes();
    return () => tg.enableVerticalSwipes();
  }, []);
}

const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');

/** Ko'rinib turgan balandlik va klaviatura ochiqmi */
export function useViewport(): { height: number; keyboard: boolean } {
  const [view, setView] = useState({ height: 0, keyboard: false });
  useEffect(() => {
    const tg = webApp();
    if (!tg) return;
    let width = 0, tallest = 0;
    const read = () => {
      const height = tg.viewportHeight;
      if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; } // telefon burildi
      tallest = Math.max(tallest, height);
      const keyboard = typing() && tallest - height > 120;
      setView((v) => (v.height === height && v.keyboard === keyboard ? v : { height, keyboard }));
    };
    read();
    tg.onEvent('viewportChanged', read);
    return () => tg.offEvent('viewportChanged', read);
  }, []);
  return view;
}

/** Odam ilovaga qaytdi (masalan, brauzerda to'lab bo'lib): Telegram 8.0 dan `activated`, eskisida sahifa ko'rinishi */
export function useReturn(fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const tg = webApp();
    if (!tg) return;
    let last = 0;
    const back = () => {
      // Ikkala hodisa birga kelishi mumkin
      if (document.visibilityState !== 'visible' || Date.now() - last < 1000) return;
      last = Date.now();
      latest.current();
    };
    tg.onEvent('activated', back);
    document.addEventListener('visibilitychange', back);
    return () => { tg.offEvent('activated', back); document.removeEventListener('visibilitychange', back); };
  }, []);
}
