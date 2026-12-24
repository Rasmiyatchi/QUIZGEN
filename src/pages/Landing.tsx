import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { 
  Sparkles, FileText, Bot, Zap, ShieldCheck, CheckCircle2, 
  ArrowRight, ChevronDown, Layers, Award, Crown, Compass, 
  ExternalLink, Send, Flame, HelpCircle, Lock
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useI18n } from '../lib/i18n';
import { usePlans } from '../lib/plans';
import Logo from '../components/Logo';
import { Marked } from '../components/ui/Marked';

export default function Landing() {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const { t, lang, setLang } = useI18n();
  const plans = usePlans();

  const faqs = [
    {
      q: "QUIZGEN qanday fayllarni qo'llab-quvvatlaydi?",
      a: "Word (.docx), matn (.txt) va PDF. Ikki shablon o'qiladi: '++++ / ====' belgilari va '1. Savol A) B) C) Javob: A'. To'g'ri javobi belgilanmagan savolni sizdan so'raymiz."
    },
    {
      q: "Test yaratish pullikmi?",
      a: "HEMIS faylidan test yaratish, uni yechish va natijani ko'rish bepul. AI test ham bor, kunlik soni tarifga bog'liq. Kartochkalar va muharrir pullik tarifda."
    },
    {
      q: "Telegram bot va sayt bir-biriga bog'langanmi?",
      a: "Ha. Saytga ham, botga ham bitta Telegram akkaunt bilan kirasiz. Testlar, natijalar va obuna ikkalasida bir xil."
    },
    {
      q: "To'lov qanday usullarda amalga oshiriladi?",
      a: "Ishlab turgan to'lov usullari tarif tanlaganda ko'rinadi. Texnik nosozlik sababli xizmat ishlamasa, to'lovdan keyin 7 kun ichida pulni qaytarishni so'rashingiz mumkin."
    }
  ];

  return (
    <div className="min-h-app bg-desk text-ink flex flex-col justify-between">
      {/* Yuqori Header */}
      <header className="max-w-6xl w-full mx-auto px-4 sm:px-6 h-20 flex items-center justify-between z-30">
        <Logo />

        <div className="flex items-center gap-3">
          <Link
            to="/library"
            className="hidden sm:flex items-center gap-1.5 text-sm font-bold text-ink-2 hover:text-ink transition-colors"
          >
            <Compass className="w-4 h-4 text-link" />
            <span>Kutubxona</span>
          </Link>
          <Link
            to="/pricing"
            className="hidden sm:flex items-center gap-1.5 text-sm font-bold text-ink-2 hover:text-ink transition-colors"
          >
            <Crown className="w-4 h-4 text-ink" />
            <span>{t('landing.plans')}</span>
          </Link>
          <button onClick={() => setLang(lang === 'uz' ? 'ru' : 'uz')} aria-label={t('lang.switch')} className="px-2.5 py-2 rounded-xl text-sm font-bold bg-paper border border-line text-ink-2 hover:text-ink min-h-11">{lang === 'uz' ? 'RU' : 'UZ'}</button>
          <Link
            to="/login"
            className="flex items-center gap-2 px-5 py-2.5 rounded-btn bg-pen hover:opacity-90 text-on-pen font-extrabold text-sm transition-colors min-h-11"
          >
            <Send className="w-3.5 h-3.5 fill-current" />
            <span>{t('landing.login')}</span>
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-20 text-center space-y-6 relative">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-bold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t('landing.badge')}</span>
        </div>

        <h1 className="text-4xl sm:text-6xl font-extrabold text-ink tracking-tight leading-[1.1] max-w-3xl mx-auto">
          {t('landing.h1a')} <Marked>{t('landing.h1b')}</Marked> {t('landing.h1c')}
        </h1>

        <p className="text-base sm:text-lg text-ink-3 max-w-2xl mx-auto leading-relaxed">
          {t('landing.sub')}
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
          <Link
            to="/login"
            className="w-full sm:w-auto px-8 py-3.5 rounded-btn bg-pen text-on-pen font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <Send className="w-4 h-4 fill-current" />
            <span>{t('landing.cta')}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>

          <Link
            to="/library"
            className="w-full sm:w-auto px-6 py-3.5 rounded-btn bg-paper hover:bg-pen-soft border border-line text-ink-2 font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <Compass className="w-4 h-4 text-link" />
            <span>{t('landing.library')}</span>
          </Link>
        </div>

        {/* 3 ta tezkor qadam */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-16 text-left">
          <div className="p-6 rounded-card bg-paper border border-line space-y-3 relative overflow-hidden group hover:border-pen transition-colors">
            <div className="w-12 h-12 rounded-btn bg-pen-soft text-link flex items-center justify-center font-extrabold text-lg border border-pen/30">
              1
            </div>
            <h3 className="font-extrabold text-ink text-base">{t('landing.s1')}</h3>
            <p className="text-sm text-ink-3 leading-relaxed">
              {t('landing.s1d')}
            </p>
          </div>

          <div className="p-6 rounded-card bg-paper border border-line space-y-3 relative overflow-hidden group hover:border-pen transition-colors">
            <div className="w-12 h-12 rounded-btn bg-pen-soft text-link flex items-center justify-center font-extrabold text-lg border border-pen/30">
              2
            </div>
            <h3 className="font-extrabold text-ink text-base">{t('landing.s2')}</h3>
            <p className="text-sm text-ink-3 leading-relaxed">
              {t('landing.s2d')}
            </p>
          </div>

          <div className="p-6 rounded-card bg-paper border border-line space-y-3 relative overflow-hidden group hover:border-pen transition-colors">
            <div className="w-12 h-12 rounded-btn bg-green-soft text-green flex items-center justify-center font-extrabold text-lg border border-green-line/40">
              3
            </div>
            <h3 className="font-extrabold text-ink text-base">{t('landing.s3')}</h3>
            <p className="text-sm text-ink-3 leading-relaxed">
              {t('landing.s3d')}
            </p>
          </div>
        </div>
      </section>

      {/* Imkoniyatlar */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-8">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
            Nega aynan QUIZGEN?
          </h2>
          <p className="text-sm sm:text-base text-ink-3">
            Imtihondan oldin testni oxirigacha yechib chiqish uchun
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-card bg-paper border border-line hover:border-pen transition-colors space-y-2">
            <div className="p-3 rounded-btn bg-pen-soft text-link w-fit">
              <Zap className="w-5 h-5" />
            </div>
            <h4 className="font-extrabold text-ink text-sm">HEMIS fayl bepul</h4>
            <p className="text-sm text-ink-3 leading-relaxed">
              Word, PDF va matn fayldan test yaratish AI limitini sarflamaydi.
            </p>
          </div>

          <div className="p-5 rounded-card bg-paper border border-line hover:border-pen transition-colors space-y-2">
            <div className="p-3 rounded-btn bg-pen-soft text-link w-fit">
              <Bot className="w-5 h-5" />
            </div>
            <h4 className="font-extrabold text-ink text-sm">AI bilan test</h4>
            <p className="text-sm text-ink-3 leading-relaxed">
              Mavzu yoki konspektdan test tuzadi. Savollarni saqlashdan oldin tekshirib olasiz.
            </p>
          </div>

          <div className="p-5 rounded-card bg-paper border border-line hover:border-pen transition-colors space-y-2">
            <div className="p-3 rounded-btn bg-marker-soft text-ink w-fit">
              <Layers className="w-5 h-5" />
            </div>
            <h4 className="font-extrabold text-ink text-sm">Kartochkalar</h4>
            <p className="text-sm text-ink-3 leading-relaxed">
              Murakkab atama va formulalarni oraliq takrorlash orqali tez yodda saqlang.
            </p>
          </div>

          <div className="p-5 rounded-card bg-paper border border-line hover:border-green-line transition-colors space-y-2">
            <div className="p-3 rounded-btn bg-green-soft text-green w-fit">
              <Flame className="w-5 h-5" />
            </div>
            <h4 className="font-extrabold text-ink text-sm">XP va reyting</h4>
            <p className="text-sm text-ink-3 leading-relaxed">
              XP to'plang, ketma-ketlik (streak) saqlang va talabalar reytingida yetakchi bo'ling.
            </p>
          </div>
        </div>
      </section>

      {/* Tariflar: narx va imkoniyatlar tarif jadvalidan */}
      {plans.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 sm:px-6 py-12 text-center space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">Tariflar</h2>
            <p className="text-sm sm:text-base text-ink-3">HEMIS fayl yuklash va test yechish bepul. Tarif qo'shimcha imkoniyatlar uchun.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
            {plans.map((plan) => (
              <div key={plan.id} className={cn('p-6 rounded-card bg-paper border flex flex-col justify-between', plan.popular ? 'border-pen/30' : 'border-line')}>
                <div>
                  <span className="text-sm font-extrabold text-ink-3">{plan.durationDays} kun</span>
                  <h3 className="text-lg font-extrabold text-ink mt-1">{plan.name}</h3>
                  <div className="text-2xl font-extrabold text-ink my-3">{plan.priceFormatted}</div>
                  <ul className="text-sm text-ink-3 space-y-2">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-green" /> {f}</li>
                    ))}
                  </ul>
                </div>
                <Link to="/pricing" className={cn('mt-6 py-2 px-4 rounded-xl flex items-center justify-center text-sm font-bold transition-colors min-h-11', plan.popular ? 'bg-pen text-on-pen hover:bg-pen/90' : 'text-ink bg-paper hover:bg-pen-soft border border-line')}>
                  Tanlash
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* FAQ Akordeoni */}
      <section className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-12 space-y-4">
        <h2 className="text-xl sm:text-2xl font-extrabold text-ink text-center mb-6">
          Ko'p beriladigan savollar
        </h2>

        {faqs.map((faq, idx) => {
          const isOpen = openFaqIndex === idx;
          return (
            <div
              key={idx}
              className="p-4 rounded-btn bg-paper border border-line transition-colors cursor-pointer"
              onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-extrabold text-sm text-ink">{faq.q}</span>
                <ChevronDown className={cn("w-4 h-4 text-ink-3 transition-transform", isOpen && "rotate-180")} />
              </div>
              {isOpen && (
                <p className="text-sm text-ink-3 mt-2.5 pt-2 border-t border-line leading-relaxed">
                  {faq.a}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* Footer */}
      <footer className="border-t border-line bg-paper py-8 px-4 sm:px-6 text-sm text-ink-3">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-center md:text-left">
          <div>
            <span className="font-bold text-ink-2">QUIZGEN</span>. O'zbekistondagi talabalar uchun ta'lim platformasi.
            <p className="mt-1">© 2026 Barcha huquqlar himoyalangan.</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-ink-3 font-bold">
            <Link to="/oferta" className="hover:text-ink transition-colors">Oferta</Link>
            <Link to="/privacy" className="hover:text-ink transition-colors">Maxfiylik</Link>
            <Link to="/refund" className="hover:text-ink transition-colors">Qaytarish</Link>
            <Link to="/contacts" className="hover:text-ink transition-colors">Aloqa</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

