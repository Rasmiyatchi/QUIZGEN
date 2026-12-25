import { useEffect, useState, type ReactNode } from 'react';
import { useApi } from '../../lib/api';
import { dayText, timeText } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { GrantFields } from './BulkGrant';
import { dateOf, SOURCES, type Subscription } from './SubscriptionsPanel';
import { methodText, ORDER_STATUS, PLAN_NAMES, priceText, Status, SUB_STATUS, type AdminOrder } from './shared';

/** GET /api/admin/users/:id */
interface Overview {
  user: { id: string; first_name: string | null; last_name: string | null; username: string | null; role: string; created_at: string; is_banned: number; ban_reason: string | null; bot_blocked_at: string | null; ai_limit_override: number | null };
  entitlements: { plan: string; is_active: boolean; days_left: number; ai_today: number; entitlements: { ai_daily_limit: number } };
  orders: AdminOrder[];
  subscriptions: Subscription[];
  quizzes: { id: string; title: string; total_questions: number; visibility: string; created_at: string }[];
  quizCount: number;
  attemptCount: number;
  lastAttemptAt: string | null;
}
type Form = 'grant' | 'cancel' | 'limit' | 'message' | 'ban';

const VISIBILITY: Record<string, string> = { public: 'kutubxonada', unlisted: 'havola orqali', private: 'yopiq' };

