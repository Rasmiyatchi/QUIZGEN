/** Admin panel ro'yxatlari uchun umumiy qismlar: holat nomlari, filtr, qidiruv, sahifalab yuklash. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useApi } from '../../lib/api';
import { som } from '../../lib/plans';
import { cn } from '../../lib/utils';
import { Button } from '../ui/Button';
import { field } from '../ui/field';

export interface AdminOrder {
  id: string;
  user_id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  plan: string;
  amount: number;
  payment_method: string;
  stars_amount?: number | null;
  status: string;
  proof_image?: string | null;
  promo_code?: string | null;
  admin_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  reviewer_name?: string | null;
  created_at: string;
  /** Aynan shu chek rasmi yuborilgan boshqa buyurtmalar soni */
  same_proof?: number;
}

type Tone = 'wait' | 'good' | 'bad' | 'plain';
export const ORDER_STATUS: Record<string, [string, Tone]> = {
  pending: ["To'lov kutilmoqda", 'plain'],
  pending_review: ['Chek tekshirilmoqda', 'wait'],
  completed: ["To'langan", 'good'],
  cancelled: ['Rad etilgan', 'bad'],
  refunded: ['Qaytarilgan', 'bad'],
};
export const SUB_STATUS: Record<string, [string, Tone]> = {
  active: ['Amalda', 'good'],
  scheduled: ['Navbatda', 'wait'],
  expired: ['Tugagan', 'plain'],
  cancelled: ['Bekor qilingan', 'bad'],
};
export const METHODS: Record<string, string> = { manual: 'Karta', stars: 'Stars', click: 'Click', payme: 'Payme', telegram: 'Telegram' };
/** Usul tanlanmagan buyurtma bazada "demo" bo'lib turadi */
export const methodText = (o: { payment_method: string; status: string }) => METHODS[o.payment_method] ?? (o.status === 'completed' ? "Sinov to'lovi" : 'usul tanlanmagan');
export const priceText = (o: { payment_method: string; stars_amount?: number | null; amount: number }) => (o.payment_method === 'stars' ? `${o.stars_amount} Stars` : som(o.amount));
export const PLAN_NAMES: Record<string, string> = { free: 'Bepul', start: 'Start', pro: 'Pro', master: 'Master' };

const TONES: Record<Tone, string> = {
  wait: 'border-marker bg-marker-soft text-ink',
  good: 'border-green-line/50 bg-green-soft text-green',
  bad: 'border-red-line/50 bg-red-soft text-red',
  plain: 'border-line bg-desk text-ink-2',
};
export function Status({ of: [text, tone] = ["Noma'lum", 'plain'] }: { of?: [string, Tone] }) {
  return <span className={cn('inline-block rounded-lg border px-2 py-0.5 text-sm font-bold whitespace-nowrap', TONES[tone])}>{text}</span>;
}

/** Familiya ham: bank ilovasidagi jo'natuvchi bilan solishtiriladi */
export const fullName = (u: { first_name?: string | null; last_name?: string | null }) => [u.first_name, u.last_name].filter(Boolean).join(' ');

export const Person = ({ name, username, id }: { name?: string | null; username?: string | null; id: string }) => (
  <span className="min-w-0 break-words"><b className="text-ink">{name || id}</b>{username && <span className="ml-1.5 text-sm text-ink-3">@{username}</span>}</span>
);

/** Bitta tanlov: holat yoki davr */
export function Filters<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string, number?][]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([id, text, count]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cn('min-h-11 rounded-xl px-3.5 text-[15px] font-bold', value === id ? 'bg-pen text-on-pen' : 'border border-line bg-paper text-ink-2 hover:bg-pen-soft')}>
          {text}{count !== undefined && <span className="ml-1.5 font-mono text-sm">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ label, placeholder, onSearch }: { label: string; placeholder: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); onSearch(text.trim()); }} className="flex min-w-0 flex-[1_1_280px] gap-2 sm:max-w-md">
      <input type="search" aria-label={label} value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); if (!e.target.value) onSearch(''); }} className={cn(field, 'min-w-0 py-2')} />
      <Button type="submit" size="sm" variant="outline" aria-label="Qidirish"><Search className="size-5" aria-hidden="true" /></Button>
    </form>
  );
}

const PAGE = 30;
/** Sahifalab keladigan ro'yxat. `version` o'zgarsa boshidan yuklanadi. */
export function useList<T>(path: string, key: string, params: Record<string, string>, version = 0) {
  const request = useApi();
  const api = useRef(request);
  api.current = request;
  const [data, setData] = useState<{ rows: T[]; total: number; counts?: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const run = useRef(0);
  const query = new URLSearchParams({ ...params, limit: String(PAGE) }).toString();

  const load = useCallback(async (offset: number) => {
    const id = ++run.current;
    setBusy(true);
    setError('');
    try {
      const d = await api.current('GET', `${path}?${query}&offset=${offset}`);
      if (id !== run.current) return;
      setData((prev) => ({ rows: offset ? [...prev!.rows, ...d[key]] : d[key], total: d.total ?? Infinity, counts: d.counts }));
    } catch (e: any) {
      if (id === run.current) setError(e.message);
    }
    if (id === run.current) setBusy(false);
  }, [path, key, query]);
  useEffect(() => { load(0); }, [load, version]);

  const rows = data?.rows ?? [];
  return { rows, total: data?.total ?? 0, counts: data?.counts, busy, error, loaded: data !== null, reload: () => load(0), more: () => load(rows.length) };
}

/** Ro'yxat osti: yuklanyapti, xato, bo'sh yoki davomi bor */
export function ListState({ list, empty }: { list: Omit<ReturnType<typeof useList>, 'rows'> & { rows: unknown[] }; empty: string }) {
  if (list.error) return <p role="alert" className="flex flex-wrap items-center gap-3 p-4 font-semibold text-red">{list.error}<Button size="sm" variant="outline" onClick={list.reload}>Qayta urinish</Button></p>;
  if (!list.loaded) return <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p>;
  if (!list.rows.length) return <p className="p-6 text-center text-ink-3">{empty}</p>;
  // Umumiy soni noma'lum ro'yxatda (audit) oxirgi sahifa to'lmay qolishi tugaganini bildiradi
  const rest = Number.isFinite(list.total) ? list.rows.length < list.total : list.rows.length % PAGE === 0;
  return rest ? <div className="border-t border-line p-3 text-center"><Button size="sm" variant="outline" loading={list.busy} onClick={list.more}>Yana ko'rsatish</Button></div> : null;
}

export const Panel = ({ title, note, children, id }: { title: string; note?: ReactNode; children: ReactNode; id: string }) => (
  <section aria-labelledby={id} className="rounded-card border border-line bg-paper p-5 sm:p-6">
    <h2 id={id} className="text-lg font-extrabold text-ink">{title}</h2>
    {note && <p className="mt-1 text-[15px] text-ink-2">{note}</p>}
    {children}
  </section>
);
