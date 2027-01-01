import { useEffect, useState, type FormEvent } from 'react';
import { GATE_WHEN, type GateWhen } from '../../../shared/gate';
import { examDayText, tashkentDay } from '../../../shared/tashkent';
import { useApi } from '../../lib/api';
import { useAppConfig } from '../../lib/app-config';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { field } from '../ui/field';
import { Panel, Status } from './shared';

interface Channel { id: string; title: string; url: string; kind: 'channel' | 'group'; enabled: boolean; endsOn: string | null; over: boolean; problem: 'admin' | 'telegram' | null; joined: number }
/** GET /api/admin/gate */
interface Gate { enabled: boolean; when: GateWhen; max: number; hasBot: boolean; channels: Channel[]; report: { days: number; viewed: number; passed: number; left: number } }
interface Found { title: string; url: string; kind: Channel['kind'] }

const KIND = { channel: 'Kanal', group: 'Guruh' };
const WHEN_NOTE: Record<GateWhen, string> = {
  second: 'Birinchi fayl, imtihon va natija erkin. Keyingi fayl uchun obuna kerak.',
  first: "Fayl yuborilishi bilan so'raladi.",
  start: "Botda /start dan keyin, saytda yangi test tuzishda so'raladi.",
};
const label = 'block font-semibold text-ink';
const stateOf = (c: Channel): Parameters<typeof Status>[0]['of'] =>
  !c.enabled ? ["O'chiq", 'plain'] : c.over ? ['Muddati tugagan', 'plain'] : c.problem ? ['Tekshirilmayapti', 'bad'] : ['Yoqilgan', 'good'];

