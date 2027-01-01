import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApi } from '../lib/api';
import { som, type PlanInfo } from '../lib/plans';
import { cn } from '../lib/utils';
import { isTma, openUrl, payInvoice, supports } from '../tma/sdk';
import { PromoField, type Promo } from './Promo';
import { useToast } from './Toast';
import { Button, buttonClass } from './ui/Button';
import { Dialog } from './ui/Dialog';

export interface PaymentConfig {
  click: boolean;
  payme: boolean;
  manual: boolean;
  /** Telegram Stars: tarif narxi, faqat yoqilgan va narxi qo'yilgan bo'lsa */
  stars?: Record<string, number> | null;
  demoEnabled: boolean;
  manualConfig: { cardNumber: string; cardHolder: string; bankName: string } | null;
}

type Method = 'stars' | 'click' | 'payme' | 'manual' | 'demo';
const METHODS: [Method, string, string][] = [
  ['stars', 'Telegram Stars', "To'lov shu yerning o'zida, ilovadan chiqmaysiz"],
  ['click', 'Click', 'Click ilovasi, Uzcard yoki Humo kartasi'],
  ['payme', 'Payme', 'Payme ilovasi orqali'],
  ['manual', "Karta raqamiga o'tkazish", "Pulni o'tkazib, chek rasmini yuklaysiz"],
  ['demo', "Sinov to'lovi", 'Pul yechilmaydi, faqat ishlab chiqish muhitida'],
];

/** Serverda sozlangan to'lov usullari. Stars oynasini faqat Telegram'ning o'zi ochadi, saytda ko'rinmaydi. */
export const paymentMethods = (config: PaymentConfig | null, planId?: string) => METHODS.filter(([m]) => {
  if (!config) return false;
  if (m === 'stars') return Boolean(config.stars && (!planId || config.stars[planId]) && supports('6.1'));
  return m === 'demo' ? config.demoEnabled : config[m];
});

/**
 * To'lov oynasi. Buyurtma "To'lash" bosilganda ochiladi. Tarifni server yoqadi:
 * Click va Payme'da to'lov tizimi xabari bilan, kartada administrator chekni tasdiqlagach.
 */
