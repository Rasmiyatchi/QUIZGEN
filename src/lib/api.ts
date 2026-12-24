/** Sahifalar uchun JSON so'rov: xato bo'lsa ApiError tashlaydi, matni odamga ko'rsatsa bo'ladigan gap. */
import { useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';

export class ApiError extends Error {
  /** status = 0: internet yo'q yoki server javob bermadi */
  constructor(message: string, public status: number, public code?: string, public data: any = {}) {
    super(message);
  }
  get offline() { return this.status === 0; }
  /** Tarif yetmaydi: tariflar sahifasi taklif qilinadi */
  get paywall() { return this.status === 402; }
}

export type Api = <T = any>(method: string, url: string, body?: unknown, options?: { keepalive?: boolean }) => Promise<T>;

export function useApi(): Api {
  const { authFetch } = useAuth();
  return useCallback(async (method, url, body, options) => {
    let res: Response;
    try {
      res = await authFetch(url, { method, ...options, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    } catch {
      throw new ApiError("Internet uzildi. Ulanishni tekshirib, qayta urinib ko'ring.", 0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      // Nginx yoki Vercel kabi oraliq server HTML qaytarsa, bu ham aloqa uzilgani
      const down = res.status >= 502 && !data;
      throw new ApiError(data?.error || "Server javob bermadi. Birozdan keyin qayta urinib ko'ring.", down ? 0 : res.status, data?.code, data || {});
    }
    return data;
  }, [authFetch]);
}
