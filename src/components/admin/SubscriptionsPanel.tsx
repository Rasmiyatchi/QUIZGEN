import { useState } from 'react';
import { dayText } from '../../lib/format';
import { Button } from '../ui/Button';
import { Filters, fullName, ListState, Person, PLAN_NAMES, SearchBox, Status, SUB_STATUS, useList } from './shared';

export interface Subscription { id: string; user_id: string; first_name?: string | null; last_name?: string | null; username?: string | null; plan_id: string; status: string; source: string; starts_at: number; expires_at: number; note?: string | null }
export const SOURCES: Record<string, string> = { payment: "to'lov", admin_grant: 'admin bergan', promo: 'promokod', trial: 'sinov', referral: "do'st taklifi" };
export const dateOf = (ms: number) => dayText(new Date(ms).toISOString());

type StatusFilter = 'active' | 'scheduled' | 'expired' | 'cancelled' | 'all';

/** Admin: kimda qaysi tarif bor va qachon tugaydi. Bekor qilish va uzaytirish foydalanuvchi kartasida. */
export default function SubscriptionsPanel({ version, onUser }: { version: number; onUser: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('active');
  const list = useList<Subscription>('/api/admin/subscriptions', 'subscriptions', { q, status: status === 'all' ? '' : status }, version);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters label="Obuna holati" value={status} onChange={setStatus} options={[['active', 'Amalda'], ['scheduled', 'Navbatda'], ['expired', 'Tugagan'], ['cancelled', 'Bekor qilingan'], ['all', 'Hammasi']]} />
        <SearchBox label="Obuna qidirish" placeholder="Ism, @username yoki ID" onSearch={setQ} />
      </div>
      <div className="rounded-card border border-line bg-paper">
        <ul className="divide-y divide-line">
          {list.rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
              <div className="min-w-0 flex-[1_1_170px]"><Person name={fullName(s)} username={s.username} id={s.user_id} /></div>
              <div className="flex-[1_1_240px] sm:flex-[0_1_240px]"><b className="text-ink">{PLAN_NAMES[s.plan_id] ?? s.plan_id}</b><p className="text-sm text-ink-3">{dateOf(s.starts_at)} dan {dateOf(s.expires_at)} gacha, {SOURCES[s.source] ?? s.source}</p></div>
              <Status of={SUB_STATUS[s.status]} />
              <Button size="sm" variant="outline" onClick={() => onUser(s.user_id)}>Ko'rish</Button>
            </li>
          ))}
        </ul>
        <ListState list={list} empty="Bunday obuna yo'q." />
      </div>
    </div>
  );
}
