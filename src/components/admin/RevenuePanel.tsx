import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MONTHS } from '../../../shared/tashkent';
import { useApi } from '../../lib/api';
import { som } from '../../lib/plans';
import { cn } from '../../lib/utils';
import { Filters, METHODS, PLAN_NAMES, Panel } from './shared';

interface Sum { som: number; stars: number; count: number }
/** GET /api/admin/revenue?days= */
interface Revenue { days: (Sum & { day: string })[]; methods: (Sum & { key: string })[]; plans: (Sum & { key: string })[] }

const dayName = (day: string) => `${Number(day.slice(8))}-${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const money = ({ som: s, stars }: Sum) => [s || !stars ? som(s) : '', stars ? `${stars} Stars` : ''].filter(Boolean).join(' va ');

/** Admin: kunlik tushum. Ustun so'mdagi to'lovlar, Stars alohida yoziladi: ularning kursi boshqa. */
export default function RevenuePanel({ version }: { version: number }) {
  const api = useApi();
  const request = useRef(api);
  request.current = api;
  const [period, setPeriod] = useState<'7' | '30' | '90'>('30');
  const [data, setData] = useState<Revenue | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    request.current<Revenue>('GET', `/api/admin/revenue?days=${period}`).then((d) => { if (alive) { setData(d); setAt(null); } }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [period, version]);

  const days = data?.days ?? [];
  const total = days.reduce((a, d) => ({ som: a.som + d.som, stars: a.stars + d.stars, count: a.count + d.count }), { som: 0, stars: 0, count: 0 });
  const most = Math.max(1, ...days.map((d) => d.som));
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * days.length))));
  };
  const picked = at === null ? null : days[at];

  return (
    <Panel id="tushum" title="Tushum">
      <div className="mt-3"><Filters label="Davr" value={period} onChange={setPeriod} options={[['7', '7 kun'], ['30', '30 kun'], ['90', '90 kun']]} /></div>
      {failed && <p role="alert" className="mt-4 font-semibold text-red">Tushumni yuklab bo'lmadi. Davrni qayta bosing.</p>}
      {!data && !failed && <p className="mt-4 text-ink-3">Yuklanmoqda…</p>}
      {data && (
        <>
          <p className="mt-4 text-2xl font-extrabold text-ink">{money(total)}</p>
          <p className="text-[15px] text-ink-3">{total.count} ta to'lov, qaytarilganlari kirmaydi</p>
          {total.som > 0 && (
            <div className="mt-4" aria-hidden="true">
              <p className="mb-1 h-6 text-[15px] font-semibold text-ink">{picked && <>{dayName(picked.day)}: {money(picked)}{picked.count > 0 && `, ${picked.count} ta`}</>}</p>
              <div className="flex h-36 touch-pan-y items-end gap-0.5 border-b border-line" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}>
                {days.map((d, i) => (
                  <span key={d.day} className="flex h-full min-w-0 flex-1 items-end justify-center">
                    <span className={cn('w-full max-w-6 rounded-t', d.som ? (at === null || at === i ? 'bg-pen' : 'bg-pen/50') : at === i ? 'bg-ink-3' : 'bg-transparent')} style={{ height: d.som ? `max(3px, ${(d.som / most) * 100}%)` : '2px' }} />
                  </span>
                ))}
              </div>
              <p className="mt-1.5 flex justify-between text-sm text-ink-3"><span>{dayName(days[0].day)}</span><span>eng ko'p kun: {som(most)}</span><span>bugun</span></p>
            </div>
          )}
          {total.count > 0 && (
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <Split title="Usul bo'yicha" rows={data.methods} names={{ ...METHODS, demo: "Sinov to'lovi" }} />
              <Split title="Tarif bo'yicha" rows={data.plans} names={PLAN_NAMES} />
            </div>
          )}
          {total.count > 0 && (
            <details className="mt-4">
              <summary className="min-h-11 cursor-pointer py-2.5 font-bold text-link">Kunlar jadvali</summary>
              <table className="w-full text-left text-[15px]">
                <thead className="text-ink-3"><tr><th scope="col" className="py-1.5 font-bold">Kun</th><th scope="col" className="py-1.5 font-bold">To'lov</th><th scope="col" className="py-1.5 text-right font-bold">Summa</th></tr></thead>
                <tbody>{days.filter((d) => d.count).reverse().map((d) => <tr key={d.day} className="border-t border-line"><th scope="row" className="py-1.5 font-semibold text-ink">{dayName(d.day)}</th><td className="py-1.5">{d.count}</td><td className="py-1.5 text-right">{money(d)}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </>
      )}
    </Panel>
  );
}

const Split = ({ title, rows, names }: { title: string; rows: Revenue['methods']; names: Record<string, string> }) => (
  <div>
    <h3 className="font-bold text-ink">{title}</h3>
    <ul className="mt-1 divide-y divide-line text-[15px]">{rows.map((r) => <li key={r.key} className="flex flex-wrap justify-between gap-x-3 py-2"><span className="font-semibold text-ink">{names[r.key] ?? r.key} <span className="font-normal text-ink-3">{r.count} ta</span></span><span>{money(r)}</span></li>)}</ul>
  </div>
);