/** Admin: majburiy obuna. Kanal faqat bot u yerda admin bo'lsa saqlanadi: aks holda Telegram a'zolikni aytmaydi. */
export default function GatePanel() {
  const api = useApi();
  const toast = useToast();
  const bot = useAppConfig()?.telegramBotUsername;
  const [gate, setGate] = useState<Gate | null>(null);
  const [error, setError] = useState('');
  /** Hozir bajarilayotgan amal: o'sha tugma aylanadi, qolganlari kutadi */
  const [busy, setBusy] = useState('');
  const [chat, setChat] = useState('');
  const [link, setLink] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState('');
  const [removing, setRemoving] = useState('');

  const load = () => {
    setError('');
    api('GET', '/api/admin/gate').then(setGate).catch((e) => setError(e.message));
  };
  // Faqat ochilganda: yozib turgan matn token yangilanganda yo'qolmasin
  useEffect(load, []);

  if (error) return <p role="alert" className="flex flex-wrap items-center gap-3 font-semibold text-red">{error}<Button size="sm" variant="outline" onClick={load}>Qayta urinish</Button></p>;
  if (!gate) return <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p>;

  const why = (e: any): string => e.data?.details?.[0]?.message || e.message;
  const change = async (id: string, method: string, url: string, body?: unknown, done?: string) => {
    setBusy(id);
    try {
      setGate(await api(method, `/api/admin/gate${url}`, body));
      if (done) toast.success(done);
      return true;
    } catch (e) { toast.error(why(e)); return false; } finally { setBusy(''); }
  };
  const path = (c: Channel) => `/channels/${encodeURIComponent(c.id)}`;
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setFound(null); setProblem(''); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('add');
    setProblem('');
    const body = { chat, link: link || undefined };
    try {
      if (!found) setFound((await api('POST', '/api/admin/gate/check', body)).chat);
      else {
        setGate(await api('POST', '/api/admin/gate/channels', { ...body, endsOn: endsOn || undefined }));
        toast.success(`Qo'shildi: ${found.title}.`);
        setChat(''); setLink(''); setEndsOn(''); setFound(null);
      }
    } catch (err) { setFound(null); setProblem(why(err)); }
    setBusy('');
  };

  const asked = gate.channels.some((c) => c.enabled && !c.over);
  const { report } = gate;
  return (
    <div className="max-w-3xl space-y-5">
      <Panel id="obuna" title="Majburiy obuna" note="Yoqilsa, odam yangi fayl yuborishdan oldin kanalga a'zo bo'ladi. Test yechish, natija, guruh xonasi, to'lov va promokod to'silmaydi. Pullik tarifdagilar va adminlardan so'ralmaydi.">
        <label className="mt-5 flex min-h-11 w-fit cursor-pointer items-center gap-3 font-bold text-ink">
          <input type="checkbox" checked={gate.enabled} disabled={Boolean(busy)} onChange={(e) => change('on', 'PUT', '', { enabled: e.target.checked }, e.target.checked ? 'Majburiy obuna yoqildi.' : "Majburiy obuna o'chirildi.")} className="size-5 shrink-0 accent-pen" />Majburiy obuna yoqilgan
        </label>
        {gate.enabled && !asked && <p className="mt-1 font-semibold text-red">Ro'yxatda yoqilgan kanal yo'q, shuning uchun hozir hech kimdan so'ralmaydi.</p>}
        {!gate.hasBot && <p className="mt-1 font-semibold text-red">Bot ulanmagan, a'zolikni tekshirib bo'lmaydi.</p>}
        <fieldset className="mt-4" disabled={Boolean(busy)}>
          <legend className={label}>Qachon so'ralsin</legend>
          <div className="mt-1.5 space-y-1">
            {(Object.keys(GATE_WHEN) as GateWhen[]).map((w) => (
              <label key={w} className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
                <input type="radio" name="gate-when" checked={gate.when === w} onChange={() => change('when', 'PUT', '', { when: w }, 'Saqlandi.')} className="mt-0.5 size-5 shrink-0 accent-pen" />
                <span><b className="text-ink">{GATE_WHEN[w]}</b><span className="block text-[15px] text-ink-2">{WHEN_NOTE[w]}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      </Panel>

      <Panel id="obuna-kanallar" title="Kanal va guruhlar" note={`${gate.max} tagacha. Har biriga bot admin qilib qo'shiladi.`}>
        {!gate.channels.length && <p className="mt-4 text-ink-3">Hali kanal qo'shilmagan.</p>}
        <ul className="mt-2 divide-y divide-line">
          {gate.channels.map((c) => (
            <li key={c.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 min-w-0 items-center font-bold break-words text-link underline underline-offset-3">{c.title}</a>
                <Status of={stateOf(c)} />
              </div>
              <p className="text-[15px] text-ink-2">{KIND[c.kind]}, shu orqali qo'shilgan: <b className="font-mono text-ink">{c.joined}</b> kishi</p>
              {c.problem && <p className="mt-1 text-[15px] font-semibold text-red">{c.problem === 'admin' ? `Bot bu yerda admin emas yoki kanal topilmadi. @${bot ?? 'bot'} ni admin qilib qo'shing va tekshiring.` : "Telegram javob bermadi."} Ungacha odamlar a'zo bo'lmasdan o'tadi.</p>}
              <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2">
                <label className="grid gap-1 text-[15px] text-ink-2">Tugash sanasi
                  {/* Yil bittalab yozilayotganda yarim sana saqlanmasin: maydondan chiqqanda yuboriladi */}
                  <input type="date" key={c.endsOn} min={tashkentDay()} defaultValue={c.endsOn ?? ''} onBlur={(e) => { if (e.target.value !== (c.endsOn ?? '')) change(`${c.id}:date`, 'PATCH', path(c), { endsOn: e.target.value || null }, 'Sana saqlandi.'); }} className={cn(field, 'min-h-11 w-44 py-1.5')} />
                </label>
                <Button size="sm" variant="outline" loading={busy === `${c.id}:check`} disabled={Boolean(busy)} onClick={() => change(`${c.id}:check`, 'POST', `${path(c)}/check`, {}, "Bot admin, kanal ishlayapti.")}>Tekshirish</Button>
                <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => change(`${c.id}:on`, 'PATCH', path(c), { enabled: !c.enabled })}>{c.enabled ? "O'chirish" : 'Yoqish'}</Button>
                {removing === c.id
                  ? <><Button size="sm" variant="dark" disabled={Boolean(busy)} onClick={() => change(`${c.id}:del`, 'DELETE', path(c), undefined, 'Olib tashlandi.').then(() => setRemoving(''))}>Ha, olib tashlansin</Button><Button size="sm" variant="quiet" onClick={() => setRemoving('')}>Yo'q</Button></>
                  : <Button size="sm" variant="quiet" disabled={Boolean(busy)} onClick={() => setRemoving(c.id)}>Olib tashlash</Button>}
              </div>
            </li>
          ))}
        </ul>

        {gate.channels.length < gate.max && (
          <form className="mt-2 space-y-4 border-t border-line pt-5" onSubmit={submit}>
            <ol className="list-decimal space-y-1 pl-5 text-[15px] text-ink-2">
              <li>Kanal sozlamalarida «Administratorlar» bo'limini oching va {bot ? <b className="text-ink">@{bot}</b> : 'botni'} admin qilib qo'shing. Qaysi huquqlari yoqilgani farq qilmaydi.</li>
              <li>Kanal nomini yozib, «Tekshirish» ni bosing.</li>
            </ol>
            <label className={label}>Kanal yoki guruh
              <input className={cn(field, 'mt-1.5')} required maxLength={200} autoComplete="off" autoCapitalize="none" placeholder="@kanal" value={chat} onChange={(e) => edit(setChat)(e.target.value)} />
              <span className="mt-1 block text-[15px] font-normal text-ink-2">Xususiy bo'lsa, -100 bilan boshlanadigan raqami yoki undagi biror postning havolasi (t.me/c/…).</span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={label}>Taklif havolasi <span className="font-normal text-ink-3">(xususiy uchun)</span>
                <input className={cn(field, 'mt-1.5')} maxLength={200} autoComplete="off" autoCapitalize="none" placeholder="https://t.me/+…" value={link} onChange={(e) => edit(setLink)(e.target.value)} />
              </label>
              <label className={label}>Tugash sanasi <span className="font-normal text-ink-3">(shart emas)</span>
                <input type="date" min={tashkentDay()} className={cn(field, 'mt-1.5')} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </label>
            </div>
            {found && <p role="status" className="rounded-xl border border-green-line/50 bg-green-soft px-4 py-3 text-ink"><b>{found.title}</b>, {KIND[found.kind].toLowerCase()}. Bot u yerda admin.{endsOn && ` ${examDayText(endsOn)} kuni oxirigacha so'raladi.`} <a href={found.url} target="_blank" rel="noreferrer" className="inline-block max-w-full font-bold break-words text-link underline">{found.url.replace('https://', '')}</a></p>}
            {problem && <p role="alert" className="font-semibold text-red">{problem}</p>}
            <Button type="submit" size="sm" variant={found ? 'primary' : 'outline'} loading={busy === 'add'} disabled={Boolean(busy)}>{found ? 'Saqlash' : 'Tekshirish'}</Button>
          </form>
        )}
      </Panel>

      <Panel id="obuna-hisob" title={`Oxirgi ${report.days} kun`}>
        <dl className="mt-3 grid grid-cols-3 gap-3">
          {([["So'rovni ko'rdi", report.viewed], ["A'zo bo'lib o'tdi", report.passed], ['Ketdi', report.left]] as const).map(([name, n]) => (
            <div key={name}><dt className="text-[15px] leading-tight text-ink-2">{name}</dt><dd className="mt-1 font-mono text-2xl font-bold text-ink">{n}</dd></div>
          ))}
        </dl>
        <p className="mt-3 text-[15px] text-ink-3">Ketdi: bir kun ichida a'zo bo'lmaganlar. Bot ham, sayt ham hisobda.</p>
      </Panel>
    </div>
  );
}
