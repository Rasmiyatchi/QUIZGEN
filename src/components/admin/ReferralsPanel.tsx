import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useApi } from '../../lib/api';
import { timeText } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { ListState, Person, SearchBox, Status, useList } from './shared';

interface Referrer { id: string; first_name: string | null; username: string | null; is_banned: number | null; joined: number; counted: number; cancelled: number; rewards: number; last_at: number }
interface Friend {
  id: string; first_name: string | null; username: string | null; created_at: number; qualified_at: number | null; cancelled_at: number | null;
  total: number | null; percentage: number | null; time_spent_seconds: number | null; quiz_title: string | null; own_quiz: number | null; attempts: number;
}
interface Summary { totals: { joined: number; counted: number; rewards: number }; rules: { friends: number; days: number; max: number } }

const at = (ms: number) => timeText(new Date(ms).toISOString());
/** "Falsafa: 12 savol, 58%, 41 soniya". Bir savolga ketgan vaqt soxta hisobni ko'rsatadi */
const firstTest = (f: Friend) => {
  const s = f.time_spent_seconds ?? 0;
  return `${f.quiz_title ?? "O'chirilgan test"}: ${f.total} savol, ${Math.round(f.percentage ?? 0)}%, ${s >= 60 ? `${Math.floor(s / 60)} daqiqa ${s % 60} soniya` : `${s} soniya`}`;
};
const statusOf = (f: Friend): [string, 'good' | 'wait' | 'bad'] => (f.cancelled_at ? ['Hisobdan chiqarilgan', 'bad'] : f.qualified_at ? ['Hisoblandi', 'good'] : ['Test yechmagan', 'wait']);

/** Admin: kim nechta do'st olib kelgani. Soxta do'st hisobdan chiqarilsa, ortiqcha mukofotning ishlatilmagan kunlari qaytib olinadi. */
export default function ReferralsPanel({ version, onUser, onChanged }: { version: number; onUser: (id: string) => void; onChanged: () => void }) {
  const api = useApi();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const list = useList<Referrer>('/api/admin/referrals', 'referrers', { q }, version);
  useEffect(() => { api('GET', '/api/admin/referrals?limit=1').then(setSummary).catch(() => {}); }, [api, version]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-[1_1_320px] text-ink-2">
          {summary && <><b className="text-ink">{summary.totals.joined} kishi</b> taklif bilan kirgan, {summary.totals.counted} tasi test yechgan, {summary.totals.rewards} marta mukofot berilgan. Shart: {summary.rules.friends} ta do'st uchun {summary.rules.days} kun, bir odamga ko'pi bilan {summary.rules.max} marta.</>}
        </p>
        <SearchBox label="Taklif qilganni qidirish" placeholder="Ism, @username yoki ID" onSearch={setQ} />
      </div>
      <div className="rounded-card border border-line bg-paper">
        <ul className="divide-y divide-line">
          {list.rows.map((r) => (
            <li key={r.id} className="p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-[1_1_170px]"><Person name={r.first_name} username={r.username} id={r.id} />{Boolean(r.is_banned) && <p className="text-sm font-bold text-red">Bloklangan</p>}</div>
                <div className="flex-[1_1_240px] sm:flex-[0_1_300px]">
                  <b className="text-ink">{r.counted} do'st hisoblandi</b>
                  <p className="text-sm text-ink-3">{r.joined} kishi kirgan{r.cancelled > 0 && `, ${r.cancelled} tasi hisobdan chiqarilgan`}, {r.rewards} marta mukofot</p>
                </div>
                <Button size="sm" variant="outline" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? '' : r.id)}>Do'stlari<ChevronDown className={cn('size-5', open === r.id && 'rotate-180')} aria-hidden="true" /></Button>
              </div>
              {open === r.id && <Friends key={`${r.id}:${version}`} referrer={r} onUser={onUser} onChanged={onChanged} />}
            </li>
          ))}
        </ul>
        <ListState list={list} empty={q ? 'Topilmadi.' : "Hali hech kim taklif bilan kirmagan."} />
      </div>
    </div>
  );
}

function Friends({ referrer, onUser, onChanged }: { referrer: Referrer; onUser: (id: string) => void; onChanged: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** 'all' yoki bitta do'st */
  const [asking, setAsking] = useState<Friend | 'all' | null>(null);
  useEffect(() => {
    let on = true;
    api('GET', `/api/admin/referrals/${referrer.id}`).then((d) => { if (on) setFriends(d.friends); }).catch((e) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, [api, referrer.id]);

  const send = async (cancelled: boolean, friendId?: string) => {
    setBusy(true);
    try {
      const d = await api('POST', `/api/admin/referrals/${referrer.id}/cancel`, { cancelled, friendId });
      const taken = (d.takenBack as { days: number; of: number }[]).reduce((s, t) => s + t.days, 0);
      toast.success(d.takenBack.length ? (taken ? `Bekor qilindi, ${taken} kun qaytarib olindi.` : "Bekor qilindi. Mukofot kunlari ishlatib bo'lingan yoki boshqa tarifga qo'shilgan, ular olinmadi.") : d.given ? 'Qaytarildi, mukofot ham berildi.' : cancelled ? "Hisobdan chiqarildi, mukofotlar o'zgarmadi." : 'Qaytarildi.');
      setAsking(null);
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    setBusy(false);
  };

  if (error) return <p role="alert" className="mt-3 font-semibold text-red">{error}</p>;
  if (!friends) return <p className="mt-3 text-ink-3">Yuklanmoqda…</p>;
  const active = friends.filter((f) => !f.cancelled_at);
  return (
    <div className="mt-3 rounded-xl bg-desk px-4 pt-1 pb-3">
      <ul className="divide-y divide-line">
        {friends.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3">
            <div className="min-w-0 flex-[1_1_300px]">
              <button type="button" onClick={() => onUser(f.id)} className="min-h-11 max-w-full text-left hover:underline"><Person name={f.first_name} username={f.username} id={f.id} /></button>
              <p className="text-[15px] break-words text-ink-2">{at(f.created_at)} da kirgan. {f.qualified_at ? <>Birinchi testi: {firstTest(f)}{f.own_quiz ? ", testni o'zi yaratgan" : ''}. Jami {f.attempts} ta urinish.</> : null}</p>
            </div>
            <Status of={statusOf(f)} />
            {f.cancelled_at
              ? <Button size="sm" variant="outline" disabled={busy} onClick={() => send(false, f.id)}>Qaytarish</Button>
              : <Button size="sm" variant="quiet" className="text-red" disabled={busy} onClick={() => setAsking(f)}>Chiqarish</Button>}
          </li>
        ))}
      </ul>
      {active.length > 1 && <Button size="sm" variant="outline" className="mt-1" disabled={busy} onClick={() => setAsking('all')}>Hammasini chiqarish</Button>}
      {asking && (
        <Dialog
          title={asking === 'all' ? `${active.length} ta do'st hisobdan chiqarilsinmi?` : `${asking.first_name || asking.id} hisobdan chiqarilsinmi?`}
          onClose={busy ? undefined : () => setAsking(null)}
          actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(null)}>Bekor qilish</Button><Button size="sm" loading={busy} className="bg-red-solid text-on-pen hover:bg-red-solid/90" onClick={() => send(true, asking === 'all' ? undefined : asking.id)}>Chiqarish</Button></>}
        >
          <p>Do'stlar soni mukofotga yetmay qolsa, ortiqcha mukofotning ishlatilmagan kunlari qaytarib olinadi. Pulga olingan kunlarga tegilmaydi. Keyin qaytarsa bo'ladi.</p>
        </Dialog>
      )}
    </div>
  );
}
