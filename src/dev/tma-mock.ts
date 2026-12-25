/**
 * Mini App'ni Telegram'siz ko'rish, faqat `npm run dev` da: main.tsx uni import.meta.env.DEV ichida chaqiradi, build'ga kirmaydi.
 *
 *   /?tma=mock                 yorug' mavzu, eng yangi Telegram, demo foydalanuvchi
 *   &tmaTheme=dark             qorong'i mavzu       &tmaVersion=7.0   eski Telegram
 *   &tmaStart=quiz_<id>        startapp qiymati     &tmaAuth=<initData>   bot tokeni bilan imzolangan haqiqiy initData
 *   /?tma=off                  o'chirish
 *
 * Sozlama shu yorliqda saqlanadi, sahifa yangilansa ham Mini App ochiq qoladi. Testlar uchun: window.tmaMock.
 */
import type { BottomButton, InvoiceStatus, NativeButton, WebApp } from '../tma/sdk';

interface Config { theme: 'light' | 'dark'; version: string; start: string; auth: string; hash: string }
type Params = Parameters<BottomButton['setParams']>[0];

const KEY = 'tmaMock';
const BAR = 46;
const THEMES = {
  light: { bg_color: '#ffffff', secondary_bg_color: '#efeff4', text_color: '#000000', hint_color: '#8e8e93', link_color: '#007aff', button_color: '#007aff', button_text_color: '#ffffff', section_bg_color: '#ffffff', section_separator_color: '#c8c7cc', subtitle_text_color: '#8e8e93', accent_text_color: '#007aff', destructive_text_color: '#ff3b30', header_bg_color: '#f8f8f8', bottom_bar_bg_color: '#f8f8f8' },
  dark: { bg_color: '#1c1c1d', secondary_bg_color: '#000000', text_color: '#ffffff', hint_color: '#98989e', link_color: '#3e88f7', button_color: '#3e88f7', button_text_color: '#ffffff', section_bg_color: '#1c1c1d', section_separator_color: '#38383a', subtitle_text_color: '#98989e', accent_text_color: '#3e88f7', destructive_text_color: '#eb5545', header_bg_color: '#1a1a1a', bottom_bar_bg_color: '#1a1a1a' },
};

function config(): Config | null {
  const url = new URL(location.href);
  const get = (k: string) => url.searchParams.get(k) ?? '';
  const mode = get('tma');
  if (mode === 'off') sessionStorage.removeItem(KEY);
  if (mode === 'mock') {
    const fresh: Config = { theme: get('tmaTheme') === 'dark' ? 'dark' : 'light', version: get('tmaVersion') || '9.1', start: get('tmaStart'), auth: get('tmaAuth'), hash: `mock${Date.now()}` };
    sessionStorage.setItem(KEY, JSON.stringify(fresh));
  }
  if (mode) {
    for (const k of ['tma', 'tmaTheme', 'tmaVersion', 'tmaStart', 'tmaAuth']) url.searchParams.delete(k);
    history.replaceState(history.state, '', url.pathname + url.search);
  }
  return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
}

const atLeast = (have: string, need: string) => {
  const [a, b] = [have, need].map((v) => v.split('.').map(Number));
  return a[0] !== b[0] ? a[0] > b[0] : (a[1] ?? 0) >= (b[1] ?? 0);
};

