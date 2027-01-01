import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cleanPromo, DAYS_LATER, daysQuestion, onlyFor, promoFromText, promoPath, type PromoOffer } from '../../shared/promo';
import { useAuth } from '../contexts/AuthContext';
import { useApi } from '../lib/api';
import { loginPath } from '../lib/return-to';
import { cn } from '../lib/utils';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { field } from './ui/field';

type Valid = Extract<PromoOffer, { valid: true }>;

/** Mehmon kirguncha kod shu yerda ham turadi: u boshqa sahifadan kirsa ham yo'qolmaydi */
const KEY = 'quizgen_promo';
const saved = {
  get: () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } },
  set: (code: string) => { try { if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch { /* maxfiy rejim: kod manzilda qoladi */ } },
};

/**
 * v6/F9.1 — Promokod holati. Kod manzilda turadi (/pricing?promo=KOD): sahifa yangilansa ham, kirib qaytilsa ham saqlanadi.
 * Nima berishini va summani server aytadi. Havola ochilishining o'zi kodni sarflamaydi.
 */
export function usePromo() {
  const { user, loading, refreshSubscription } = useAuth();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const code = cleanPromo(params.get('promo'));
  const [offer, setOffer] = useState<Valid | null>(null);
  const [error, setError] = useState('');
  /** Xato chiqqan kod: maydonda turadi, odam harfini tuzatadi */
  const [tried, setTried] = useState('');
  const [busy, setBusy] = useState(false);
  /** Bepul kun oynasi ochiq */
  const [asking, setAsking] = useState(false);
  /** Kod havoladan kelgan: qatori sahifa boshida turadi, telefonda chegirma birinchi ekranda ko'rinsin */
  const [fromLink, setFromLink] = useState(false);
  /** Qaysi kod kim uchun tekshirilgan: kirgandan keyin o'sha kod qayta so'raladi */
  const checked = useRef('');
  /** Javob kelguncha odam boshqa sahifaga o'tgan bo'lsa, manzil o'zgartirilmaydi: aks holda u shu yerga qaytib qolardi */
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const put = (next: string) => {
    saved.set(user ? '' : next);
    if (here.current) setParams((p) => { const q = new URLSearchParams(p); if (next) q.set('promo', next); else q.delete('promo'); return q; }, { replace: true });
  };
  /** ask: bepul kun oynasi o'zi ochiladi. Mehmon "Hozir emas" degan bo'lsa, har kirganida qayta chiqmaydi */
  const apply = async (text: string, ask = true) => {
    const wanted = promoFromText(text);
    if (!wanted) return;
    checked.current = `${user?.uid}:${wanted}`;
    setTried(wanted);
    setBusy(true);
    setError('');
    try {
      const o: PromoOffer = await api('POST', '/api/promos/validate', { code: wanted.slice(0, 40) });
      if (o.valid === false) { setOffer(null); setError(o.message); put(''); } else { setOffer(o); setAsking(ask && o.kind === 'days'); put(o.code); }
    } catch (e: any) {
      // Internet uzildi yoki urinish ko'p: kod manzilda qoladi
      setOffer(null);
      setError(e.message);
    }
    setBusy(false);
  };
  useEffect(() => {
    const next = code || saved.get();
    if (!loading && next && checked.current !== `${user?.uid}:${next}`) { setFromLink(true); apply(next, Boolean(user || code)); }
  }, [loading, user?.uid, code]);

  return {
    offer, error, tried, busy, fromLink, asking, setAsking, apply,
    /** Kod bor, lekin javobi hali kelmagan */
    pending: loading || busy || Boolean(code && !offer && !error),
    priceOf: (planId: string): number | undefined => (offer?.kind === 'discount' ? offer.prices[planId as 'pro'] : undefined),
    clear: () => { setOffer(null); setError(''); setAsking(false); setFromLink(false); put(''); },
    /** Bepul kunni ochadi. Taklif oynada natija ko'rinib turguncha qoladi */
    redeem: async (): Promise<string> => {
      const r = await api('POST', '/api/promos/redeem', { code: offer!.code });
      put('');
      await refreshSubscription();
      return r.message;
    },
  };
}
export type Promo = ReturnType<typeof usePromo>;