export default function PaymentDialog({ plan, config, promo, onClose, onPaid, onOpened }: { plan: PlanInfo; config: PaymentConfig; promo: Promo; onClose: () => void; onPaid: () => void; /** Tasdiq to'lov tizimidan kelishi kutiladi. browser: Mini App'da to'lov sahifasi brauzerda ochildi */ onOpened: (orderId: string, browser: boolean) => void }) {
  const api = useApi();
  const toast = useToast();
  const { refreshSubscription } = useAuth();
  const reduced = promo.priceOf(plan.id);
  /** Chegirma shu tarifga tegishli bo'lsagina buyurtmaga yoziladi */
  const promoCode = reduced === undefined ? undefined : promo.offer!.code;
  const all = paymentMethods(config, plan.id);
  // Stars narxi alohida maydonda, chegirma unga qo'llanmaydi: promokod bilan taklif qilinmaydi
  const methods = all.filter(([m]) => m !== 'stars' || !promoCode);
  const [chosen, setMethod] = useState<Method | undefined>();
  const method = methods.some(([m]) => m === chosen) ? chosen : methods[0]?.[0];
  const [proof, setProof] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'paid' | 'review' | null>(null);
  /** Chek yuklanmay qolsa, keyingi urinish yangi buyurtma ochmaydi */
  const [order, setOrder] = useState<{ id: string; method: Method; promoCode?: string; amount: number } | null>(null);
  const ready = order?.method === method && order.promoCode === promoCode ? order : null;
  /** Kartaga chegirmali summa o'tkaziladi: avval buyurtma ochilib, narx band qilinadi, keyin karta raqami chiqadi */
  const mustOpen = method === 'manual' && Boolean(promoCode) && !ready;
  const price = ready?.amount ?? reduced ?? plan.price;
  useEffect(() => setError(''), [method, proof]);

  const copy = async (number: string) => {
    try { await navigator.clipboard.writeText(number.replace(/\s/g, '')); toast.success('Karta raqami nusxalandi.'); } catch { toast.info(number); }
  };

  const pay = async () => {
    if (!method) return;
    if (method === 'manual' && !proof && !mustOpen) { setError("Chek rasmini tanlang."); return; }
    setBusy(true);
    setError('');
    try {
      let id = ready?.id;
      if (!id) {
        const d = await api('POST', '/api/subscriptions/order', { plan: plan.id, paymentMethod: method, promoCode });
        id = d.order.id as string;
        setOrder({ id, method, promoCode, amount: d.order.amount });
      }
      if (mustOpen) { /* karta raqami endi ko'rinadi */ } else if (method === 'manual') {
        const form = new FormData();
        form.append('proof', proof!);
        await api('POST', `/api/orders/${id}/proof`, form);
        setDone('review');
        onPaid();
      } else if (method === 'demo') {
        await api('POST', '/api/subscriptions/pay-demo', { orderId: id });
        await refreshSubscription();
        setDone('paid');
        onPaid();
      } else if (method === 'stars') {
        const d = await api('POST', '/api/payments/checkout/stars', { orderId: id });
        const status = await payInvoice(d.redirectUrl);
        // Tarifni oyna javobi emas, Telegram'ning serverga yuborgan xabari ochadi
        if (status === 'paid' || status === 'pending') return onOpened(id, false);
        if (status !== 'cancelled') setError("To'lov o'tmadi, Stars yechilmadi. Qayta urinib ko'ring.");
      } else {
        const d = await api('POST', `/api/payments/checkout/${method}`, { orderId: id });
        // Click va Payme Telegram oynasi ichida ishlamaydi: tashqi brauzerda to'lanadi, ilova ochiq qoladi
        if (isTma()) { openUrl(d.redirectUrl); return onOpened(id, true); }
        window.location.href = d.redirectUrl;
        return; // sahifa almashguncha tugma band turadi
      }
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  };

  if (done) {
    return (
      <Dialog title={done === 'paid' ? "To'lov qabul qilindi" : 'Chek yuborildi'} onClose={onClose} actions={done === 'paid' ? <Button size="sm" to="/">Kabinetga o'tish</Button> : <Button size="sm" onClick={onClose}>Yopish</Button>}>
        {done === 'paid'
          ? `${plan.name} tarifi ochildi.`
          : "Administrator chekni tekshirgach, tarif ochiladi. Bot sizga Telegram'da yozadi."}
      </Dialog>
    );
  }

  const card = config.manualConfig;
  return (
    <Dialog
      title={`${plan.name}, ${plan.durationDays} kun`}
      onClose={busy ? undefined : onClose}
      actions={<>
        <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>{method ? 'Bekor qilish' : 'Yopish'}</Button>
        {method && <Button size="sm" loading={busy} onClick={pay}>{mustOpen ? 'Davom etish' : method === 'manual' ? 'Chekni yuborish' : "To'lash"}</Button>}
      </>}
    >
      <p className="font-mono text-[26px] font-bold text-ink [word-spacing:-0.28em]">{price < plan.price && <s className="mr-3 text-lg font-normal text-ink-3"><span className="sr-only">Eski narx </span>{som(plan.price)}</s>}{method === 'stars' ? `${config.stars![plan.id]} Stars` : som(price)}</p>
      <PromoField promo={promo} planId={plan.id} disabled={busy} className="mt-3" />
      {methods.length < all.length && <p className="mt-2 text-[15px]">Promokod Stars to'loviga qo'llanmaydi.</p>}
      {!method ? <p className="mt-3">{all.length ? "Boshqa to'lov usuli hozircha yoqilmagan." : "Saytda to'lov hozircha yoqilmagan. Keyinroq qayta kirib ko'ring."}</p> : (
        <fieldset className="mt-4 flex flex-col gap-2.5" disabled={busy}>
          <legend className="mb-2 font-semibold text-ink">To'lov usuli</legend>
          {methods.map(([id, name, note]) => (
            <label key={id} className={cn('flex min-h-15 cursor-pointer items-center gap-3.5 rounded-xl border-[1.5px] px-4 py-2.5', method === id ? 'border-pen bg-pen-soft' : 'border-line hover:border-ink')}>
              <input type="radio" name="payment" checked={method === id} onChange={() => setMethod(id)} className="size-5 shrink-0 accent-pen" />
              <span className="min-w-0"><span className="block font-bold text-ink">{name}</span><span className="block text-[15px] leading-snug">{note}</span></span>
            </label>
          ))}
        </fieldset>
      )}
      {mustOpen && <p className="mt-4 border-t border-line pt-4">Davom etsangiz, chegirmali summa buyurtmaga yoziladi va karta raqami chiqadi.</p>}
      {method === 'manual' && card && !mustOpen && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="font-semibold text-ink">1. Shu kartaga {som(price)} o'tkazing</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3">
            <span className="font-mono text-lg font-bold text-ink">{card.cardNumber}</span>
            <button type="button" onClick={() => copy(card.cardNumber)} className="inline-flex min-h-11 items-center gap-2 font-bold text-link"><Copy className="size-5" aria-hidden="true" />Nusxalash</button>
          </div>
          <p>{[card.cardHolder, card.bankName].filter(Boolean).join(', ')}</p>
          <p className="mt-4 font-semibold text-ink">2. Chek rasmini tanlang</p>
          <label className={buttonClass('outline', 'sm', 'mt-2 max-w-full cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-pen')}>
            <span className="truncate">{proof ? proof.name : 'Rasmni tanlash'}</span>
            <input type="file" accept=".jpg,.jpeg,.png,.webp" disabled={busy} onChange={(e) => setProof(e.target.files?.[0] || null)} className="sr-only" />
          </label>
        </div>
      )}
      <p role="alert" className={cn('font-semibold text-red', error && 'mt-4')}>{error}</p>
    </Dialog>
  );
}
