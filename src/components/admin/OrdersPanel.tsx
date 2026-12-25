import { useState } from 'react';
import { timeText } from '../../lib/format';
import { Button } from '../ui/Button';
import { Filters, fullName, ListState, methodText, ORDER_STATUS, Person, PLAN_NAMES, priceText, SearchBox, Status, useList, type AdminOrder } from './shared';

const STATUSES = ['pending_review', 'completed', 'pending', 'cancelled', 'refunded'];
const NAMES: Record<string, string> = { pending_review: 'Chek kutmoqda', completed: "To'langan", pending: "To'lanmagan", cancelled: 'Rad etilgan', refunded: 'Qaytarilgan' };

/** Admin: buyurtmalar. Avval cheki tekshirilishi kerak bo'lganlar ochiladi. */
export default function OrdersPanel({ version, status, onStatus, onOpen }: { version: number; status: string; onStatus: (status: string) => void; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const list = useList<AdminOrder>('/api/admin/orders', 'orders', { q, status: status === 'all' ? '' : status }, version);
  const counts: Record<string, number> = list.counts ?? {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters label="Buyurtma holati" value={status} onChange={onStatus} options={[...STATUSES.map((s) => [s, NAMES[s], counts[s] ?? 0] as [string, string, number]), ['all', 'Hammasi', all]]} />
        <SearchBox label="Buyurtma qidirish" placeholder="Ism, @username, ID yoki buyurtma raqami" onSearch={setQ} />
      </div>
      <div className="rounded-card border border-line bg-paper">
        <ul className="divide-y divide-line">
          {list.rows.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4">
              <div className="min-w-0 flex-[1_1_220px]">
                <Person name={fullName(o)} username={o.username} id={o.user_id} />
                <p className="text-sm text-ink-3">{timeText(o.created_at)}, <span className="font-mono">{o.id.slice(0, 8)}</span></p>
              </div>
              <div className="flex-[0_1_190px]">
                <b className="font-mono text-ink">{priceText(o)}</b>
                <p className="text-sm text-ink-3">{PLAN_NAMES[o.plan] ?? o.plan}, {methodText(o)}</p>
              </div>
              <div className="flex flex-[0_1_200px] flex-wrap gap-1.5">
                <Status of={ORDER_STATUS[o.status]} />
                {Boolean(o.same_proof) && <Status of={['Takror chek', 'bad']} />}
              </div>
              <Button size="sm" variant={o.status === 'pending_review' ? 'primary' : 'outline'} onClick={() => onOpen(o.id)}>{o.status === 'pending_review' ? 'Tekshirish' : "Ko'rish"}</Button>
            </li>
          ))}
        </ul>
        <ListState list={list} empty={q ? 'Bunday buyurtma topilmadi.' : status === 'pending_review' ? "Tekshirilmagan chek yo'q." : "Buyurtma yo'q."} />
      </div>
    </div>
  );
}
