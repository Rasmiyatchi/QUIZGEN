/**
 * Telegram Mini App bilan yagona aloqa joyi: `window.Telegram.WebApp` faqat shu faylda.
 * Oddiy brauzerda SDK yuklanmaydi (index.html), bu yerdagi hamma amal jim o'tib ketadi.
 * Hujjat: https://core.telegram.org/bots/webapps
 */
import { startParamToPath } from '../../shared/start-param';

export interface NativeButton {
  onClick(fn: () => void): unknown;
  offClick(fn: () => void): unknown;
  show(): unknown;
  hide(): unknown;
}
/** MainButton (hamma versiyada) va SecondaryButton (7.10+) */
export interface BottomButton extends NativeButton {
  isProgressVisible: boolean;
  setParams(params: { text?: string; color?: string; text_color?: string; is_active?: boolean; is_visible?: boolean; position?: 'left' | 'right' | 'top' | 'bottom' }): unknown;
  showProgress(leaveActive?: boolean): unknown;
  hideProgress(): unknown;
}
export type InvoiceStatus = 'paid' | 'cancelled' | 'failed' | 'pending';
type Hex = `#${string}`;
type ThemeColor = 'bg_color' | 'secondary_bg_color' | Hex;

export interface WebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number }; start_param?: string; hash?: string };
  colorScheme: 'light' | 'dark';
  themeParams: Record<string, string>;
  viewportHeight: number;
  viewportStableHeight: number;
  BackButton: NativeButton;
  MainButton: BottomButton;
  SecondaryButton: BottomButton;
  HapticFeedback: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
  isVersionAtLeast(version: string): boolean;
  ready(): void;
  expand(): void;
  close(): void;
  onEvent(event: string, fn: () => void): void;
  offEvent(event: string, fn: () => void): void;
  setHeaderColor(color: ThemeColor): void;
  setBackgroundColor(color: ThemeColor): void;
  setBottomBarColor(color: ThemeColor): void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  enableVerticalSwipes(): void;
  disableVerticalSwipes(): void;
  openLink(url: string): void;
  openTelegramLink(url: string): void;
  shareMessage(id: string, done?: (sent: boolean) => void): void;
  openInvoice(url: string, done?: (status: InvoiceStatus) => void): void;
  requestWriteAccess(done?: (granted: boolean) => void): void;
}
declare global {
  interface Window { Telegram?: { WebApp?: WebApp } }
}

/** Telegram ichida bo'lmasak undefined. SDK oddiy brauzerda ham ishga tushishi mumkin, u holda initData bo'sh. */
export function webApp(): WebApp | undefined {
  const tg = typeof window === 'undefined' ? undefined : window.Telegram?.WebApp;
  return tg?.initData ? tg : undefined;
}
export const isTma = () => Boolean(webApp());
/** Eski Telegram'da yo'q imkoniyatni chaqirmaslik uchun: supports('8.0') */
export const supports = (version: string) => webApp()?.isVersionAtLeast?.(version) ?? false;

/** SDK noto'g'ri holatda xato tashlaydi (masalan, oyna allaqachon ochiq). Ilova bundan yiqilmasin. */
function attempt(fn: () => void) {
  try { fn(); } catch (e) { console.warn('[tma]', e); }
}

const THEME_VARS: Record<string, string> = {
  bg_color: '--tg-bg', text_color: '--tg-text', hint_color: '--tg-hint', link_color: '--tg-link',
  button_color: '--tg-button', button_text_color: '--tg-button-text', secondary_bg_color: '--tg-secondary-bg',
};

