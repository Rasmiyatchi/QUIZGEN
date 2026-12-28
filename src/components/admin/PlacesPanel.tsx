import { useEffect, useMemo, useState } from 'react';
import { useApi } from '../../lib/api';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { plain } from '../ui/Suggest';
import { Filters, SearchBox, Status } from './shared';

type Kind = 'universities' | 'subjects';
interface Place { slug: string; name: string; short?: string | null; aliases?: string | null; is_active: number; seeded?: number; tests: number }
type Form = { slug: string | null; name: string; short: string; aliases: string };
const SHOWN = 30;

/** Admin: test qo'shayotganda tanlanadigan OTMlar va odamlar yozgan fanlar. Yashirilgani tanlanmaydi va bo'lim sahifasi yopiladi. */
export default function PlacesPanel({ version }: { version: number }) {
  const api = useApi();
  const toast = useToast();
  const [data, setData] = useState<Record<Kind, Place[]> | null>(null);
  const [failed, setFailed] = useState('');
  const [kind, setKind] = useState<Kind>('universities');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api('GET', '/api/admin/places').then((d) => { setData(d); setFailed(''); }).catch((e) => setFailed(e.message));
  useEffect(() => { load(); }, [version]);

  const rows = useMemo(() => (data?.[kind] ?? []).filter((p) => plain([p.name, p.short, p.aliases].filter(Boolean).join(' ')).includes(plain(q))), [data, kind, q]);
  const isUniversity = kind === 'universities';
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try { await work(); toast.success(done); setForm(null); await load(); } catch (e: any) { if (form) setError(e.data?.details?.[0]?.message || e.message); else toast.error(e.message); }
    setBusy(false);
  };
  const save = () => {
    if (form!.name.trim().length < 2) return setError('Nomini yozing.');
    const body = { name: form!.name.trim(), ...(isUniversity && { short: form!.short.trim() || null, aliases: form!.aliases.trim() || null }) };
    return run(() => (form!.slug ? api('PATCH', `/api/admin/${kind}/${form!.slug}`, body) : api('POST', '/api/admin/universities', body)), form!.slug ? 'Saqlandi.' : "OTM qo'shildi.");
  };
  const toggle = (p: Place) => run(() => api('PATCH', `/api/admin/${kind}/${p.slug}`, { isActive: !p.is_active }), p.is_active ? 'Yashirildi.' : "Ro'yxatga qaytarildi.");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters label="Ro'yxat" value={kind} onChange={(k) => { setKind(k); setAll(false); }} options={[['universities', 'OTMlar', data?.universities.length], ['subjects', 'Fanlar', data?.subjects.length]]} />
        <SearchBox label="Nomi bo'yicha qidirish" placeholder="Nomi" onSearch={setQ} />
        {isUniversity && <Button size="sm" onClick={() => { setError(''); setForm({ slug: null, name: '', short: '', aliases: '' }); }}>OTM qo'shish</Button>}
      </div>
      <div className="rounded-card border border-line bg-paper">
        {failed ? <p role="alert" className="flex flex-wrap items-center gap-3 p-4 font-semibold text-red">{failed}<Button size="sm" variant="outline" onClick={load}>Qayta urinish</Button></p>
          : !data ? <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p>
          : !rows.length ? <p className="p-6 text-center text-ink-3">{q ? 'Topilmadi.' : 'Hali hech kim testiga fan yozmagan.'}</p> : (
            <ul className="divide-y divide-line">
              {(all ? rows : rows.slice(0, SHOWN)).map((p) => (
                <li key={p.slug} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <div className="min-w-0 flex-[1_1_280px]">
                    <b className="break-words text-ink">{p.name}</b>
                    <p className="text-sm break-words text-ink-3">{[p.short, p.aliases, `manzili: ${p.slug}`].filter(Boolean).join(', ')}</p>
                  </div>
                  <span className="text-[15px] text-ink-2">{p.tests} ta ochiq test</span>
                  {!p.is_active && <Status of={['Yashirilgan', 'bad']} />}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(''); setForm({ slug: p.slug, name: p.name, short: p.short ?? '', aliases: p.aliases ?? '' }); }}>O'zgartirish</Button>
                    <Button size="sm" variant="quiet" disabled={busy} onClick={() => toggle(p)}>{p.is_active ? 'Yashirish' : "Ko'rsatish"}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        {rows.length > SHOWN && !all && <div className="border-t border-line p-3 text-center"><Button size="sm" variant="outline" onClick={() => setAll(true)}>Hammasini ko'rsatish, {rows.length} ta</Button></div>}
      </div>

      {form && (
        <Dialog title={form.slug ? "Nomini o'zgartirish" : "Yangi OTM"} onClose={busy ? undefined : () => setForm(null)} actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setForm(null)}>Bekor qilish</Button><Button size="sm" loading={busy} onClick={save}>Saqlash</Button></>}>
          <div className="space-y-4">
            <label className="block font-semibold text-ink">{isUniversity ? "To'liq nomi" : 'Fan nomi'}<input value={form.name} maxLength={isUniversity ? 200 : 60} onChange={(e) => setForm({ ...form, name: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
            {isUniversity && (
              <>
                <label className="block font-semibold text-ink">Qisqa nomi <span className="font-normal text-ink-2">(bo'lsa)</span><input value={form.short} maxLength={30} placeholder="Masalan: TATU" onChange={(e) => setForm({ ...form, short: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
                <label className="block font-semibold text-ink">Eski yoki boshqa nomlari <span className="font-normal text-ink-2">(qidiruvda topiladi)</span><input value={form.aliases} maxLength={200} onChange={(e) => setForm({ ...form, aliases: e.target.value })} className={cn(field, 'mt-1.5')} /></label>
              </>
            )}
            {form.slug && <p className="text-[15px]">Sahifa manzili o'zgarmaydi: eski havolalar ishlayveradi.</p>}
            <p role="alert" className="font-semibold text-red">{error}</p>
          </div>
        </Dialog>
      )}
    </div>
  );
}
