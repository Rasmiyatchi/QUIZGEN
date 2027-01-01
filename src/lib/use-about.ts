/** Loyiha muallifi (v6/F9.2): /about va /contacts sahifalari uchun */
import { useEffect, useState } from 'react';
import type { About } from '../../shared/about';

/** about: undefined hali kelmagan, null ko'rsatish yoqilmagan. failed: server javob bermadi */
export function useAbout(): { about: About | null | undefined; failed: boolean; retry: () => void } {
  const [about, setAbout] = useState<About | null>();
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    fetch('/api/about')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (alive) setAbout(d.about); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [round]);
  return { about, failed, retry: () => setRound((n) => n + 1) };
}
