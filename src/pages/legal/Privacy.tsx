import React from 'react';
import { Shield, ArrowLeft, Lock, EyeOff } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Privacy() {
  return (
    <div className="min-h-app text-ink py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <Link 
          to="/pricing" 
          className="inline-flex items-center gap-2 text-sm font-bold text-link hover:text-link mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Tariflarga qaytish
        </Link>

        <div className="bg-paper border rounded-card p-6 sm:p-10 border-line space-y-8">
          <div className="border-b border-line pb-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2.5 rounded-btn bg-pen-soft border border-pen/30 text-link">
                <Shield className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">Maxfiylik Siyosati</h1>
                <p className="text-sm text-ink-3">Shaxsiy ma'lumotlarni himoya qilish tartibi</p>
              </div>
            </div>
            <p className="text-sm text-ink-3 mt-2">So'nggi yangilanish: 2026-yil 16-noyabr</p>
          </div>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-pen"></span>
              1. Qanday ma'lumotlarni yig'amiz?
            </h2>
            <p className="text-sm text-ink-2 leading-relaxed">
              QUIZGEN xizmatidan foydalanishda faqat xizmat ko'rsatish uchun eng zarur bo'lgan minimal ma'lumotlar saqlanadi:
            </p>
            <ul className="text-sm text-ink-2 space-y-1.5 list-disc pl-5">
              <li>Telegram foydalanuvchi identifikatori (ID), ismi va foydalanuvchi nomi (@username);</li>
              <li>Siz yaratgan testlar, savollar va ularning natijalari;</li>
              <li>Sotib olingan obunalar va buyurtmalar tarixi.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-pen"></span>
              2. Nimani ASLO yig'maymiz va saqlamaymiz?
            </h2>
            <div className="p-4 rounded-btn bg-red-soft border border-red-line/40 text-sm text-red space-y-2">
              <div className="flex items-center gap-2 font-bold text-red">
                <EyeOff className="w-4 h-4" /> Bank va karta ma'lumotlari daxlsizligi
              </div>
              <p className="leading-relaxed">
                Biz hech qachon sizning bank karta raqamlaringiz, PIN-kod yoki SMS tasdiqlash kodlaringizni so'ramaymiz va saqlamaymiz. Barcha to'lovlar faqat Click va Payme litsenziyalangan to'lov shlyuzlari orqali amalga oshiriladi.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-pen"></span>
              3. Ma'lumotlar xavfsizligi
            </h2>
            <p className="text-sm text-ink-2 leading-relaxed">
              Barcha tarmoq so'rovlari TLS 1.3 shifrlash protokoli orqali amalga oshiriladi. Avtorizatsiya kriptografik xavfsiz JWT tokenlar va Telegram HMAC-SHA256 imzolari bilan himoyalangan.
            </p>
          </section>

          <div className="pt-6 border-t border-line flex flex-wrap items-center justify-between gap-4 text-sm text-ink-3">
            <div className="flex items-center gap-2 text-link font-bold">
              <Lock className="w-4 h-4" />
              <span>Shifrlangan ma'lumotlar uzatmasi</span>
            </div>
            <div className="flex items-center gap-4 font-bold">
              <Link to="/oferta" className="hover:text-ink transition-colors">Ommaviy oferta</Link>
              <Link to="/refund" className="hover:text-ink transition-colors">Pulni qaytarish</Link>
              <Link to="/contacts" className="hover:text-ink transition-colors">Bog'lanish</Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

