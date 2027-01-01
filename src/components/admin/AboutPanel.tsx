import { useEffect, useState } from 'react';
import { ImagePlus, Plus, X } from 'lucide-react';
import { ABOUT_MAX, type AboutForm } from '../../../shared/about';
import { imageUrl } from '../../../shared/media';
import { useApi } from '../../lib/api';
import { pickImage, uploadImage } from '../../lib/image-upload';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { field } from '../ui/field';
import { Panel } from './shared';

const label = 'block font-semibold text-ink';
const Optional = () => <span className="font-normal text-ink-3">(shart emas)</span>;

/** Admin: loyiha muallifi haqidagi ma'lumot. Saqlangan zahoti bot, sayt va Mini App'da chiqadi, ko'rsatish o'chiq bo'lsa hech qayerda ko'rinmaydi. */
export default function AboutPanel() {
  const api = useApi();
  const toast = useToast();
  const [form, setForm] = useState<AboutForm | null>(null);
  const [error, setError] = useState('');
  /** Server qabul qilmagan maydon: xatosi formaning o'zida turadi */
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<'save' | 'photo' | null>(null);

  const load = () => {
    setError('');
    api('GET', '/api/admin/about').then((d) => setForm(d.about)).catch((e) => setError(e.message));
  };
  // Faqat ochilganda: yozib turgan matn token yangilanganda yo'qolmasin
  useEffect(load, []);

  if (error) return <p role="alert" className="flex flex-wrap items-center gap-3 font-semibold text-red">{error}<Button size="sm" variant="outline" onClick={load}>Qayta urinish</Button></p>;
  if (!form) return <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p>;

  const put = (next: Partial<AboutForm>) => setForm({ ...form, ...next });
  const putLink = (at: number, next: Partial<AboutForm['links'][number]>) => put({ links: form.links.map((l, i) => (i === at ? { ...l, ...next } : l)) });
  const addPhoto = () => pickImage(async (file) => {
    setBusy('photo');
    setProblem('');
    try {
      const { file: photo } = await uploadImage(api, file);
      // Yuklanguncha yozilgan matn joyida qoladi
      setForm((now) => now && { ...now, photo });
    } catch (e: any) { setProblem(e.message); }
    setBusy(null);
  });
  const save = async () => {
    setBusy('save');
    setProblem('');
    try {
      const { about } = await api('PUT', '/api/admin/about', form);
      setForm(about);
      toast.success(about.show ? "Saqlandi. Bot va saytda ko'rinadi." : "Saqlandi. Ko'rsatish o'chiq: hech kimga ko'rinmaydi.");
    } catch (e: any) { setProblem(e.data?.details?.[0]?.message || e.message); }
    setBusy(null);
  };

  return (
    <div className="max-w-3xl">
      <Panel id="loyiha" title="Loyiha haqida" note="Botda /muallif buyrug'i va Yordam ekranida, saytda Loyiha haqida va Aloqa sahifalarida chiqadi. Bo'sh maydon hech qayerda ko'rinmaydi.">
        <form className="mt-5 space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold text-ink"><input type="checkbox" checked={form.show} onChange={(e) => put({ show: e.target.checked })} className="size-5 shrink-0 accent-pen" />Ko'rsatish</label>
          <label className={label}>Ism
            <input className={cn(field, 'mt-1.5')} required minLength={2} maxLength={ABOUT_MAX.name} autoComplete="off" value={form.name} onChange={(e) => put({ name: e.target.value })} />
          </label>
          <label className={label}>Qisqa tanishtiruv
            <textarea className={cn(field, 'mt-1.5 min-h-32')} required maxLength={ABOUT_MAX.bio} value={form.bio} onChange={(e) => put({ bio: e.target.value })} />
            <span className="mt-1 block text-right font-mono text-sm font-normal text-ink-3">{form.bio.length} / {ABOUT_MAX.bio}</span>
          </label>

          <div>
            <p className={label}>Rasm <Optional /></p>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              {form.photo && <img src={imageUrl(form.photo)} alt="Tanlangan rasm" className="size-24 rounded-xl border border-line object-cover" />}
              <Button size="sm" variant="outline" loading={busy === 'photo'} onClick={addPhoto}><ImagePlus className="size-5" aria-hidden="true" />{form.photo ? 'Almashtirish' : 'Rasm tanlash'}</Button>
              {form.photo && <Button size="sm" variant="quiet" onClick={() => put({ photo: null })}>Olib tashlash</Button>}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <label className={label}>Telegram username <Optional />
              <input className={cn(field, 'mt-1.5')} maxLength={200} autoComplete="off" placeholder="@nom" value={form.telegram} onChange={(e) => put({ telegram: e.target.value })} />
            </label>
            <label className={label}>Kanal <Optional />
              <input className={cn(field, 'mt-1.5')} maxLength={200} autoComplete="off" placeholder="@kanal yoki t.me havolasi" value={form.channel} onChange={(e) => put({ channel: e.target.value })} />
            </label>
          </div>

          <fieldset>
            <legend className={label}>Instagram, pochta va boshqa havolalar <Optional /></legend>
            <p className="mt-1 text-[15px] text-ink-2">{ABOUT_MAX.links} tagacha. Havola https:// yoki t.me/ bilan boshlanadi, pochta oddiy yoziladi.</p>
            <ul className="mt-3 space-y-3">
              {form.links.map((l, i) => (
                <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <input aria-label={`${i + 1}-havola nomi`} required maxLength={ABOUT_MAX.label} placeholder="Nomi" value={l.label} onChange={(e) => putLink(i, { label: e.target.value })} className={field} />
                  <input aria-label={`${i + 1}-havola manzili`} required maxLength={ABOUT_MAX.url} autoComplete="off" autoCapitalize="none" placeholder="https://" value={l.url} onChange={(e) => putLink(i, { url: e.target.value })} className={cn(field, 'order-last col-span-2 sm:order-none sm:col-span-1')} />
                  <Button size="sm" variant="quiet" aria-label={`${i + 1}-havolani olib tashlash`} onClick={() => put({ links: form.links.filter((_, k) => k !== i) })}><X className="size-5" aria-hidden="true" /></Button>
                </li>
              ))}
            </ul>
            {form.links.length < ABOUT_MAX.links && <Button size="sm" variant="outline" className="mt-3" onClick={() => put({ links: [...form.links, { label: '', url: '' }] })}><Plus className="size-5" aria-hidden="true" />Havola qo'shish</Button>}
          </fieldset>

          {problem && <p role="alert" className="font-semibold text-red">{problem}</p>}
          <Button type="submit" size="sm" loading={busy === 'save'} disabled={busy === 'photo'}>Saqlash</Button>
        </form>
      </Panel>
    </div>
  );
}
