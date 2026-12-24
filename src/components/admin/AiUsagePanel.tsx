import React, { useEffect, useState } from 'react';
import { Coins, RefreshCw } from 'lucide-react';

interface Period { calls: number; inputTokens: number; outputTokens: number; costUsd: number }
interface Usage {
  model: string;
  knownPrice: boolean;
  hasKey: boolean;
  budgetUsd: number;
  leftUsd: number;
  today: Period;
  week: Period;
  month: Period;
  top: { userId: string; firstName: string | null; username: string | null; calls: number; costUsd: number }[];
  lastError: { at: number; message: string } | null;
  cache: { files: number; bytes: number };
}

interface Props {
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const usd = (n: number) => `$${n.toFixed(n > 0 && n < 1 ? 4 : 2)}`;
const count = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
const two = (n: number) => String(n).padStart(2, '0');
const when = (ms: number) => { const d = new Date(ms); return `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`; };

/** Admin: AI xarajati (bugun, 7 va 30 kun), kunlik budjet qoldig'i va eng ko'p sarflaganlar. */
export default function AiUsagePanel({ authFetch }: Props) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setFailed(false);
    try {
      const res = await authFetch('/api/admin/ai-usage');
      if (!res.ok) throw new Error(String(res.status));
      setUsage((await res.json()).usage);
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => { load(); }, []);

  const box = 'rounded-2xl bg-slate-950/60 border border-white/10 p-4';
  const note = 'rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 break-words';

  return (
    <section className="p-5 rounded-3xl bg-slate-900/60 border border-white/10 space-y-4" aria-label="AI xarajati">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white"><Coins className="w-4 h-4 text-blue-400" /> AI xarajati</h3>
        <button onClick={load} className="px-3 py-2 rounded-xl text-[11px] font-bold bg-white/5 hover:bg-white/10 text-slate-300 flex items-center gap-1.5">
          <RefreshCw className="w-3 h-3" /> Yangilash
        </button>
      </div>

      {failed && <div className={note}>Xarajatni yuklab bo'lmadi. "Yangilash" tugmasini bosing.</div>}
      {!usage && !failed && <div className="text-xs text-slate-400">Yuklanmoqda...</div>}

      {usage && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {([['Bugun', usage.today], ['7 kun', usage.week], ['30 kun', usage.month]] as const).map(([label, p]) => (
              <div key={label} className={box}>
                <div className="text-[11px] font-bold text-slate-400">{label}</div>
                <div className="text-xl font-black text-white">{usd(p.costUsd)}</div>
                <div className="text-[11px] text-slate-400">{count(p.calls)} ta so'rov</div>
                <div className="text-[11px] text-slate-400">Token: {count(p.inputTokens)} kirish, {count(p.outputTokens)} chiqish</div>
              </div>
            ))}
          </div>

          <div className="text-xs text-slate-300 space-y-1">
            <div>Kunlik budjet: <b className="text-white">{usd(usage.budgetUsd)}</b>, qoldi: <b className={usage.leftUsd > 0 ? 'text-white' : 'text-red-400'}>{usd(usage.leftUsd)}</b>. Kun Toshkent vaqti bilan almashadi.</div>
            <div>Model: <b className="text-white">{usage.model}</b></div>
            <div>Fayl keshi: {count(usage.cache.files)} ta natija, {(usage.cache.bytes / 1024 / 1024).toFixed(1)} MB</div>
          </div>

          {!usage.hasKey && <div className={note}>GEMINI_API_KEY kiritilmagan: AI ishlamaydi.</div>}
          {!usage.knownPrice && <div className={note}>Bu model narxi jadvalda yo'q. Xarajat eng qimmat model narxida hisoblanmoqda.</div>}
          {usage.lastError && <div className={note}>Oxirgi xato, {when(usage.lastError.at)}: {usage.lastError.message}</div>}

          <div>
            <h4 className="text-[11px] font-bold text-slate-400 mb-2">Eng ko'p sarflaganlar, 30 kun</h4>
            {usage.top.length === 0 ? (
              <div className="text-xs text-slate-400">Hali AI so'rovi bo'lmagan.</div>
            ) : (
              <ol className="divide-y divide-white/5">
                {usage.top.map((t, i) => (
                  <li key={t.userId} className="flex items-center gap-3 py-2 text-xs">
                    <span className="w-5 text-slate-500 tabular-nums">{i + 1}</span>
                    <span className="flex-1 min-w-0 truncate text-slate-200">
                      {t.firstName || 'Ismsiz'} <span className="text-slate-500">{t.username ? `@${t.username}` : t.userId}</span>
                    </span>
                    <span className="text-slate-400 tabular-nums">{count(t.calls)} ta</span>
                    <span className="w-20 text-right font-bold text-white tabular-nums">{usd(t.costUsd)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </section>
  );
}