/** Bitta foydalanuvchi: tarifi, to'lovlari, testlari va u bilan qilinadigan amallar. */
export default function UserCard({ id, onClose, onChanged, onOrder }: { id: string; onClose: () => void; onChanged: () => void; onOrder: (id: string) => void }) {
  const api = useApi();
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState({ plan: 'pro', days: '30', reason: '' });
  const [notify, setNotify] = useState(true);
  const [text, setText] = useState('');

  const load = () => api('GET', `/api/admin/users/${encodeURIComponent(id)}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  const open = (f: Form) => { setError(''); setText(f === 'limit' ? String(data?.entitlements.entitlements.ai_daily_limit ?? '') : ''); setForm(f); };

  const send = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    setError('');
    try {
      await api('POST', `/api/admin/users/${encodeURIComponent(id)}/${path}`, body);
      toast.success(done);
      setForm(null);
      await load();
      onChanged();
    } catch (e: any) { setError(e.data?.details?.[0]?.message || e.message); }
    setBusy(false);
  };

  const u = data?.user;
  const e = data?.entitlements;
  const name = u ? [u.first_name, u.last_name].filter(Boolean).join(' ') || u.id : 'Foydalanuvchi';
  const paid = Boolean(e?.is_active && e.plan !== 'free');
  const submit: Record<Form, { label: string; danger?: boolean; ready: boolean; run: () => void }> = {
    grant: { label: 'Obuna berish', ready: Number(grant.days) >= 1, run: () => send('subscription', { plan: grant.plan, durationDays: Number(grant.days), reason: grant.reason.trim(), notifyUser: notify }, `${name}: ${PLAN_NAMES[grant.plan]}, ${grant.days} kun.`) },
    cancel: { label: 'Tarifni yopish', danger: true, ready: true, run: () => send('cancel-subscription', { reason: text.trim() || undefined }, 'Tarif yopildi.') },
    limit: { label: 'Saqlash', ready: /^\d+$/.test(text), run: () => send('ai-limit', { limit: Number(text) }, "AI limiti o'zgardi.") },
    message: { label: 'Yuborish', ready: Boolean(text.trim()), run: () => send('message', { text }, 'Xabar yetkazildi.') },
    ban: u?.is_banned
      ? { label: 'Blokdan chiqarish', ready: true, run: () => send('unban', {}, 'Blokdan chiqarildi.') }
      : { label: 'Bloklash', danger: true, ready: Boolean(text.trim()), run: () => send('ban', { reason: text.trim() }, 'Foydalanuvchi bloklandi.') },
  };

  return (
    <Dialog
      title={name}
      onClose={busy ? undefined : onClose}
      className="w-[min(620px,calc(100vw-24px))]"
      actions={form ? <>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setForm(null)}>Orqaga</Button>
        <Button size="sm" loading={busy} disabled={!submit[form].ready} onClick={submit[form].run} className={cn(submit[form].danger && 'bg-red-solid text-on-pen hover:bg-red-solid/90')}>{submit[form].label}</Button>
      </> : <Button size="sm" onClick={onClose}>Yopish</Button>}
    >
      {!data || !u || !e ? <p role={error ? 'alert' : undefined} className={cn(error && 'font-semibold text-red')}>{error || 'Yuklanmoqda…'}</p> : form ? (
        <div className="space-y-4">
          {form === 'grant' && <>
            <GrantFields {...grant} onPlan={(plan) => setGrant({ ...grant, plan })} onDays={(days) => setGrant({ ...grant, days })} onReason={(reason) => setGrant({ ...grant, reason })} />
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-ink"><input type="checkbox" checked={notify} onChange={(ev) => setNotify(ev.target.checked)} className="size-5 accent-pen" />Botda xabar berilsin</label>
          </>}
          {form === 'cancel' && <><p>{name}ning amaldagi va navbatdagi tariflari yopiladi. Pul qaytarilmaydi: pulni qaytarish kerak bo'lsa, buyurtmaning o'zini oching.</p><Field label="Sabab (jurnal uchun)" value={text} onChange={setText} /></>}
          {form === 'limit' && <>
            <Field label="Kuniga nechta AI so'rov" type="number" value={text} onChange={setText} />
            {u.ai_limit_override !== null && <Button size="sm" variant="outline" disabled={busy} onClick={() => send('ai-limit', { limit: null, resetToday: true }, 'Tarifdagi limit qaytdi.')}>Tarifdagi limitga qaytarish</Button>}
          </>}
          {form === 'message' && <label className="block font-semibold text-ink">Botdan boradigan xabar<textarea rows={5} maxLength={3500} value={text} onChange={(ev) => setText(ev.target.value)} className={cn(field, 'mt-1.5')} /></label>}
          {form === 'ban' && (u.is_banned ? <p>Bloklangan sababi: {u.ban_reason || "ko'rsatilmagan"}. Blokdan chiqsa, saytga va botga yana kira oladi.</p> : <Field label="Bloklash sababi" value={text} onChange={setText} />)}
          <p role="alert" className="font-semibold text-red">{error}</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Status of={[`${PLAN_NAMES[e.plan] ?? e.plan}${paid ? `, ${e.days_left} kun qoldi` : ''}`, paid ? 'good' : 'plain']} />
            {Boolean(u.is_banned) && <Status of={['Bloklangan', 'bad']} />}
            {u.bot_blocked_at && <Status of={["Botni o'chirgan", 'plain']} />}
            {u.role !== 'student' && <Status of={['Admin', 'wait']} />}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
            <dt className="text-ink-3">Telegram</dt><dd>{u.username ? <a href={`https://t.me/${u.username}`} target="_blank" rel="noreferrer" className="font-bold text-link">@{u.username}</a> : "username yo'q"}, <span className="font-mono">{u.id}</span></dd>
            <dt className="text-ink-3">Kelgan</dt><dd>{dayText(u.created_at)}</dd>
            <dt className="text-ink-3">Testlari</dt><dd>{data.quizCount} ta, yechgani {data.attemptCount} marta{data.lastAttemptAt && `, oxirgisi ${timeText(data.lastAttemptAt)}`}</dd>
            <dt className="text-ink-3">AI</dt><dd>bugun {e.ai_today} / {e.entitlements.ai_daily_limit}{u.ai_limit_override !== null && ' (shaxsiy limit)'}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => open('grant')}>Obuna berish</Button>
            {paid && <Button size="sm" variant="outline" onClick={() => open('cancel')}>Tarifni yopish</Button>}
            <Button size="sm" variant="outline" onClick={() => open('message')}>Xabar yuborish</Button>
            <Button size="sm" variant="outline" onClick={() => open('limit')}>AI limiti</Button>
            <Button size="sm" variant="outline" onClick={() => open('ban')}>{u.is_banned ? 'Blokdan chiqarish' : 'Bloklash'}</Button>
          </div>
          <Rows title="To'lovlari" empty="To'lov qilmagan." rows={data.orders.map((o) => ({ key: o.id, left: <button type="button" onClick={() => onOrder(o.id)} className="-my-2.5 min-h-11 text-left font-semibold text-link">{priceText(o)}, {PLAN_NAMES[o.plan] ?? o.plan}</button>, note: `${dayText(o.created_at)}, ${methodText(o)}`, right: <Status of={ORDER_STATUS[o.status]} /> }))} />
          <Rows title="Tariflari" empty="Tarif olmagan." rows={data.subscriptions.map((s) => ({ key: s.id, left: <b className="text-ink">{PLAN_NAMES[s.plan_id] ?? s.plan_id}</b>, note: `${dateOf(s.starts_at)} dan ${dateOf(s.expires_at)} gacha, ${SOURCES[s.source] ?? s.source}`, right: <Status of={SUB_STATUS[s.status]} /> }))} />
          <Rows title="Oxirgi testlari" empty="Test yaratmagan." rows={data.quizzes.map((q) => ({ key: q.id, left: <a href={`/quiz/${q.id}`} target="_blank" rel="noreferrer" className="font-semibold break-words text-link">{q.title}</a>, note: `${q.total_questions} ta savol, ${VISIBILITY[q.visibility] ?? q.visibility}, ${dayText(q.created_at)}` }))} />
        </div>
      )}
    </Dialog>
  );
}

const Field = ({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: string }) => (
  <label className="block font-semibold text-ink">{label}<input type={type} min={0} maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} className={cn(field, 'mt-1.5')} /></label>
);

const Rows = ({ title, empty, rows }: { title: string; empty: string; rows: { key: string; left: ReactNode; note: string; right?: ReactNode }[] }) => (
  <section>
    <h3 className="font-bold text-ink">{title}</h3>
    {rows.length ? <ul className="mt-1 divide-y divide-line">{rows.map((r) => <li key={r.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><div className="min-w-0">{r.left}<p className="text-sm text-ink-3">{r.note}</p></div>{r.right}</li>)}</ul> : <p className="text-[15px] text-ink-3">{empty}</p>}
  </section>
);