function paint() {
  const tg = webApp();
  if (!tg) return;
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(THEME_VARS)) {
    if (/^#[0-9a-f]{3,8}$/i.test(tg.themeParams?.[key] ?? '')) root.style.setProperty(cssVar, tg.themeParams[key]);
  }
  root.dataset.tma = '';
  root.dataset.theme = tg.colorScheme === 'dark' ? 'dark' : 'light';
  // Sarlavha, sahifa foni va pastki panel bir xil rangda: ilova Telegram oynasiga ulanib ketadi
  attempt(() => {
    tg.setHeaderColor?.('secondary_bg_color');
    tg.setBackgroundColor?.('secondary_bg_color');
    if (supports('7.10')) tg.setBottomBarColor('secondary_bg_color');
  });
}

/** <html data-tma data-theme> va Telegram panellari rangi. Mavzu almashsa yangilanadi. Tozalash funksiyasini qaytaradi. */
export function applyTelegramTheme(onChange?: () => void): () => void {
  const tg = webApp();
  if (!tg) return () => {};
  paint();
  const repaint = () => { paint(); onChange?.(); };
  tg.onEvent?.('themeChanged', repaint);
  return () => tg.offEvent?.('themeChanged', repaint);
}

const START_KEY = 'tmaStart';

/** startapp havolasidagi sahifa. Har ochilishda bir marta: sahifa yangilansa, odam qayta haydalmaydi. */
export function takeStartPath(): string | null {
  const start = webApp()?.initDataUnsafe;
  const path = startParamToPath(start?.start_param);
  if (!path) return null;
  try {
    const opening = start!.hash || '1';
    if (sessionStorage.getItem(START_KEY) === opening) return null;
    sessionStorage.setItem(START_KEY, opening);
  } catch { /* xotira yopiq (iframe): sahifa yangilanganda havola yana ochiladi */ }
  return path;
}

/** React'dan oldin: rang miltillamaydi, havoladagi sahifa darhol ochiladi. */
export function startTma() {
  const tg = webApp();
  if (!tg) return;
  attempt(() => { tg.ready(); tg.expand(); });
  paint();
  const path = window.location.pathname === '/' ? takeStartPath() : null;
  if (path) window.history.replaceState(null, '', path);
}

const buzz = (fn: (h: WebApp['HapticFeedback']) => void) => {
  const h = supports('6.1') ? webApp()?.HapticFeedback : undefined;
  if (h) attempt(() => fn(h));
};
export const haptic = {
  impact: (style: 'light' | 'medium') => buzz((h) => h.impactOccurred(style)),
  notify: (type: 'success' | 'error') => buzz((h) => h.notificationOccurred(type)),
  select: () => buzz((h) => h.selectionChanged()),
};

/** Mini App ichidan tashqariga: t.me Telegram'ning o'zida, qolgani (Click, Payme) tashqi brauzerda ochiladi. */
export function openUrl(url: string) {
  const tg = webApp();
  if (!tg) { window.open(url, '_blank', 'noopener'); return; }
  const telegram = /^https:\/\/(t|telegram)\.me\//.test(url);
  attempt(() => (telegram ? tg.openTelegramLink(url) : tg.openLink(url)));
}

export function closeApp() {
  attempt(() => webApp()?.close());
}

/** Chat tanlash oynasi. false: bu Telegram uni bilmaydi yoki ocha olmadi. */
export function sharePrepared(id: string): boolean {
  if (!supports('8.0')) return false;
  try { webApp()!.shareMessage(id); return true; } catch { return false; }
}

/** Bot shaxsiy xabar yubora olishi uchun ruxsat oynasi. false: odam rad etdi yoki bu Telegram uni bilmaydi. */
export function askWriteAccess(): Promise<boolean> {
  return new Promise((done) => {
    if (!supports('6.9')) return done(false);
    try { webApp()!.requestWriteAccess((granted) => done(Boolean(granted))); } catch { done(false); }
  });
}

/** Stars bilan to'lov oynasi. null: bu Telegram uni bilmaydi yoki ocha olmadi. */
export function payInvoice(url: string): Promise<InvoiceStatus | null> {
  return new Promise((done) => {
    if (!supports('6.1')) return done(null);
    try { webApp()!.openInvoice(url, done); } catch { done(null); }
  });
}
