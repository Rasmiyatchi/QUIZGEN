import { useEffect, useState } from 'react';
import { cn } from '../../lib/utils';

interface Retention { size: number; back: number }
/** GET /api/admin/usage?days= */
interface Usage { days: number; funnel: { name: string; people: number; times: number }[]; day1: Retention; day7: Retention }

const PERIODS = [7, 30, 90];
const STEPS: Record<string, string> = {
  file_upload: 'Fayl yukladi',
  review_done: 'Savollarni tekshirdi',
  quiz_start: 'Testni boshladi',
  quiz_finish: 'Testni tugatdi',
  room_join: 'Guruh xonasiga kirdi',
  paywall_view: "Tariflarni ko'rdi",
  payment_done: "To'ladi",
};

/** Admin: odamlar qaysi qadamda to'xtayotgani va qaytib kelayotgani. Hammasi o'z bazamizdan. */
export default function UsagePanel({ authFetch }: { authFetch: (url: string) => Promise<Response> }) {
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    authFetch(`/api/admin/usage?days=${days}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (alive) setUsage(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [authFetch, days]);

  const most = Math.max(1, ...(usage?.funnel.map((s) => s.people) ?? []));
  return (
    <section aria-labelledby="voronka" className="rounded-card border border-line bg-paper p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="voronka" className="text-lg font-extrabold text-ink">Voronka</h2>
        <div role="group" aria-label="Davr" className="flex gap-1.5">
          {PERIODS.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={cn('min-h-11 rounded-xl px-3.5 text-xs font-bold', days === n ? 'bg-pen text-on-pen' : 'border border-line text-ink-2 hover:bg-pen-soft')}>{n} kun</button>
          ))}
        </div>
      </div>
      {failed && <p role="alert" className="text-xs text-red">Voronkani yuklab bo'lmadi. Davrni qayta bosing.</p>}
      {!usage && !failed && <p className="text-xs text-ink-3">Yuklanmoqda...</p>}
      {usage && (
        <>
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="text-ink-3">
              <tr>
                <th scope="col" className="w-[150px] pb-2 font-bold max-sm:w-[112px]">Qadam</th>
                <th scope="col" className="pb-2 font-bold">Odam</th>
                <th scope="col" className="w-16 pb-2 text-right font-bold">Marta</th>
              </tr>
            </thead>
            <tbody>
              {usage.funnel.map((s) => (
                <tr key={s.name}>
                  <th scope="row" className="py-1.5 pr-3 font-semibold text-ink">{STEPS[s.name] ?? s.name}</th>
                  <td className="py-1.5">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className={cn('h-3.5 min-w-0.5 shrink rounded-r-sm', s.people ? 'bg-pen' : 'bg-line')} style={{ width: `calc((100% - 56px) * ${s.people / most})` }} />
                      <b className="font-mono text-ink">{s.people}</b>
                    </span>
                  </td>
                  <td className="py-1.5 text-right font-mono text-ink-2">{s.times}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Back label="1 kundan keyin qaytdi" {...usage.day1} />
            <Back label="7 kundan keyin qaytdi" {...usage.day7} />
          </div>
          <p className="mt-3 text-xs text-ink-3">Odam: shu davrda qadamni bosib o'tgan turli odamlar. Qaytish: birinchi kunidan roppa-rosa shuncha kun o'tib yana kelganlar, kun Toshkent vaqti bilan.</p>
        </>
      )}
    </section>
  );
}

function Back({ label, size, back }: Retention & { label: string }) {
  return (
    <div className="rounded-btn border border-line p-4">
      <span className="block text-xs font-bold text-ink-3">{label}</span>
      {size ? <><span className="text-2xl font-extrabold text-ink">{Math.round((back / size) * 100)}%</span><span className="ml-2 text-xs text-ink-2">{size} kishidan {back} tasi</span></>
        : <span className="text-xs text-ink-2">Hali hisoblash uchun odam yo'q.</span>}
    </div>
  );
}