export async function installMock() {
  const cfg = config();
  if (!cfg) return;
  const root = document.documentElement;
  const events = new Map<string, Set<() => void>>();
  const emit = (event: string) => [...(events.get(event) ?? [])].forEach((fn) => fn());
  /** Testlar uchun: nima chaqirilgani va qaysi ishlovchilar ulanib turgani */
  const calls: string[] = [];
  const log = (name: string) => (...args: unknown[]) => { calls.push([name, ...args].join(' ')); };

  // === Telegram oynasining o'zi: tepadagi qator va pastdagi tugmalar ===
  const frame = document.createElement('div');
  frame.dataset.tmaMock = '';
  frame.innerHTML = `<style>
    [data-tma-mock] { font: 600 16px/1.2 system-ui, sans-serif; color: var(--tg-theme-text-color); }
    [data-tma-mock] button { font: inherit; cursor: pointer; border: 0; }
    [data-tma-mock] .top { position: fixed; inset: 0 0 auto; height: ${BAR}px; z-index: 9998; display: flex; align-items: center; justify-content: space-between; padding: 0 14px; background: var(--mock-header, var(--tg-theme-header-bg-color)); }
    [data-tma-mock] .top button { min-width: 72px; height: 100%; padding: 0; background: none; color: var(--tg-theme-link-color); font-weight: 400; text-align: left; }
    [data-tma-mock] .bottom { position: fixed; inset: auto 0 0; z-index: 9998; display: flex; gap: 8px; padding: 8px 12px; background: var(--mock-bottom, var(--tg-theme-bottom-bar-bg-color)); }
    [data-tma-mock] .bottom button { flex: 1; min-width: 0; height: 48px; border-radius: 10px; }
    [data-tma-mock] [hidden] { display: none; }
  </style>
  <div class="top"><button type="button" data-tg="back"></button><span>QUIZGEN</span><span style="min-width:72px;text-align:right">...</span></div>
  <div class="bottom" hidden><button type="button" data-tg="secondary" hidden></button><button type="button" data-tg="main" hidden></button></div>`;
  document.body.append(frame);
  const el = (name: string) => frame.querySelector<HTMLButtonElement>(`[data-tg="${name}"]`)!;
  const bottom = frame.querySelector<HTMLElement>('.bottom')!;

  function layout() {
    bottom.hidden = el('main').hidden && el('secondary').hidden;
    root.style.setProperty('--tg-content-safe-area-inset-top', `${BAR}px`);
    root.style.setProperty('--tg-content-safe-area-inset-bottom', `${bottom.offsetHeight}px`);
    tg.viewportHeight = tg.viewportStableHeight = window.innerHeight;
    root.style.setProperty('--tg-viewport-height', `${window.innerHeight}px`);
    root.style.setProperty('--tg-viewport-stable-height', `${window.innerHeight}px`);
    emit('viewportChanged');
  }

  const listeners = (name: string) => {
    const fns = new Set<() => void>();
    // Telegram bosishni xabar (postMessage) qilib yuboradi: ilova uni sichqoncha hodisasi ichida emas, keyin oladi
    el(name).addEventListener('click', () => setTimeout(() => [...fns].forEach((fn) => fn())));
    return fns;
  };
  const handlers = { back: listeners('back'), main: listeners('main'), secondary: listeners('secondary') };
  // "Yopish" bosilsa ham handlers.back ishlamaydi: tugma ko'rinmayotganda unga hech kim ulanmagan
  const back: NativeButton = {
    onClick: (fn) => handlers.back.add(fn), offClick: (fn) => handlers.back.delete(fn),
    show: () => { el('back').textContent = 'Orqaga'; }, hide: () => { el('back').textContent = 'Yopish'; },
  };
  back.hide();
  function bottomButton(name: 'main' | 'secondary'): BottomButton {
    const b = el(name);
    const state: Params = {};
    const draw = () => {
      b.hidden = !state.is_visible;
      b.textContent = button.isProgressVisible ? 'Kutilmoqda...' : state.text ?? '';
      b.style.background = state.color ?? '';
      b.style.color = state.text_color ?? '';
      b.disabled = state.is_active === false || button.isProgressVisible;
      layout();
    };
    const button: BottomButton = {
      isProgressVisible: false,
      onClick: (fn) => handlers[name].add(fn), offClick: (fn) => handlers[name].delete(fn),
      setParams: (p) => { Object.assign(state, p); draw(); },
      show: () => button.setParams({ is_visible: true }), hide: () => button.setParams({ is_visible: false }),
      showProgress: () => { button.isProgressVisible = true; draw(); },
      hideProgress: () => { button.isProgressVisible = false; state.is_active = true; draw(); },
    };
    return button;
  }

  /** Stars oynasi nima deb yopiladi: testlar almashtiradi */
  const invoice: { status: InvoiceStatus } = { status: 'paid' };
  const user = { id: 1, first_name: 'Demo' };
  const signed = new URLSearchParams(cfg.auth);
  const tg: WebApp = {
    initData: cfg.auth || `user=${encodeURIComponent(JSON.stringify(user))}&hash=${cfg.hash}`,
    initDataUnsafe: { user: JSON.parse(signed.get('user') ?? 'null') ?? user, start_param: cfg.start || undefined, hash: cfg.hash },
    colorScheme: cfg.theme, themeParams: THEMES[cfg.theme], viewportHeight: window.innerHeight, viewportStableHeight: window.innerHeight,
    BackButton: back, MainButton: bottomButton('main'), SecondaryButton: bottomButton('secondary'),
    HapticFeedback: { impactOccurred: log('impact'), notificationOccurred: log('notify'), selectionChanged: log('select') },
    isVersionAtLeast: (v) => atLeast(cfg.version, v),
    ready: log('ready'), expand: log('expand'), close: log('close'),
    onEvent: (e, fn) => { events.set(e, (events.get(e) ?? new Set()).add(fn)); },
    offEvent: (e, fn) => { events.get(e)?.delete(fn); },
    setHeaderColor: (c) => { calls.push(`header ${c}`); root.style.setProperty('--mock-header', tg.themeParams[c] ?? c); },
    setBackgroundColor: log('background'),
    setBottomBarColor: (c) => { calls.push(`bottomBar ${c}`); root.style.setProperty('--mock-bottom', tg.themeParams[c] ?? c); },
    enableClosingConfirmation: log('confirm on'), disableClosingConfirmation: log('confirm off'),
    enableVerticalSwipes: log('swipes on'), disableVerticalSwipes: log('swipes off'),
    openLink: log('openLink'), openTelegramLink: log('openTelegramLink'), shareMessage: log('shareMessage'),
    openInvoice: (url, done) => { calls.push(`openInvoice ${url}`); setTimeout(() => done?.(invoice.status)); },
    requestWriteAccess: (done) => { calls.push('requestWriteAccess'); setTimeout(() => done?.(true)); },
  };
  function setTheme(theme: Config['theme']) {
    tg.colorScheme = theme;
    tg.themeParams = THEMES[theme];
    for (const [k, v] of Object.entries(THEMES[theme])) root.style.setProperty(`--tg-theme-${k.replace(/_/g, '-')}`, v);
    sessionStorage.setItem(KEY, JSON.stringify({ ...cfg, theme }));
    emit('themeChanged');
  }
  window.Telegram = { WebApp: tg };
  setTheme(cfg.theme);
  layout();
  window.addEventListener('resize', layout);
  Object.assign(window, { tmaMock: { calls, handlers, events, emit, setTheme, invoice } });

  // Imzolangan initData berilmagan bo'lsa, server o'rniga demo hisob kiradi (dev serverda ENABLE_DEMO_AUTH yoqilgan)
  if (cfg.auth) return;
  const real = window.fetch.bind(window);
  async function demoSession(): Promise<string> {
    const saved = sessionStorage.getItem(`${KEY}Session`);
    // Token 10 daqiqadan eski bo'lsa, yangi demo hisob ochiladi: demo sessiyani yangilab bo'lmaydi
    if (saved && Date.now() - JSON.parse(saved).at < 600_000) return saved;
    const res = await real('/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) throw new TypeError('demo hisob ochilmadi: ENABLE_DEMO_AUTH');
    const { user: u, accessToken } = await res.json();
    const session = JSON.stringify({ at: Date.now(), success: true, user: { uid: u.id, displayName: u.first_name, role: u.role }, accessToken });
    sessionStorage.setItem(`${KEY}Session`, session);
    return session;
  }
  let opening: Promise<string> | null = null;
  window.fetch = async (input, init) => {
    if (input !== '/api/auth/tma') return real(input, init);
    opening ??= demoSession().finally(() => { opening = null; });
    return new Response(await opening, { headers: { 'Content-Type': 'application/json' } });
  };
}
