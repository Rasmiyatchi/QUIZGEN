/**
 * M0 — AuthContext: JWT bilan xavfsiz autentifikatsiya
 * 
 * S8 fix: TMA initData serverda HMAC tekshiruvi
 * S9 fix: TMA da localStorage eski foydalanuvchi tozalanadi
 * S2 fix: Token httpOnly cookie + Authorization header orqali yuboriladi
 *
 * Telegram Web Mini App'ni boshqa sayt ichidagi iframe'da ochadi: SameSite cookie u yerga bormaydi, localStorage ham
 * to'silishi mumkin. Shuning uchun Mini App ichida sessiya initData orqali yangilanadi, token esa xotirada ham turadi.
 */
import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { webApp } from '../tma/sdk';

export interface UserSubscription {
  plan: 'free' | 'start' | 'pro' | 'master';
  is_active: boolean;
  expires_at: number;
  days_left: number;
  daily_ai_limit: number;
  ai_tests_today: number;
  ai_tests_remaining: number;
}

export interface AppUser {
  uid: string;
  displayName: string;
  username?: string;
  photoURL?: string;
  authType: 'telegram' | 'tma' | 'demo' | 'widget';
  role?: 'student' | 'teacher' | 'admin' | 'superadmin';
  streak_days?: number;
  xp?: number;
}

/** Faqat Mini App: sessiya ochilmadi. expired — initData 24 soatdan eski yoki imzosi mos emas */
export type SessionProblem = 'expired' | 'banned' | 'offline';

interface AuthContextType {
  user: AppUser | null;
  problem: SessionProblem | null;
  /** Mini App: kirishni qayta urinish */
  retry: () => void;
  subscription: UserSubscription;
  accessToken: string | null;
  loading: boolean;
  loginWithTelegramWidget: (widgetData: any) => Promise<void>;
  loginWithTelegramUser: (userData: any) => void;
  loginDemo: (name?: string) => Promise<void>;
  refreshSubscription: () => Promise<void>;
  logout: () => void;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
}

const DEFAULT_SUBSCRIPTION: UserSubscription = {
  plan: 'free',
  is_active: false,
  expires_at: 0,
  days_left: 0,
  daily_ai_limit: 3,
  ai_tests_today: 0,
  ai_tests_remaining: 3
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Token localStorage kaliti
const ACCESS_TOKEN_KEY = 'quizgen_access_token';
const USER_KEY = 'quizgen_user';

/** localStorage to'silgan bo'lsa (iframe, maxfiy rejim) qiymatlar sahifa yopilguncha xotirada turadi. */
const memory = new Map<string, string>();
const storage = {
  get(key: string): string | null {
    try { return window.localStorage.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; }
  },
  set(key: string, value: string) {
    memory.set(key, value);
    try { window.localStorage.setItem(key, value); } catch { /* faqat xotirada */ }
  },
  remove(key: string) {
    memory.delete(key);
    try { window.localStorage.removeItem(key); } catch { /* faqat xotirada */ }
  },
};

/** Mini App: initData bilan yangi sessiya. Imzoni va 24 soatlik muddatni server tekshiradi. */
async function requestTmaSession(initData: string): Promise<{ data?: any; problem?: SessionProblem }> {
  try {
    const res = await fetch('/api/auth/tma', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ initData }),
    });
    if (res.ok) return { data: await res.json() };
    return { problem: res.status === 401 || res.status === 400 ? 'expired' : res.status === 403 ? 'banned' : 'offline' };
  } catch {
    return { problem: 'offline' };
  }
}

