import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { ApiError, useApi } from '../lib/api';
import PageLoading from '../components/PageLoading';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { percentText } from '../../shared/percent';

interface RoomRow { id: string; title: string; total: number; people: number; place: number | null; percentage: number | null; underOne?: true; /** Xonani o'zi ochgan */ owner?: true; /** Muddati o'tgan */ closed?: true }

/** /rooms — siz kirgan yoki ochgan guruh xonalari */
export default function Rooms() {
  const api = useApi();
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setRooms((await api('GET', '/api/rooms')).rooms); } catch (e) { setError(e as ApiError); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-page bg-page">
      <div className="mx-auto max-w-[860px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
        <h1 className="text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em]">Guruhlar</h1>
        <p className="mt-3 text-lg text-ink-2">Telegram guruhingiz bitta testni yechadi, reyting guruhning o'zida yangilanib turadi. O'zingiz ochgan xonada muddat, tahlil va Excel jadval bor.</p>
        {error && <EmptyState className="mt-8" title={error.offline ? "Internet uzildi. Ro'yxat yuklanmadi." : error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />}
        {!rooms && !error && <PageLoading />}
        {rooms?.length === 0 && (
          <EmptyState className="mt-8" title="Hali guruh xonasi yo'q." action={<Button to="/library?tab=mine">Testni tanlash</Button>}>
            Testingizda «Ulashish»ni bosing va «Guruh xonasi ochish»ni tanlang. Bot guruhga xabar yuboradi.
          </EmptyState>
        )}
        {rooms && rooms.length > 0 && (
          <ul className="mt-8 flex flex-col gap-2.5">
            {rooms.map((r) => (
              <li key={r.id}>
                <Link to={`/room/${r.id}`} className="flex min-h-17 items-center gap-4 rounded-[18px] border border-line bg-paper px-4.5 py-3 hover:border-ink/40">
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="line-clamp-2 text-[17px] font-bold break-words">{r.title}</span>
                    <span className="block text-ink-2">{r.total} savol, {r.people ? `${r.people} kishi yechdi` : 'hali hech kim yechmadi'}{r.closed && ', yopilgan'}{r.owner && <span className="text-ink">. Siz ochgansiz</span>}</span>
                  </span>
                  <span className="shrink-0 text-right leading-snug">
                    {r.place ? <><b className="block font-mono text-lg">{percentText(r.percentage ?? 0, r.underOne)}%</b><span className="text-ink-2">{r.place}-o'rin</span></> : r.closed ? <span className="text-ink-2">natija yo'q</span> : <span className="font-semibold text-link">yechilmagan</span>}
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
