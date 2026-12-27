import { useEffect, useState } from 'react';
import { useApi } from '../../lib/api';
import { som } from '../../lib/plans';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { PLAN_NAMES, Status } from './shared';
import { dateOf } from './SubscriptionsPanel';

interface Promo { id: string; code: string; type: 'percent' | 'fixed' | 'free_days'; value: number; plan_id: string | null; max_uses: number; current_uses: number; expires_at: number; is_active: number }
const NEW = { code: '', type: 'percent', value: '20', planId: '', maxUses: '100', expiresDays: '30' };
const valueText = (p: Promo) => (p.type === 'percent' ? `${p.value}% chegirma` : p.type === 'fixed' ? `${som(p.value)} chegirma` : `${p.value} kun bepul`);

/** Admin: promokodlar. O'chirib qo'yilgani yana yoqiladi, butunlay o'chirilgani qaytmaydi. */
export default function PromosPanel({ version }: { version: number }) {
  const api = useApi();
  const toast = useToast();
  const [list, setList] = useState<Promo[] | null>(null);
  const [form, setForm] = useState<typeof NEW | null>(null);
  const [removing, setRemoving] = useState<Promo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api('GET', '/api/admin/promo-codes').then((d) => setList(d.promos)).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, [version]);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try { await work(); toast.success(done); setForm(null); setRemoving(null); await load(); } catch (e: any) { setError(e.data?.details?.[0]?.message || e.message); }
    setBusy(false);
  };
  const create = () => run(() => api('POST', '/api/admin/promo-codes', {
    code: form!.code.trim(), type: form!.type, value: Number(form!.value), planId: form!.planId || undefined, maxUses: Number(form!.maxUses), expiresDays: Number(form!.expiresDays),
  }), 'Promokod yaratildi.');
  const state = (p: Promo): [string, 'good' | 'bad' | 'plain'] => (!p.is_active ? ["O'chirilgan", 'plain'] : p.expires_at > 0 && p.expires_at < Date.now() ? ['Muddati tugagan', 'bad'] : p.max_uses > 0 && p.current_uses >= p.max_uses ? ['Ishlatib bo\'lingan', 'bad'] : ['Amalda', 'good']);

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button size="sm" onClick={() => { setError(''); setForm(NEW); }}>Yangi promokod</Button></div>
      {!list ? <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p> : !list.length ? <p className="rounded-card border border-line bg-paper p-6 text-center text-ink-3">Promokod yo'q.</p> : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <li key={p.id} className="rounded-card border border-line bg-paper p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="font-mono text-lg break-all text-ink">{p.code}</b><Status of={state(p)} /></div>
              <p className="mt-1.5 font-semibold text-ink">{valueText(p)}{p.plan_id && `, faqat ${PLAN_NAMES[p.plan_id] ?? p.plan_id}`}</p>
              <p className="text-[15px] text-ink-3">{p.current_uses} marta ishlatilgan{p.max_uses > 0 && `, chegarasi ${p.max_uses}`}{p.expires_at > 0 ? `, ${dateOf(p.expires_at)} gacha` : ', muddatsiz'}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api('PUT', `/api/admin/promo-codes/${p.id}`, { isActive: !p.is_active }), p.is_active ? "Promokod to'xtatildi." : 'Promokod yoqildi.')}>{p.is_active ? "To'xtatish" : 'Yoqish'}</Button>
                <Button size="sm" variant="quiet" className="text-red" disabled={busy} onClick={() => { setError(''); setRemoving(p); }}>O'chirish</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {removing && (
        <Dialog title={`${removing.code} o'chirilsinmi?`} onClose={busy ? undefined : () => setRemoving(null)} actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setRemoving(null)}>Bekor qilish</Button><Button size="sm" loading={busy} className="bg-red-solid text-on-pen hover:bg-red-solid/90" onClick={() => run(() => api('DELETE', `/api/admin/promo-codes/${removing.id}`), "Promokod o'chirildi.")}>O'chirish</Button></>}>
          <p>Qaytarib bo'lmaydi. Vaqtincha kerak bo'lmasa, "To'xtatish" yetadi.</p>
          <p role="alert" className="font-semibold text-red">{error}</p>
        </Dialog>
      )}
      {form && (
        <Dialog title="Yangi promokod" onClose={busy ? undefined : () => setForm(null)} actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setForm(null)}>Bekor qilish</Button><Button size="sm" loading={busy} disabled={form.code.trim().length < 3 || !(Number(form.value) > 0) || !/^\d+$/.test(form.expiresDays)} onClick={create}>Yaratish</Button></>}>
          <div className="space-y-4">
            <label className="block font-semibold text-ink">Kod<input value={form.code} maxLength={32} placeholder="TALABA2026" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className={cn(field, 'mt-1.5 font-mono')} /></label>
            <div className="grid grid-cols-2 items-end gap-3">
              <label className="block font-semibold text-ink">Turi<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={cn(field, 'mt-1.5')}><option value="percent">Foiz</option><option value="fixed">So'm</option><option value="free_days">Bepul kun</option></select></label>
              <label className="block font-semibold text-ink">Qiymati<input type="number" min={1} inputMode="numeric" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
              <label className="block font-semibold text-ink">Tarif<select value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })} className={cn(field, 'mt-1.5')}><option value="">{form.type === 'free_days' ? 'Start' : 'Hammasi'}</option>{['start', 'pro', 'master'].filter((p) => form.type !== 'free_days' || p !== 'start').map((p) => <option key={p} value={p}>{PLAN_NAMES[p]}</option>)}</select></label>
              <label className="block font-semibold text-ink">Necha kun amal qiladi <span className="font-normal text-ink-3">(0: muddatsiz)</span><input type="number" min={0} max={3650} inputMode="numeric" value={form.expiresDays} onChange={(e) => setForm({ ...form, expiresDays: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
            </div>
            <label className="block font-semibold text-ink">Necha marta ishlatiladi <span className="font-normal text-ink-3">(0: chegarasiz)</span><input type="number" min={0} inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
            <p role="alert" className="font-semibold text-red">{error}</p>
          </div>
        </Dialog>
      )}
    </div>
  );
}