/** "Promokodim bor" qatori: bosilsa maydon ochiladi, kod qabul qilinsa nima berishi yoziladi */
export function PromoField({ promo, planId, disabled, className }: { promo: Promo; planId: string; disabled?: boolean; className?: string }) {
  const { offer, error, busy } = promo;
  const [open, setOpen] = useState(false);
  const [typed, setText] = useState<string | null>(null);
  const text = typed ?? promo.tried;
  if (offer) {
    const off = offer.kind === 'discount' && offer.prices[planId as 'pro'] === undefined;
    return (
      <div role="status" className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border-[1.5px] px-4 py-2', off ? 'border-line bg-paper text-ink-3' : 'border-green-line bg-green-soft text-ink', className)}>
        <p className="min-w-0 py-1"><b className={cn('font-mono break-all', off && 'line-through')}>{offer.code}</b>: {off ? onlyFor(offer as Extract<Valid, { kind: 'discount' }>) : offer.kind === 'days' ? `${offer.planName} tarifi ${offer.days} kunga` : offer.text}</p>
        <div className="-mx-2 flex flex-wrap">
          {offer.kind === 'days' && <Button size="sm" variant="quiet" className="px-2" disabled={disabled} onClick={() => promo.setAsking(true)}>Ochish</Button>}
          <Button size="sm" variant="quiet" className="px-2" disabled={disabled} onClick={() => { setOpen(false); setText(''); promo.clear(); }}>Olib tashlash</Button>
        </div>
      </div>
    );
  }
  if (!open && !error) return <Button size="sm" variant="quiet" className={cn('-ml-4', className)} disabled={disabled} loading={busy} onClick={() => setOpen(true)}>Promokodim bor</Button>;
  return (
    <form className={className} onSubmit={(e) => { e.preventDefault(); setOpen(true); promo.apply(text); }}>
      <label className="block font-semibold text-ink">Promokod
        <span className="mt-1.5 flex gap-2.5">
          <input value={text} autoFocus={open} maxLength={120} autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={disabled} aria-invalid={error ? true : undefined} onChange={(e) => setText(e.target.value)} className={cn(field, 'min-w-0 flex-1 font-mono uppercase')} />
          <Button type="submit" variant="outline" size="sm" loading={busy} disabled={disabled || !text.trim()}>Qo'llash</Button>
        </span>
      </label>
      <p role="alert" className={cn('font-semibold text-red', error && 'mt-2')}>{error}</p>
    </form>
  );
}

/** Bepul kun: avval so'raladi, keyin ochiladi. Mehmon avval kiradi */
export function PromoDaysDialog({ promo }: { promo: Promo }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const { offer } = promo;
  if (offer?.kind !== 'days') return null;

  if (done) return <Dialog title={`${offer.planName} tarifi`} onClose={promo.clear} actions={<><Button variant="outline" size="sm" onClick={promo.clear}>Yopish</Button><Button size="sm" to="/">Kabinetga o'tish</Button></>}><p role="status">{done}</p></Dialog>;
  const open = async () => {
    setBusy(true);
    setError('');
    try { setDone(await promo.redeem()); } catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  const close = () => promo.setAsking(false);
  return (
    <Dialog
      title={`Promokod ${offer.code}`}
      onClose={busy ? undefined : close}
      actions={<>
        <Button variant="outline" size="sm" disabled={busy} onClick={close}>Hozir emas</Button>
        {user ? <Button size="sm" loading={busy} onClick={open}>Ha, ochish</Button> : <Button size="sm" onClick={() => navigate(loginPath(promoPath(offer.code)))}>Telegram orqali kirish</Button>}
      </>}
    >
      <p>{user ? daysQuestion(offer) : `${offer.planName} tarifi ${offer.days} kunga ochiladi. Tarif hisobingizga yozilishi uchun avval kiring, kod saqlanib turadi.`}</p>
      {offer.later && <p className="mt-2">{DAYS_LATER}</p>}
      <p role="alert" className={cn('font-semibold text-red', error && 'mt-3')}>{error}</p>
    </Dialog>
  );
}
