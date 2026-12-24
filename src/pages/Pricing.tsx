import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { 
  X, Zap, Crown, ShieldCheck, Clock, CheckCircle2, 
  RefreshCw, Flame, Check, AlertCircle, Send,
  CreditCard, Upload, Copy, CheckCheck, FileText
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { loginPath } from '../lib/return-to';

interface PlanDetail {
  id: 'start' | 'pro' | 'master';
  name: string;
  subtitle: string;
  price: number;
  priceFormatted: string;
  durationDays: number;
  dailyAiLimit: number;
  popular?: boolean;
  badge: string;
  features: string[];
}

type PaymentMethod = 'click' | 'payme' | 'manual' | 'demo';
const PAYMENT_METHODS: PaymentMethod[] = ['click', 'payme', 'manual', 'demo'];

export default function Pricing() {
  const { user, subscription, refreshSubscription, authFetch } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [plans, setPlans] = useState<Record<string, PlanDetail>>({});
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<PlanDetail | null>(null);
  const [order, setOrder] = useState<any>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('click');
  /** Mehmon tanlagan tarif: kirgandan keyin shu tarif to'lovi ochiladi */
  const [loginForPlan, setLoginForPlan] = useState<PlanDetail | null>(null);

  // M3: To'lov tizimlari va chek yuklash holati
  const [paymentConfig, setPaymentConfig] = useState<any>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofSubmitted, setProofSubmitted] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  useEffect(() => {
    // Tariflarni yuklash
    fetch('/api/pricing/plans')
      .then(res => res.json())
      .then(data => {
        if (data.plans) {
          setPlans(data.plans);
        }
      })
      .catch(err => console.error("Tariflarni yuklashda xatolik:", err))
      .finally(() => setLoadingPlans(false));

    // To'lov konfiguratsiyasini yuklash
    fetch('/api/payments/config')
      .then(res => res.json())
      .then(data => {
        if (!data.success) return;
        setPaymentConfig(data);
        const first = PAYMENT_METHODS.find((m) => (m === 'demo' ? data.demoEnabled : data[m]));
        if (first) setPaymentMethod(first);
      })
      .catch(() => {});
      
    // Agar to'lovdan qaytib kelgan bo'lsa (?paid=1)
    if (searchParams.get('paid') === '1') {
      refreshSubscription();
      setPaymentSuccess(true);
    }
  }, [searchParams, refreshSubscription]);

  const copyCardNumber = (num: string) => {
    navigator.clipboard.writeText(num.replace(/\s+/g, ''));
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  const handleSelectPlan = async (plan: PlanDetail) => {
    if (!user) {
      setLoginForPlan(plan);
      return;
    }

    setSelectedPlan(plan);
    setPaymentSuccess(false);
    setPaymentError('');
    setProofSubmitted(false);
    setProofFile(null);

    try {
      const res = await authFetch('/api/subscriptions/order', {
        method: 'POST',
        body: JSON.stringify({
          plan: plan.id,
          paymentMethod
        })
      });
      const data = await res.json();
      if (data.order) setOrder(data.order);
      else setPaymentError(data.error || "Buyurtma yaratib bo'lmadi. Qayta urinib ko'ring.");
    } catch (err: any) {
      console.error("Buyurtma yaratish xatosi:", err);
      setPaymentError(err.message || "Buyurtma yaratishda xatolik");
    }
  };

  // Kirib qaytgan mehmon: /pricing?plan=pro. Parametr darhol olib tashlanadi, sahifa yangilansa buyurtma takrorlanmaydi.
  useEffect(() => {
    const wanted = searchParams.get('plan');
    if (!user || !wanted || loadingPlans) return;
    setSearchParams({}, { replace: true });
    if (plans[wanted]) handleSelectPlan(plans[wanted]);
  }, [user, loadingPlans, searchParams]);

  const handleConfirmPayment = async () => {
    if (!order?.id) return;
    setPaymentLoading(true);
    setPaymentError('');

    try {
      if (paymentMethod === 'click') {
        const res = await authFetch('/api/payments/checkout/click', {
          method: 'POST',
          body: JSON.stringify({ orderId: order.id })
        });
        const data = await res.json();
        if (data.redirectUrl) {
          window.location.href = data.redirectUrl;
          return;
        } else {
          setPaymentError(data.error || "Click to'lov havolasini olishda xatolik");
        }
      } else if (paymentMethod === 'payme') {
        const res = await authFetch('/api/payments/checkout/payme', {
          method: 'POST',
          body: JSON.stringify({ orderId: order.id })
        });
        const data = await res.json();
        if (data.redirectUrl) {
          window.location.href = data.redirectUrl;
          return;
        } else {
          setPaymentError(data.error || "Payme to'lov havolasini olishda xatolik");
        }
      } else if (paymentMethod === 'manual') {
        if (!proofFile) {
          setPaymentError("Iltimos, to'lov cheki skrinshotini (rasmini) tanlang.");
          setPaymentLoading(false);
          return;
        }
        const formData = new FormData();
        formData.append('proof', proofFile);
        const res = await authFetch(`/api/orders/${order.id}/proof`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (data.success) {
          setProofSubmitted(true);
        } else {
          setPaymentError(data.error || "Chekni yuklashda xatolik.");
        }
      } else if (paymentMethod === 'demo') {
        const res = await authFetch('/api/subscriptions/pay-demo', {
          method: 'POST',
          body: JSON.stringify({ orderId: order.id })
        });
        const data = await res.json();

        if (data.success) {
          setPaymentSuccess(true);
          await refreshSubscription();
        } else {
          setPaymentError(data.error || "To'lov amalga oshmadi.");
        }
      }
    } catch (err: any) {
      setPaymentError(err.message || "To'lov jarayonida xatolik yuz berdi");
    } finally {
      setPaymentLoading(false);
    }
  };

  const planList = Object.values(plans) as PlanDetail[];
  // Sozlanmagan to'lov usuli ko'rsatilmaydi
  const hasPaymentMethod = Boolean(paymentConfig && (paymentConfig.click || paymentConfig.payme || paymentConfig.manual || paymentConfig.demoEnabled));

  return (
    <div className="min-h-app text-ink py-8 px-4 sm:px-6 lg:px-8 relative overflow-hidden">

      <div className="max-w-6xl mx-auto relative z-10">

        {/* Header */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-bold mb-6">
            <Crown className="w-4 h-4 text-ink" />
            Tariflar
          </div>

          <h1 className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-ink mb-4 leading-tight">
            Tarifni tanlang
          </h1>

          <p className="text-base sm:text-base md:text-lg text-ink-2 max-w-2xl mx-auto font-medium">
            HEMIS fayl yuklash va test yechish bepul. Tarif konspektdan AI test tuzish, kartochkalar va muharrir uchun kerak.
          </p>
        </div>

        {/* Current Active Plan Banner */}
        {subscription.is_active && (
          <div className="mb-12 border p-6 rounded-card border-green-line/40 bg-green-soft flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-center sm:text-left">
              <div className="w-12 h-12 rounded-btn bg-green-soft border border-green-line/40 flex items-center justify-center text-green shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 justify-center sm:justify-start">
                  <span className="text-sm font-bold text-green">Faol Obuna</span>
                  <span className="px-2 py-0.5 rounded-full bg-green-soft text-green text-sm font-bold">
                    {subscription.plan === 'master' ? 'Grand Master' : subscription.plan === 'pro' ? 'Sessiya Pro' : 'Talaba Start'}
                  </span>
                </div>
                <h3 className="text-lg font-extrabold text-ink">
                  Qolgan muddat: {subscription.days_left} kun
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-3 text-sm font-semibold text-ink-2">
              <span className="bg-paper px-3 py-1.5 rounded-xl border border-line">
                Bugungi AI limit: <strong>{subscription.ai_tests_remaining} / {subscription.daily_ai_limit} ta</strong>
              </span>
            </div>
          </div>
        )}

        {/* Pricing Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 items-stretch mb-16">
          {planList.map((plan) => {
            const isCurrent = subscription.plan === plan.id && subscription.is_active;
            const isPopular = plan.popular;
            const isMaster = plan.id === 'master';

            return (
              <div 
                key={plan.id}
                className={cn(
                  "relative rounded-card p-7 sm:p-8 flex flex-col justify-between transition-colors border group",
                  isPopular 
                    ? "bg-paper border-pen ring-1 ring-pen"
                    : isMaster
                      ? "bg-paper border-marker"
                      : "bg-paper border-line hover:border-pen"
                )}
              >
                {/* Popular or Master Badge */}
                {isPopular && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap px-4 py-1 rounded-full bg-pen text-on-pen text-sm font-bold flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-on-pen fill-marker" />
                    Ko'p tanlanadi
                  </div>
                )}

                {isMaster && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap px-4 py-1 rounded-full bg-marker text-on-marker text-sm font-bold flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 fill-current" />
                    O'qituvchilar uchun
                  </div>
                )}

                {/* Card Top */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className={cn(
                      "text-sm font-bold px-3 py-1 rounded-xl border",
                      isMaster 
                        ? "bg-marker-soft text-ink border-marker"
                        : isPopular 
                          ? "bg-pen-soft text-link border-pen/30"
                          : "bg-paper text-ink-2 border-line"
                    )}>
                      {plan.badge}
                    </span>

                    <span className="text-sm font-bold text-ink-3 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-ink-3" />
                      {plan.durationDays} kun
                    </span>
                  </div>

                  <h3 className="text-2xl font-extrabold text-ink mb-1">{plan.name}</h3>
                  <p className="text-sm text-ink-3 font-medium mb-6">{plan.subtitle}</p>

                  <div className="mb-6 pb-6 border-b border-line">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl sm:text-5xl font-extrabold text-ink tracking-tight">
                        {plan.priceFormatted.replace(" so'm", "")}
                      </span>
                      <span className="text-ink-3 font-bold text-sm">so'm</span>
                    </div>
                    <span className="text-sm text-ink-3 font-medium">
                      bir martalik to'lov / {plan.durationDays} kun
                    </span>
                  </div>

                  {/* Features List */}
                  <ul className="space-y-3 mb-8">
                    {plan.features.map((feat, i) => (
                      <li key={i} className="flex items-start gap-3 text-sm sm:text-base text-ink-2 font-medium">
                        <div className={cn(
                          "w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                          isMaster 
                            ? "bg-marker-soft text-ink" 
                            : isPopular 
                              ? "bg-pen-soft text-link"
                              : "bg-desk text-ink-2"
                        )}>
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Action Button */}
                <button
                  onClick={() => handleSelectPlan(plan)}
                  disabled={isCurrent}
                  className={cn(
                    "w-full py-4 px-6 rounded-btn font-bold text-sm transition-colors flex items-center justify-center gap-2 min-h-11",
                    isCurrent
                      ? "bg-green-soft text-green border border-green-line/40 cursor-default"
                      : isMaster
                        ? "bg-marker text-on-marker"
                        : isPopular
                          ? "bg-pen text-on-pen"
                          : "bg-paper hover:bg-pen-soft text-ink border border-line"
                  )}
                >
                  {isCurrent ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Amaldagi Tarif
                    </>
                  ) : (
                    <>
                      <Zap className="w-4 h-4" />
                      Tarifni Tanlash
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Trust & Guarantee Banner */}
        <div className="bg-paper border rounded-card p-8 border-line max-w-4xl mx-auto text-center relative overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-center">
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 rounded-btn bg-pen-soft border border-pen/30 flex items-center justify-center text-link mb-3">
                <Zap className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-ink mb-1">HEMIS bepul</h4>
              <p className="text-sm text-ink-3">HEMIS test fayli AI limitini sarflamaydi.</p>
            </div>

            <div className="flex flex-col items-center">
              <div className="w-12 h-12 rounded-btn bg-pen-soft border border-pen/30 flex items-center justify-center text-link mb-3">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-ink mb-1">Pulni qaytarish</h4>
              <p className="text-sm text-ink-3">Texnik nosozlik bo'lsa, to'lovdan keyin 7 kun ichida ariza bering. <Link to="/refund" className="underline hover:text-ink">Shartlar</Link></p>
            </div>

            <div className="flex flex-col items-center">
              <div className="w-12 h-12 rounded-btn bg-marker-soft border border-marker flex items-center justify-center text-ink mb-3">
                <RefreshCw className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-ink mb-1">Faollashuv</h4>
              <p className="text-sm text-ink-3">Onlayn to'lovda tarif o'zi ochiladi. Karta orqali to'lovda chekni administrator tekshiradi.</p>
            </div>
          </div>
        </div>

        {/* Footer Legal Links */}
        <div className="mt-12 pt-8 border-t border-line text-center">
          <div className="flex flex-wrap justify-center items-center gap-6 text-sm font-bold text-ink-3 mb-4">
            <Link to="/oferta" className="hover:text-link transition-colors">Ommaviy Oferta</Link>
            <span>•</span>
            <Link to="/privacy" className="hover:text-link transition-colors">Maxfiylik Siyosati</Link>
            <span>•</span>
            <Link to="/refund" className="hover:text-link transition-colors">To'lovni Qaytarish</Link>
            <span>•</span>
            <Link to="/contacts" className="hover:text-link transition-colors">Bog'lanish & Rekvizitlar</Link>
          </div>
          <p className="text-sm text-ink-3">
            © 2026 QUIZGEN. Barcha huquqlar himoyalangan. To'lovlar O'zbekiston Respublikasi qonunchiligiga muvofiq xavfsiz qabul qilinadi.
          </p>
        </div>

      </div>

      {/* Login Prompt Modal (Rule 8: no alert) */}
      {loginForPlan && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 max-w-sm w-full border-pen/30 text-center">
            <div className="w-14 h-14 rounded-card bg-pen-soft border border-pen/30 text-link flex items-center justify-center mx-auto mb-4">
              <Send className="w-7 h-7" />
            </div>
            <h3 className="font-extrabold text-ink text-lg mb-2">Telegram orqali kiring</h3>
            <p className="text-sm text-ink-2 leading-relaxed mb-6 font-medium">
              Tarif hisobingizga yozilishi uchun avval kiring. Keyin {loginForPlan.name} to'loviga qaytasiz.
            </p>
            <div className="flex gap-2.5">
              <button 
                onClick={() => setLoginForPlan(null)}
                className="flex-1 py-3 bg-paper hover:bg-pen-soft border border-line rounded-xl text-sm font-bold text-ink-2"
              >
                Bekor qilish
              </button>
              <button 
                onClick={() => navigate(loginPath(`/pricing?plan=${loginForPlan.id}`))}
                className="flex-1 py-3 bg-pen hover:opacity-90 text-on-pen rounded-xl text-sm font-bold"
              >
                Kirish sahifasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 md:p-8 max-w-md w-full border-line">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-line mb-6">
              <div>
                <span className="text-sm font-bold text-link">To'lov Bosqichi</span>
                <h3 className="text-xl font-extrabold text-ink">{selectedPlan.name}</h3>
              </div>
              <button 
                onClick={() => setSelectedPlan(null)}
                aria-label="Yopish"
                className="w-11 h-11 rounded-full bg-desk hover:bg-pen-soft flex items-center justify-center text-ink-3 hover:text-ink transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {paymentSuccess ? (
              <div className="text-center py-6">
                <div className="w-16 h-16 rounded-card bg-green-soft border-2 border-green-line text-green flex items-center justify-center mx-auto mb-4">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="text-2xl font-extrabold text-ink mb-2">To'lovingiz qabul qilindi</h4>
                <p className="text-sm text-ink-2 mb-6 font-medium">
                  <strong>{selectedPlan.name}</strong> tarifi <strong>{selectedPlan.durationDays} kunga</strong> faollashtirildi.
                </p>
                <button
                  onClick={() => setSelectedPlan(null)}
                  className="w-full py-4 bg-green-solid text-on-pen font-bold text-sm rounded-btn"
                >
                  Boshlash
                </button>
              </div>
            ) : proofSubmitted ? (
              <div className="text-center py-6">
                <div className="w-16 h-16 rounded-card bg-pen-soft border-2 border-pen text-link flex items-center justify-center mx-auto mb-4 animate-pulse">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="text-xl font-extrabold text-ink mb-2">Chek yuklandi</h4>
                <p className="text-sm text-ink-2 mb-6 font-medium leading-relaxed">
                  To'lov cheki administratorga yuborildi. Odatda 5-15 daqiqa ichida tekshirilib, obunangiz faollashtiriladi. Natijani Telegram botingizda ham ko'rasiz!
                </p>
                <button
                  onClick={() => setSelectedPlan(null)}
                  className="w-full py-4 bg-paper hover:bg-pen-soft text-ink font-bold text-sm rounded-btn border border-line"
                >
                  Tushunarli, yopish
                </button>
              </div>
            ) : (
              <div>
                {/* Order Summary */}
                <div className="p-4 rounded-btn bg-paper border border-line mb-6 flex items-center justify-between">
                  <div>
                    <span className="text-sm text-ink-3">To'lov summasi:</span>
                    <h4 className="text-2xl font-extrabold text-ink">{selectedPlan.priceFormatted}</h4>
                  </div>
                  <span className="text-sm font-bold text-ink-3 bg-paper px-3 py-1.5 rounded-xl border border-line">
                    {order?.id || 'Buyurtma'}
                  </span>
                </div>

                {paymentError && (
                  <div className="p-3.5 rounded-btn bg-red-soft border border-red-line/40 text-red text-sm flex items-center gap-2 mb-4 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red" />
                    <span>{paymentError}</span>
                  </div>
                )}

                {/* Payment Methods */}
                <div className="space-y-3 mb-6">
                  <span className="text-sm font-bold text-ink-3">To'lov usulini tanlang:</span>
                  {!hasPaymentMethod && (
                    <p className="p-4 rounded-btn bg-paper border border-line text-sm text-ink-2">
                      Saytda to'lov hozircha yoqilmagan. Keyinroq qayta kirib ko'ring.
                    </p>
                  )}
                  
                  {/* Click */}
                  {paymentConfig?.click && <label 
                    onClick={() => setPaymentMethod('click')}
                    className={cn(
                      "p-4 rounded-btn border flex items-center justify-between cursor-pointer transition-colors",
                      paymentMethod === 'click' ? "bg-pen-soft border-pen" : "bg-paper border-line hover:border-pen"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-pen-soft text-link flex items-center justify-center font-bold text-sm">
                        C
                      </div>
                      <div>
                        <h5 className="text-sm font-bold text-ink">Click Up / Karta</h5>
                        <p className="text-sm text-ink-3">Uzcard / Humo orqali to'lov</p>
                      </div>
                    </div>
                    <input type="radio" checked={paymentMethod === 'click'} onChange={() => {}} className="accent-pen" />
                  </label>}

                  {/* Payme */}
                  {paymentConfig?.payme && <label 
                    onClick={() => setPaymentMethod('payme')}
                    className={cn(
                      "p-4 rounded-btn border flex items-center justify-between cursor-pointer transition-colors",
                      paymentMethod === 'payme' ? "bg-pen-soft border-pen" : "bg-paper border-line hover:border-pen"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-pen-soft text-link flex items-center justify-center font-bold text-sm">
                        P
                      </div>
                      <div>
                        <h5 className="text-sm font-bold text-ink">Payme</h5>
                        <p className="text-sm text-ink-3">Payme ilovasi orqali to'lov</p>
                      </div>
                    </div>
                    <input type="radio" checked={paymentMethod === 'payme'} onChange={() => {}} className="accent-pen" />
                  </label>}

                  {/* Karta orqali (Chek bilan) */}
                  {paymentConfig?.manual && <label 
                    onClick={() => setPaymentMethod('manual')}
                    className={cn(
                      "p-4 rounded-btn border flex items-center justify-between cursor-pointer transition-colors",
                      paymentMethod === 'manual' ? "bg-pen-soft border-pen" : "bg-paper border-line hover:border-pen"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-pen-soft text-link flex items-center justify-center font-bold text-sm">
                        <CreditCard className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-bold text-ink">Bank Kartasiga O'tkazma</h5>
                        <p className="text-sm text-ink-3">Karta raqamiga o'tkazib, chek yuklash</p>
                      </div>
                    </div>
                    <input type="radio" checked={paymentMethod === 'manual'} onChange={() => {}} className="accent-pen" />
                  </label>}

                  {/* Karta detallari va chek yuklash formasi */}
                  {paymentConfig?.manual && paymentMethod === 'manual' && (
                    <div className="p-4 rounded-btn bg-paper border border-pen/30 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm text-ink-3 font-bold block">Karta Raqami:</span>
                          <span className="text-base font-extrabold text-ink font-mono">
                            {paymentConfig?.manualConfig?.cardNumber || ''}
                          </span>
                          <span className="text-sm text-ink-3 block mt-0.5">
                            {[paymentConfig?.manualConfig?.cardHolder, paymentConfig?.manualConfig?.bankName].filter(Boolean).join(', ')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyCardNumber(paymentConfig?.manualConfig?.cardNumber || '')}
                          className="p-2.5 rounded-xl bg-pen-soft hover:bg-pen-soft text-link font-bold text-sm flex items-center gap-1.5 transition-colors"
                        >
                          {copySuccess ? <CheckCheck className="w-4 h-4 text-green" /> : <Copy className="w-4 h-4" />}
                          <span>{copySuccess ? 'Nusxa olindi!' : 'Nusxa'}</span>
                        </button>
                      </div>

                      <div>
                        <label className="text-sm font-bold text-ink-2 block mb-1.5">To'lov cheki skrinshoti (.jpg, .png):</label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                          className="w-full text-sm text-ink-2 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-pen-soft file:text-link hover:file:bg-pen-soft cursor-pointer"
                        />
                        {proofFile && (
                          <p className="text-sm text-green mt-1 font-bold">
                            Tanlandi: {proofFile.name} ({(proofFile.size / 1024).toFixed(1)} KB)
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Demo Sinov To'lovi (faqat dev/sinov uchun) */}
                  {Boolean(paymentConfig?.demoEnabled) && (
                    <label 
                      onClick={() => setPaymentMethod('demo')}
                      className={cn(
                        "p-3 rounded-btn border flex items-center justify-between cursor-pointer transition-colors",
                        paymentMethod === 'demo' ? "bg-marker-soft border-marker" : "bg-paper border-line hover:border-pen"
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-6 h-6 rounded-lg bg-marker-soft text-ink flex items-center justify-center font-bold text-sm">
                          <Zap className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <h5 className="text-sm font-bold text-ink">Tezkor Sinov Rejimi (Demo)</h5>
                        </div>
                      </div>
                      <input type="radio" checked={paymentMethod === 'demo'} onChange={() => {}} className="accent-pen" />
                    </label>
                  )}
                </div>

                {/* Submit Action */}
                <button
                  onClick={handleConfirmPayment}
                  disabled={paymentLoading || !hasPaymentMethod}
                  className="w-full py-4 px-6 bg-pen text-on-pen rounded-btn font-bold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50 min-h-11"
                >
                  {paymentLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      To'lov tasdiqlanmoqda...
                    </>
                  ) : paymentMethod === 'manual' ? (
                    <>
                      <Upload className="w-4 h-4" />
                      Chekni Yuklash va Tasdiqlash
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      To'lovga O'tish ({selectedPlan.priceFormatted})
                    </>
                  )}
                </button>

              </div>
            )}

          </div>
        </div>
      )}

    </div>
  );
}
