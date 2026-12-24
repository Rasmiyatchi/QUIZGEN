import { useEffect, useState } from 'react';

let cached: Promise<number | null> | null = null;

/** Yuklash chegarasi (MB) serverdagi MAX_UPLOAD_MB dan olinadi; noma'lum bo'lsa null (hajmni server tekshiradi). */
export function useMaxUploadMb(): number | null {
  const [mb, setMb] = useState<number | null>(null);
  useEffect(() => {
    cached ??= fetch('/api/config').then((r) => r.json()).then((d) => Number(d.maxUploadMb) || null).catch(() => { cached = null; return null; });
    let alive = true;
    cached.then((v) => { if (alive) setMb(v); });
    return () => { alive = false; };
  }, []);
  return mb;
}