/** Access token necha ms amal qilishi (exp - iat). Qurilma soati noto'g'ri bo'lsa ham to'g'ri chiqadi. */
function tokenLifetimeMs(token: string): number {
  try {
    const { iat, exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Math.max(0, (exp - iat) * 1000) || Infinity;
  } catch {
    return Infinity;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [subscription, setSubscription] = useState<UserSubscription>(DEFAULT_SUBSCRIPTION);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<SessionProblem | null>(null);

  /** Token shu brauzer soati bo'yicha qachon eskiradi (0 — noma'lum: server 401 bersa yangilanadi) */
  const tokenExpiresAt = useRef(0);
  const refreshing = useRef<Promise<boolean> | null>(null);

  const applyToken = useCallback((token: string, sub?: UserSubscription) => {
    setAccessToken(token);
    storage.set(ACCESS_TOKEN_KEY, token);
    tokenExpiresAt.current = Date.now() + tokenLifetimeMs(token);
    if (sub) setSubscription(sub);
  }, []);

  // === TOKEN YANGILASH === (bir vaqtda kelgan so'rovlar bitta yangilashni kutadi)
  // false — qayta kirish kerak. Internet yo'q bo'lsa xato tashlaydi: "kirish muddati tugadi" deb adashtirmaslik uchun.
  const refreshToken = useCallback((): Promise<boolean> => {
    const run = async () => {
      const initData = webApp()?.initData;
      if (initData) {
        // Cookie ishlatilmaydi: bitta telefondagi boshqa Telegram hisobiniki bo'lishi mumkin
        const session = await requestTmaSession(initData);
        if (session.problem === 'offline') throw new TypeError('offline');
        if (session.problem) { setProblem(session.problem); return false; }
        applyToken(session.data.accessToken, session.data.subscription);
        return true;
      }
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include' // httpOnly cookie yuboriladi
      });
      const data = res.ok ? await res.json() : null;
      if (!data?.accessToken) return false;
      applyToken(data.accessToken, data.subscription);
      return true;
    };
    refreshing.current ??= run().finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [applyToken]);

  // === AUTH FETCH: Avtomatik token yangilash ===
  const authFetch = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    // Eskirgan token bilan ochiq sahifalar 401 emas, "mehmon" javobini beradi — shuning uchun oldindan yangilaymiz
    if (tokenExpiresAt.current && Date.now() > tokenExpiresAt.current - 10_000) await refreshToken();

    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const makeRequest = (t: string | null) => {
      const headers: Record<string, string> = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...((options.headers as Record<string, string>) || {})
      };

      return fetch(url, {
        ...options,
        credentials: 'include',
        headers
      });
    };

    let res = await makeRequest(storage.get(ACCESS_TOKEN_KEY));
    
    // Token muddati tugagan bo'lsa, yangilaymiz
    if (res.status === 401) {
      const refreshed = await refreshToken();
      if (refreshed) res = await makeRequest(storage.get(ACCESS_TOKEN_KEY));
    }
    
    return res;
  }, [refreshToken]);

  // === OBUNA YANGILASH ===
  const refreshSubscription = useCallback(async () => {
    try {
      const res = await authFetch('/api/subscriptions/status');
      const data = await res.json();
      if (data.success && data.subscription) {
        setSubscription(data.subscription);
      }
    } catch (err) {
      console.warn("Obuna holatini yuklashda xatolik:", err);
    }
  }, [authFetch]);

  // === SESSIYANI SAQLASH ===
  const saveSession = (appUser: AppUser, token: string, sub?: UserSubscription) => {
    setUser(appUser);
    storage.set(USER_KEY, JSON.stringify(appUser));
    applyToken(token, sub);
  };

  // === MINI APP: kim ekanini faqat initData aytadi, saqlangan token va cookie ishlatilmaydi (S8, S9) ===
  const openTmaSession = async (initData: string) => {
    storage.remove(USER_KEY);
    storage.remove(ACCESS_TOKEN_KEY);
    const session = await requestTmaSession(initData);
    if (session.problem) return setProblem(session.problem);
    const { user: u, accessToken: token, subscription: sub } = session.data;
    setProblem(null);
    saveSession({ uid: u.uid, displayName: u.displayName, username: u.username, photoURL: u.photoURL, authType: 'tma', role: u.role }, token, sub);
  };
  const retry = () => {
    const initData = webApp()?.initData;
    if (!initData) return;
    setLoading(true);
    openTmaSession(initData).finally(() => setLoading(false));
  };

  // === BOSHLANG'ICH AUTH TEKSHIRUVI ===
  useEffect(() => {
    async function initAuth() {
      try {
        // 1. Telegram Mini App
        const initData = webApp()?.initData;
        if (initData) return await openTmaSession(initData);

        // 2. Saqlangan access token bilan sessiyani tiklash
        const savedToken = storage.get(ACCESS_TOKEN_KEY);
        const savedUser = storage.get(USER_KEY);
        
        if (savedToken && savedUser) {
          // Token hali amal qilishini tekshirish
          const res = await fetch('/api/auth/me', {
            headers: { Authorization: `Bearer ${savedToken}` },
            credentials: 'include'
          });
          
          if (res.ok) {
            const data = await res.json();
            const parsed = JSON.parse(savedUser);
            if (data.user) {
              parsed.role = data.user.role;
              parsed.displayName = data.user.displayName;
              parsed.username = data.user.username;
              parsed.photoURL = data.user.photoURL;
              storage.set(USER_KEY, JSON.stringify(parsed));
            }
            setUser(parsed);
            setAccessToken(savedToken);
            if (data.subscription) setSubscription(data.subscription);
            return;
          } else if (res.status === 401) {
            // Token muddati tugagan — refresh urinib ko'ramiz
            const refreshed = await refreshToken();
            if (refreshed && savedUser) {
              const parsed = JSON.parse(savedUser);
              setUser(parsed);
              return;
            }
          }
        }

        // 3. Hech nima topilmadi — foydalanuvchi kirishi kerak
        setUser(null);
        
      } catch (e) {
        console.error("Auth init error:", e);
        setUser(null);
      } finally {
        setLoading(false);
      }
    }

    initAuth();
  }, []);

  // === TELEGRAM WIDGET LOGIN ===
  const loginWithTelegramWidget = async (widgetData: any) => {
    try {
      const res = await fetch('/api/auth/telegram-widget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ widgetData })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Telegram orqali kirishda xatolik");

      const appUser: AppUser = {
        uid: data.user.uid,
        displayName: data.user.displayName,
        username: data.user.username,
        photoURL: data.user.photoURL,
        authType: 'widget',
        role: data.user.role
      };
      saveSession(appUser, data.accessToken, data.subscription);
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  // === TELEGRAM DEEP-LINK (botdan autorizatsiya) ===
  const loginWithTelegramUser = (userData: any) => {
    // Bu funksiya check-login-code javobidan keyin chaqiriladi
    // userData bu holda allaqachon server tomonida tekshirilgan
    if (userData.user && userData.accessToken) {
      const appUser: AppUser = {
        uid: userData.user.uid,
        displayName: userData.user.displayName,
        username: userData.user.username,
        authType: 'telegram',
        role: userData.user.role
      };
      saveSession(appUser, userData.accessToken, userData.subscription);
    }
  };

  // === DEMO LOGIN (faqat dev muhitida) ===
  const loginDemo = async (customName?: string) => {
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: customName })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Demo login imkoni yo'q (production muhiti)");
      
      const appUser: AppUser = {
        uid: data.user.id,
        displayName: customName || 'Demo Foydalanuvchi',
        authType: 'demo'
      };
      saveSession(appUser, data.accessToken);
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  // === CHIQISH ===
  const logout = () => {
    // Server tomonida refresh token cookie ni tozalash
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    
    setUser(null);
    setAccessToken(null);
    setSubscription(DEFAULT_SUBSCRIPTION);
    tokenExpiresAt.current = 0;
    storage.remove(USER_KEY);
    storage.remove(ACCESS_TOKEN_KEY);
  };

  return (
    <AuthContext.Provider value={{
      user,
      problem,
      retry,
      subscription,
      accessToken,
      loading,
      loginWithTelegramWidget,
      loginWithTelegramUser,
      loginDemo,
      refreshSubscription,
      logout,
      authFetch
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
