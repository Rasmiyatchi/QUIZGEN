/** Tariflar (nomi, narxi, muddati, imkoniyatlari) serverdagi tarif jadvalidan olinadi. Sahifalarga narx va limit yozilmaydi. */
import { useEffect, useState } from 'react';

export interface PlanInfo {
  id: string;
  name: string;
  subtitle: string;
  priceFormatted: string;
  durationDays: number;
  features: string[];
  popular?: boolean;
  isActive: boolean;
}

export function usePlans(): PlanInfo[] {
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  useEffect(() => {
    let alive = true;
    fetch('/api/pricing/plans')
      .then((r) => r.json())
      .then((d) => { if (alive && d.plans) setPlans((Object.values(d.plans) as PlanInfo[]).filter((p) => p.isActive)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return plans;
}
