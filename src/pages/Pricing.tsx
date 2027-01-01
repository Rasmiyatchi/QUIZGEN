import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useApi } from '../lib/api';
import { ANY_ROOM, som, usePlanData, type PlanInfo, type PlanLimits } from '../lib/plans';
import { loginPath } from '../lib/return-to';
import { cn } from '../lib/utils';
import { useMainButton, useReturn } from '../tma/hooks';
import { isTma } from '../tma/sdk';
import Footer from '../components/Footer';
import PageLoading from '../components/PageLoading';
import PaymentDialog, { paymentMethods, type PaymentConfig } from '../components/PaymentDialog';
import { PromoDaysDialog, PromoField, usePromo } from '../components/Promo';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { DayGrid } from '../components/ui/DayGrid';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Marked } from '../components/ui/Marked';

const WRAP = 'mx-auto w-full max-w-[1240px] px-[clamp(16px,3vw,40px)]';
const FORMATS: Record<string, string> = { txt: 'HEMIS .txt', docx: 'Word', xlsx: 'Excel', json: 'JSON' };

interface Order { id: string; plan: string; status: string }

/** Tarif nima berishi: matn limitlardan yig'iladi, admin limitni o'zgartirsa matn ham o'zgaradi */
function gives(l?: PlanLimits): string {
  if (!l) return '';
  const list = [l.flashcards && 'kartochkalar', l.editor && 'muharrir', l.wrongOnly && 'Xatolarim', `kuniga ${l.aiPerDay} ta AI test`].filter(Boolean) as string[];
  const text = list.length > 1 ? `${list.slice(0, -1).join(', ')} va ${list[list.length - 1]}` : list[0];
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

/** /pricing — mehmonga ham ochiq */
export default function Pricing() {
  const { user, loading, subscription, refreshSubscription } = useAuth();
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { plans, limits, state, reload } = usePlanData();
  const [days, setDays] = useState(18);
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [buying, setBuying] = useState<PlanInfo | null>(null);
  const [login, setLogin] = useState<PlanInfo | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  /** To'lov tizimidan qaytgan buyurtma: ?paid=1&order=... Mini App'da: brauzerda ochilgan to'lov */
  const [returned, setReturned] = useState(() => (params.get('paid') === '1' ? params.get('order') || '' : null));
  const [inBrowser, setInBrowser] = useState(false);
  const promo = usePromo();

  const loadConfig = () => api('GET', '/api/payments/config').then((d) => { setConfig(d); return true; });
  useEffect(() => { loadConfig().catch(() => {}); }, []);
  // Voronka uchun: tariflar sahifasi ko'rildi
  useEffect(() => { if (user) api('POST', '/api/events/paywall').catch(() => {}); }, [user?.uid]);

  const loadOrders = () => api('GET', '/api/subscriptions/orders').then((d) => { setOrders(d.orders || []); return (d.orders || []) as Order[]; }).catch(() => [] as Order[]);
  /** Mini App'ga har qaytganda holat qayta so'raladi */
  const [visit, setVisit] = useState(0);
  useReturn(() => { if (returned !== null) setVisit((n) => n + 1); });
  // To'lov tizimi xabari bizga bir necha soniya kechikib kelishi mumkin
  useEffect(() => {
    if (!user) return;
    let id = 0, left = returned === null ? 0 : 10;
    const look = async () => {
      const list = await loadOrders();
      if (returned !== null && list.some((o) => o.id === returned && o.status === 'completed')) { refreshSubscription(); promo.clear(); return; }
      if (left-- > 0) id = window.setTimeout(look, 3000);
    };
    look();
    return () => window.clearTimeout(id);
  }, [user?.uid, returned, visit]);

  const buy = async (p: PlanInfo) => {
    if (!user) return setLogin(p);
    try { if (config || await loadConfig()) setBuying(p); } catch (e: any) { toast.error(e.message); }
  };
  // Kirib qaytgan mehmon: /pricing?plan=pro. Parametr darhol olinadi, sahifa yangilansa oyna qayta ochilmaydi.
  const wanted = params.get('plan');
  useEffect(() => {
    if (!user || !wanted || state !== 'ready' || promo.pending) return;
    setParams((old) => { const q = new URLSearchParams(old); q.delete('plan'); return q; }, { replace: true });
    const p = plans.find((x) => x.id === wanted);
    if (p) { setDays(p.durationDays); setBuying(p); }
  }, [user, wanted, state, promo.pending]);
  // Bitta tarifga tegishli kod: o'sha tarif tanlanadi. To'lov oynasidan kiritilgan bepul kun ham shu yerda so'raladi
  const offer = promo.offer;
  useEffect(() => {
    const p = offer?.kind === 'discount' && offer.planId && !buying && !wanted && plans.find((x) => x.id === offer.planId);
    if (p) setDays(p.durationDays);
    if (offer?.kind === 'days') setBuying(null);
  }, [offer, state]);

  const plan = plans.find((p) => days <= p.durationDays) || plans[plans.length - 1];
  const price = plan && (promo.priceOf(plan.id) ?? plan.price);
  const native = useMainButton(state === 'ready' && plan ? { text: `${som(price)} to'lash`, onClick: () => buy(plan) } : null);

  if (state === 'loading') return <PageLoading />;
  if (state === 'error' || !plans.length) return <div className={cn(WRAP, 'py-12')}><EmptyState title="Tariflar yuklanmadi." action={<Button variant="outline" onClick={reload}>Qayta urinish</Button>}>Internetni tekshirib, qayta urinib ko'ring.</EmptyState></div>;

  const rest = plan.durationDays - days;
  const current = subscription?.is_active ? plans.find((p) => p.id === subscription.plan) : undefined;
  const joins = !current ? ''
    : current.id === plan.id ? "Muddati hozirgi obunangizga qo'shiladi."
    : plans.indexOf(plan) > plans.indexOf(current) ? `Hozirgi tarifdan qolgan ${subscription.days_left} kun ham shunga qo'shiladi.`
    : `${current.name} tugagach boshlanadi.`;
  const back = returned === null ? undefined : orders.find((o) => o.id === returned);
  const inReview = orders.find((o) => o.status === 'pending_review');
  const planName = (id: string) => plans.find((p) => p.id === id)?.name || id;
  const methods = paymentMethods(config).filter(([m]) => m !== 'demo').map(([, name]) => name);

  const cols = [{ id: 'free', name: 'Bepul', price: 0, durationDays: 0, popular: false }, ...plans];
  const reduced = (c: { id: string; price: number }) => (promo.priceOf(c.id) ?? c.price) < c.price;
  const yes = (on?: boolean) => (on ? 'bor' : "yo'q");
  const rows: [string, (c: (typeof cols)[number], l?: PlanLimits) => string][] = [
    ['Narxi', (c) => som(c.price)],
    ['Muddati', (c) => (c.durationDays ? `${c.durationDays} kun` : 'doimiy')],
    ['HEMIS fayldan test', () => 'bor'],
    ["Imtihon va o'rganish rejimi", () => 'bor'],
    ['Xatolarim', (_, l) => yes(l?.wrongOnly)],
    ['Kartochkalar va muharrir', (_, l) => yes(l?.flashcards && l?.editor)],
    ['AI bilan test, kuniga', (_, l) => `${l?.aiPerDay ?? 0} ta`],
    ...(limits.free?.explainPerDay === undefined ? [] : [['Savolga AI izoh, kuniga', (_: unknown, l?: PlanLimits) => (l?.explainPerDay ? `${l.explainPerDay} ta` : "yo'q")] as [string, (c: (typeof cols)[number], l?: PlanLimits) => string]]),
    ['Guruh xonasi tahlili', (_, l) => (!l?.roomAnalysis ? "yo'q" : l.roomAnalysis >= ANY_ROOM ? 'bor' : `${l.roomAnalysis} kishigacha`)],
    ['Eksport', (_, l) => (l?.exportFormats || []).map((f) => FORMATS[f] || f).join(', ') || "yo'q"],
    ["Saqlanadigan fayl va testlar, ko'pi bilan", (_, l) => `${l?.maxQuizzes ?? 0} ta`],
    ["Bitta testda savol, ko'pi bilan", (_, l) => `${l?.maxQuestions ?? 0} ta`],
  ];

  return (
    <div className="bg-page">
      <div className="border-b border-line bg-grid-paper">
        <div className={cn(WRAP, 'pt-7 pb-16 md:pt-10')}>
          <h1 className="text-[clamp(36px,5vw,68px)] leading-[1.04] font-extrabold tracking-[-0.032em] text-balance">Imtihongacha necha kun qoldi?</h1>
          {promo.fromLink && <PromoField promo={promo} planId={plan.id} className="mt-5 max-w-[520px]" />}

          {returned !== null && user && (
            <p role="status" className={cn('mt-6 rounded-2xl border-[1.5px] px-5 py-4 text-[17px]', back?.status === 'completed' ? 'border-green-line bg-green-soft' : 'border-marker bg-marker-soft')}>
              {back?.status === 'completed' ? `To'lov qabul qilindi, ${planName(back.plan)} tarifi ochildi.`
                : inBrowser ? "To'lov sahifasi brauzerda ochildi. To'lab bo'lgach, shu yerga qayting: tarif o'zi ochiladi."
                : "To'lov tasdig'ini kutyapmiz. Odatda bir necha soniya ketadi, sahifani yopsangiz ham tarif ochiladi."}
            </p>
          )}
          {returned !== null && !user && !loading && <p role="status" className="mt-6 rounded-2xl border-[1.5px] border-marker bg-marker-soft px-5 py-4 text-[17px]">To'lagan bo'lsangiz, tarif bir necha soniyada ochiladi. Telegram'dagi ilovaga qaytsangiz bo'ladi.</p>}
          {inReview && returned === null && <p role="status" className="mt-6 rounded-2xl border-[1.5px] border-marker bg-marker-soft px-5 py-4 text-[17px]">{planName(inReview.plan)} uchun chekingiz tekshirilyapti. Tasdiqlangach, tarif ochiladi.</p>}
          {current && <p className="mt-5 text-[17px] text-ink-2">Hozir sizda <b className="text-ink">{current.name}</b>, yana {subscription.days_left} kun ishlaydi. Bugun {subscription.ai_tests_remaining} ta AI test qoldi.</p>}

          <DayGrid
            days={days}
            planDays={plan.durationDays}
            onChange={setDays}
            className="mt-7"
            lead={<output className="min-w-[200px] font-mono text-[44px] leading-none font-bold [word-spacing:-0.3em]"><Marked>{days} kun</Marked></output>}
          />

          <section aria-live="polite" className="mt-8.5 flex flex-wrap items-center justify-between gap-x-10 gap-y-5.5 rounded-[22px] bg-block px-[clamp(20px,3vw,38px)] py-7.5 text-on-block">
            <div className="flex-[1_1_340px]">
              <h2 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em]">{plan.name}</h2>
              <p className="mt-2 max-w-[520px] text-[17px] text-on-block-2">{gives(limits[plan.id])} {rest > 0 ? `Imtihondan keyin yana ${rest} kun ishlaydi.` : 'Imtihon kunigacha yetadi.'} {joins}</p>
            </div>
            <div className="font-mono text-[34px] leading-tight font-bold whitespace-nowrap [word-spacing:-0.28em]">{price < plan.price && <s className="block text-[22px] font-normal text-on-block-2"><span className="sr-only">Eski narx </span>{som(plan.price)}</s>}{som(price)}</div>
            {!native && <button type="button" onClick={() => buy(plan)} className="min-h-14.5 rounded-[15px] bg-marker px-7.5 text-lg font-bold text-on-marker hover:bg-marker/90 focus-visible:outline-on-block">{current?.id === plan.id ? 'Muddatni uzaytirish' : 'Shu tarifni olish'}</button>}
          </section>
          {!promo.fromLink && <PromoField promo={promo} planId={plan.id} className="mt-4 max-w-[520px]" />}
        </div>
      </div>

      <section className={cn(WRAP, 'pt-[clamp(44px,5vw,64px)] pb-14')}>
        <h2 id="solishtirish" className="mb-6.5 text-[clamp(28px,3vw,40px)] leading-[1.1] font-extrabold tracking-[-0.025em]">Nima bepul, nima pullik</h2>
        <div role="region" aria-labelledby="solishtirish" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-separate sm:min-w-[860px] border-spacing-0 text-left text-[17px]">
            <thead>
              <tr>
                <td className="sticky left-0 border-b-[1.5px] border-ink bg-page max-sm:w-[136px] sm:w-[28%]" />
                {cols.map((c) => <th key={c.id} scope="col" className={cn('border-b-[1.5px] border-ink px-4.5 py-4 text-[19px] font-extrabold', c.popular && 'bg-pen-soft')}>{c.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value], i) => (
                <tr key={label} className="group">
                  <th scope="row" className="sticky left-0 border-b border-line bg-page py-4 pr-3 font-semibold sm:pr-4.5 group-last:border-b-0">{label}</th>
                  {cols.map((c) => {
                    const v = value(c, limits[c.id]);
                    return <td key={c.id} className={cn('border-b border-line px-4.5 py-4 group-last:border-b-0', c.popular && 'bg-pen-soft', v === "yo'q" && 'text-ink-3', i === 0 && c.price > 0 && 'font-bold')}>{i === 0 && reduced(c) ? <><s className="relative block font-normal text-ink-3"><span className="sr-only">Eski narx </span>{v}</s>{som(promo.priceOf(c.id)!)}</> : v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-6.5 max-w-[860px] border-t-2 border-dashed border-line pt-5.5 text-[17px] text-ink-2">
          {config && (methods.length ? `To'lov: ${methods.join(', ')}. ` : "Saytda to'lov hozircha yoqilmagan. ")}
          Texnik nosozlik tufayli xizmat ishlamasa, to'lovdan keyin 7 kun ichida ariza bering, pulingiz qaytariladi. <Link to="/refund" className="font-semibold text-link underline underline-offset-3">Qaytarish shartlari</Link>
        </p>
      </section>
      <Footer />

      {buying && config && <PaymentDialog plan={buying} config={config} promo={promo} onClose={() => setBuying(null)} onPaid={() => { promo.clear(); loadOrders(); }} onOpened={(id, browser) => { setBuying(null); setReturned(id); setInBrowser(browser); window.scrollTo(0, 0); }} />}
      {promo.asking && <PromoDaysDialog promo={promo} />}
      {login && (
        <Dialog
          title="Avval kiring"
          onClose={() => setLogin(null)}
          actions={<><Button variant="outline" size="sm" onClick={() => setLogin(null)}>Bekor qilish</Button><Button size="sm" onClick={() => navigate(loginPath(`/pricing?plan=${login.id}${offer ? `&promo=${offer.code}` : ''}`))}>Telegram orqali kirish</Button></>}
        >
          Tarif hisobingizga yozilishi uchun kirish kerak. Kirgach, {login.name} to'loviga qaytasiz.
        </Dialog>
      )}
    </div>
  );
}
