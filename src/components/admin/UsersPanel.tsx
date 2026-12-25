import { useState } from 'react';
import { dayText } from '../../lib/format';
import { Button } from '../ui/Button';
import BulkGrant from './BulkGrant';
import { Filters, fullName, ListState, Person, PLAN_NAMES, SearchBox, Status, useList } from './shared';

interface UserRow { id: string; first_name: string | null; last_name: string | null; username: string | null; role: string; subscription_plan: string | null; subscription_expires_at: number | null; created_at: string; is_banned: number; bot_blocked_at: string | null }
type Segment = 'all' | 'paid' | 'banned';

/** Admin: foydalanuvchilar. Hamma amal (obuna, xabar, bloklash) odamning kartasida. */
export default function UsersPanel({ version, onUser, onChanged }: { version: number; onUser: (id: string) => void; onChanged: () => void }) {
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState<Segment>('all');
  const [bulk, setBulk] = useState(false);
  const list = useList<UserRow>('/api/admin/users', 'users', { q, segment }, version);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters label="Foydalanuvchilar" value={segment} onChange={setSegment} options={[['all', 'Hammasi'], ['paid', 'Tarifi bor'], ['banned', 'Bloklangan']]} />
        <div className="flex min-w-0 flex-1 flex-wrap justify-end gap-2">
          <SearchBox label="Foydalanuvchi qidirish" placeholder="Ism, @username yoki Telegram ID" onSearch={setQ} />
          <Button size="sm" variant="outline" onClick={() => setBulk(true)}>Ro'yxatga obuna berish</Button>
        </div>
      </div>
      {list.loaded && <p className="text-[15px] text-ink-3">Topildi: <b className="font-mono text-ink">{list.total}</b></p>}
      <div className="rounded-card border border-line bg-paper">
        <ul className="divide-y divide-line">
          {list.rows.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4">
              <div className="min-w-0 flex-[1_1_240px]">
                <Person name={fullName(u)} username={u.username} id={u.id} />
                <p className="text-sm text-ink-3"><span className="font-mono">{u.id}</span>, {dayText(u.created_at)}dan beri</p>
              </div>
              <div className="flex flex-[0_1_280px] flex-wrap gap-1.5">
                <Status of={[PLAN_NAMES[u.subscription_plan || 'free'] ?? u.subscription_plan!, u.subscription_plan && u.subscription_plan !== 'free' ? 'good' : 'plain']} />
                {Boolean(u.is_banned) && <Status of={['Bloklangan', 'bad']} />}
                {u.bot_blocked_at && <Status of={["Botni o'chirgan", 'plain']} />}
                {u.role !== 'student' && <Status of={['Admin', 'wait']} />}
              </div>
              <Button size="sm" variant="outline" onClick={() => onUser(u.id)}>Ochish</Button>
            </li>
          ))}
        </ul>
        <ListState list={list} empty="Bunday foydalanuvchi topilmadi." />
      </div>
      {bulk && <BulkGrant onClose={() => setBulk(false)} onDone={onChanged} />}
    </div>
  );
}
