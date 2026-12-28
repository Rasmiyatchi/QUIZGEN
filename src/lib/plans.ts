/** Tariflar (nomi, narxi, muddati, limitlari) serverdagi tarif jadvalidan olinadi. Sahifalarga narx va limit yozilmaydi. */
import { useEffect, useState } from 'react';

export interface PlanInfo {
  id: string;
  name: string;
  subtitle: string;
  /** so'mda */
  price: number;
  priceFormatted: string;
  durationDays: number;
  features: string[];
  popular?: boolean;
  isActive: boolean;
}

export interface PlanLimits {
  aiPerDay: number;
  /** Faqat admin AI izohni yoqqan bo'lsa keladi */
  explainPerDay?: number;
  maxQuizzes: number;
  maxQuestions: number;
  librarySaves: number;
  /** Xona tahlili shuncha kishigacha yechgan xonada ochiladi */
  roomAnalysis: number;
  wrongOnly: boolean;
  flashcards: boolean;
  editor: boolean;
  exportFormats: string[];
}

/** Shundan katta xona amalda uchramaydi: "bor" deb yoziladi */
export const ANY_ROOM = 10_000;

export interface PlanData {
  plans: PlanInfo[];
  /** Tarif ID si bo'yicha, `free` ham shu yerda */
  limits: Record<string, PlanLimits>;
  state: 'loading' | 'ready' | 'error';
}

/** 29999 → "29 999 so'm". Bo'sh joy bo'linmaydi: narx satr oxirida ikkiga ajralib qolmaydi. */
export const som = (amount: number) => `${String(Math.round(amount)).replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0so'm`;

/** Muddatning odamcha izohi */
export const periodNote = (days: number) => (days <= 7 ? 'nazorat haftasi' : days <= 31 ? 'butun sessiya' : 'bir semestr');

export function usePlanData(): PlanData & { reload: () => void } {
  const [data, setData] = useState<PlanData>({ plans: [], limits: {}, state: 'loading' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch('/api/pricing/plans')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        const plans = (Object.values(d.plans) as PlanInfo[]).filter((p) => p.isActive).sort((a, b) => a.durationDays - b.durationDays);
        if (alive) setData({ plans, limits: d.limits || {}, state: 'ready' });
      })
      .catch(() => { if (alive) setData((s) => ({ ...s, state: 'error' })); });
    return () => { alive = false; };
  }, [turn]);
  return { ...data, reload: () => { setData((s) => ({ ...s, state: 'loading' })); setTurn((n) => n + 1); } };
}

export const usePlans = (): PlanInfo[] => usePlanData().plans;
