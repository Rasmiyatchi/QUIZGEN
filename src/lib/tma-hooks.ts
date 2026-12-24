/**
 * M7 — Telegram Mini App integratsiyasi: themeParams, BackButton, MainButton (React hook lar, tozalash bilan).
 * Telegram tashqarisida (oddiy brauzer) hech narsa qilmaydi.
 */
import { useEffect, useRef } from 'react';
import { getTMA } from './telegram-tma';

const THEME_VARS: Record<string, string> = {
  bg_color: '--tg-bg', text_color: '--tg-text', hint_color: '--tg-hint', link_color: '--tg-link',
  button_color: '--tg-button', button_text_color: '--tg-button-text', secondary_bg_color: '--tg-secondary-bg',
};

/** themeParams → CSS o'zgaruvchilar (--tg-*); mavzu o'zgarsa yangilanadi. Ranglar faqat #hex bo'lsa qabul qilinadi. */
export function applyTelegramTheme(): () => void {
  const tg: any = getTMA();
  if (!tg) return () => {};
  const apply = () => {
    const p = tg.themeParams || {};
    const root = document.documentElement;
    for (const [k, cssVar] of Object.entries(THEME_VARS)) {
      if (typeof p[k] === 'string' && /^#[0-9a-f]{3,8}$/i.test(p[k])) root.style.setProperty(cssVar, p[k]);
    }
    // Telegram skripti oddiy brauzerda ham yuklanadi, u yerda initData bo'sh: sayt o'z ranglarida qoladi
    if (!tg.initData) return;
    root.dataset.tma = '';
    root.dataset.theme = tg.colorScheme === 'dark' ? 'dark' : 'light';
    try { tg.setHeaderColor?.('secondary_bg_color'); tg.setBackgroundColor?.('secondary_bg_color'); } catch { /* eski versiya */ }
  };
  apply();
  tg.onEvent?.('themeChanged', apply);
  return () => tg.offEvent?.('themeChanged', apply);
}

/** BackButton: ko'rsatiladi/yashiriladi, bosilganda onClick; unmount da handler olib tashlanadi (to'planib qolmaydi). */
export function useTelegramBackButton(visible: boolean, onClick: () => void) {
  const cb = useRef(onClick);
  cb.current = onClick;
  useEffect(() => {
    const tg: any = getTMA();
    if (!tg?.BackButton) return;
    const handler = () => cb.current();
    try {
      if (visible) { tg.BackButton.show(); tg.BackButton.onClick(handler); } else tg.BackButton.hide();
    } catch { /* ignore */ }
    return () => { try { tg.BackButton.offClick(handler); } catch { /* ignore */ } };
  }, [visible]);
}

/** MainButton (pastdagi katta tugma): faqat Telegram ichida. Unmount da yashiriladi. */
export function useTelegramMainButton(opts: { text: string; visible: boolean; disabled?: boolean; loading?: boolean; onClick: () => void }) {
  const cb = useRef(opts.onClick);
  cb.current = opts.onClick;
  useEffect(() => {
    const tg: any = getTMA();
    const mb = tg?.MainButton;
    if (!mb) return;
    const handler = () => cb.current();
    try {
      mb.setText(opts.text);
      opts.disabled ? mb.disable() : mb.enable();
      opts.loading ? mb.showProgress() : mb.hideProgress();
      opts.visible ? mb.show() : mb.hide();
      mb.onClick(handler);
    } catch { /* ignore */ }
    return () => { try { mb.offClick(handler); mb.hide(); } catch { /* ignore */ } };
  }, [opts.text, opts.visible, opts.disabled, opts.loading]);
}
