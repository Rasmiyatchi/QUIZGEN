import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cardLooksRight, cardText } from '../../../shared/card';
import { useApi } from '../../lib/api';
import { som } from '../../lib/plans';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { Panel, Status } from './shared';

interface Card { number: string; holder: string; bank: string; enabled: boolean }
/** GET /api/admin/payment-settings */
interface Settings {
  card: Card & { source: 'panel' | 'env' | null };
  stars: { enabled: boolean; botConnected: boolean; plans: { id: string; name: string; priceSom: number; starsPrice: number | null; isActive: boolean }[] };
  others: { click: boolean; payme: boolean };
}

const cardOf = ({ card: { number, holder, bank, enabled } }: Settings): Card => ({ number, holder, bank, enabled });
const starsOf = ({ stars }: Settings) => ({ enabled: stars.enabled, prices: Object.fromEntries(stars.plans.map((p) => [p.id, p.starsPrice ? String(p.starsPrice) : ''])) as Record<string, string> });

/** Admin: pul qaysi kartaga tushadi, Telegram Stars narxlari. Saqlangan zahoti sayt, bot va Mini App'da kuchga kiradi. */
export default function PaymentsPanel() {
  const api = useApi();
  const toast = useToast();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [card, setCard] = useState<Card>({ number: '', holder: '', bank: '', enabled: false });
  const [stars, setStars] = useState<{ enabled: boolean; prices: Record<string, string> }>({ enabled: false, prices: {} });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<'card' | 'stars' | null>(null);

  const load = () => {
    setError('');
    api<Settings>('GET', '/api/admin/payment-settings').then((s) => { setSaved(s); setCard(cardOf(s)); setStars(starsOf(s)); }).catch((e) => setError(e.message));
  };
  // Faqat ochilganda: yozib turgan raqam token yangilanganda yo'qolmasin
  useEffect(load, []);

  const send = async (kind: 'card' | 'stars', body: unknown, done: string) => {
    setBusy(kind);
    try {
      const s = await api<Settings>('PUT', `/api/admin/payment-settings/${kind}`, body);
      setSaved(s);
      // Ikkinchi bo'limda hali saqlanmagan o'zgarish bo'lsa, u joyida qoladi
      if (kind === 'card') setCard(cardOf(s)); else setStars(starsOf(s));
      toast.success(done);
      setAsking(false);
    } catch (e: any) {
      toast.error(e.data?.details?.[0]?.message || e.message);
    }
    setBusy(null);
  };

  if (error) return <p role="alert" className="flex flex-wrap items-center gap-3 font-semibold text-red">{error}<Button size="sm" variant="outline" onClick={load}>Qayta urinish</Button></p>;
  if (!saved) return <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p>;

  const digits = card.number.replace(/\D/g, '');
  const ready = digits.length === 16 && card.holder.trim().length >= 3;
  const saveCard = () => send('card', card, card.enabled ? 'Karta saqlandi. Xaridorlar endi shu kartani ko\'radi.' : "Karta orqali to'lov o'chirildi.");
  const prices = Object.fromEntries(saved.stars.plans.map((p) => [p.id, stars.prices[p.id] ? Number(stars.prices[p.id]) : null]));
  const badPrice = Object.values(prices).some((n) => n !== null && (!Number.isInteger(n) || n < 1));
  const selling = stars.enabled && Object.values(prices).some(Boolean);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel id="karta" title="Karta orqali to'lov" note="Xaridor shu kartaga pul o'tkazib, chek rasmini saytda yoki botda yuboradi. Tarif siz chekni tasdiqlaganingizdan keyin ochiladi.">
        <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); if (card.enabled) setAsking(true); else saveCard(); }}>
          <Switch label="Kartaga o'tkazish yoqilgan" checked={card.enabled} onChange={(enabled) => setCard({ ...card, enabled })} />
          <label className="block font-semibold text-ink">Karta raqami
            <input className={cn(field, 'mt-1.5 font-mono text-lg')} inputMode="numeric" autoComplete="off" placeholder="Kartadagi raqam" value={card.number} onChange={(e) => setCard({ ...card, number: cardText(e.target.value.replace(/\D/g, '').slice(0, 16)) })} />
          </label>
          <label className="block font-semibold text-ink">Karta egasi
            <input className={cn(field, 'mt-1.5')} autoComplete="off" maxLength={60} placeholder="Kartada yozilganidek" value={card.holder} onChange={(e) => setCard({ ...card, holder: e.target.value })} />
          </label>
          <label className="block font-semibold text-ink">Bank <span className="font-normal text-ink-3">(shart emas)</span>
            <input className={cn(field, 'mt-1.5')} autoComplete="off" maxLength={60} value={card.bank} onChange={(e) => setCard({ ...card, bank: e.target.value })} />
          </label>
          {digits.length === 16 && !cardLooksRight(digits) && <Warning>Raqamda xato borga o'xshaydi: nazorat raqami mos kelmadi. Kartadagi bilan solishtiring.</Warning>}
          {saved.card.source === 'env' && <p className="text-[15px] text-ink-3">Hozirgi qiymat serverning .env faylidan olingan. Shu yerda saqlasangiz, paneldagisi ishlaydi.</p>}
          <Button type="submit" size="sm" loading={busy === 'card' && !asking} disabled={card.enabled && !ready}>Kartani saqlash</Button>
        </form>
      </Panel>

      <Panel id="stars" title="Telegram Stars" note="Faqat Telegram ichida: bot va Mini App'da. Saytda ko'rinmaydi. Tarif to'lov o'tishi bilan o'zi ochiladi.">
        <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); send('stars', { enabled: stars.enabled, prices }, 'Stars sozlamalari saqlandi.'); }}>
          <Switch label="Stars bilan to'lov yoqilgan" checked={stars.enabled} onChange={(enabled) => setStars({ ...stars, enabled })} />
          {!saved.stars.botConnected && <Warning>Bot tokeni yo'q: Stars bot ulangandan keyin ishlaydi.</Warning>}
          <table className="w-full text-left">
            <thead className="text-sm text-ink-3"><tr><th scope="col" className="pb-2 font-bold">Tarif</th><th scope="col" className="pb-2 font-bold">Kartada</th><th scope="col" className="w-32 pb-2 font-bold">Stars</th></tr></thead>
            <tbody>
              {saved.stars.plans.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <th scope="row" className="py-2.5 pr-3 font-bold text-ink">{p.name}{!p.isActive && <span className="block text-sm font-normal text-ink-3">sotuvda emas</span>}</th>
                  <td className="py-2.5 pr-3 text-ink-2">{som(p.priceSom)}</td>
                  <td className="py-2.5"><input type="number" min={1} max={100000} step={1} inputMode="numeric" aria-label={`${p.name}, Stars narxi`} placeholder="sotilmaydi" value={stars.prices[p.id] ?? ''} onChange={(e) => setStars({ ...stars, prices: { ...stars.prices, [p.id]: e.target.value } })} className={cn(field, 'px-3 py-2 font-mono placeholder:font-sans placeholder:text-sm')} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[15px] text-ink-2">{selling ? "Narxi bo'sh tarif Stars bilan sotilmaydi." : stars.enabled ? 'Kamida bitta tarifga narx yozing: narxsiz tugma chiqmaydi.' : "O'chirilganda narxlar esda qoladi."}</p>
          <Button type="submit" size="sm" loading={busy === 'stars'} disabled={badPrice}>Stars'ni saqlash</Button>
        </form>
      </Panel>

      <Panel id="boshqa" title="Boshqa usullar" note="Shartnoma va maxfiy kalit talab qiladi, shuning uchun serverning .env faylida yoqiladi.">
        <ul className="mt-4 space-y-2.5">
          {([['Click', saved.others.click], ['Payme', saved.others.payme]] as const).map(([name, on]) => <li key={name} className="flex items-center justify-between gap-3"><b className="text-ink">{name}</b><Status of={on ? ['Yoqilgan', 'good'] : ['Sozlanmagan', 'plain']} /></li>)}
        </ul>
      </Panel>

      {asking && (
        <Dialog
          title="Karta raqami to'g'rimi?"
          onClose={busy ? undefined : () => setAsking(false)}
          actions={<><Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => setAsking(false)}>Tuzataman</Button><Button size="sm" loading={busy === 'card'} onClick={saveCard}>To'g'ri, saqlash</Button></>}
        >
          <p className="font-mono text-2xl font-bold text-ink">{card.number}</p>
          <p className="text-ink">{[card.holder.trim(), card.bank.trim()].filter(Boolean).join(', ')}</p>
          <p className="mt-3">Xaridorlar pulni shu kartaga o'tkazadi. Barcha adminlarga karta o'zgargani haqida botdan xabar boradi.</p>
          {!cardLooksRight(digits) && <Warning>Nazorat raqami mos kelmadi, bitta raqam xato yozilgan bo'lishi mumkin.</Warning>}
        </Dialog>
      )}
    </div>
  );
}

const Warning = ({ children }: { children: string }) => <p className="mt-3 flex gap-2.5 rounded-xl border border-marker bg-marker-soft p-3 text-[15px] font-semibold text-ink"><AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />{children}</p>;

const Switch = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold text-ink"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-pen" />{label}</label>
);
