/** Serverning ochiq sozlamalari (/api/config): bot nomi, fayl hajmi chegarasi. Bir marta so'raladi. */
import { useEffect, useState } from 'react';

export interface AppConfig {
  hasGeminiKey: boolean;
  hasTelegramBot: boolean;
  telegramBotUsername: string;
  maxUploadMb: number;
  /** Admin "Loyiha haqida" sahifasini yoqqan */
  hasAbout: boolean;
}

let pending: Promise<AppConfig | null> | null = null;

export function loadAppConfig(): Promise<AppConfig | null> {
  pending ??= fetch('/api/config')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((c) => { if (!c) pending = null; return c; }); // uzilgan bo'lsa, keyingi safar qayta so'raladi
  return pending;
}

/** undefined — hali kelmagan, null — kelmadi */
export function useAppConfig(): AppConfig | null | undefined {
  const [config, setConfig] = useState<AppConfig | null>();
  useEffect(() => {
    let alive = true;
    loadAppConfig().then((c) => { if (alive) setConfig(c); });
    return () => { alive = false; };
  }, []);
  return config;
}
