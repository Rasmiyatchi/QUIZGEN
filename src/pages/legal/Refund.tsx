import React from 'react';
import { RefreshCcw, ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Refund() {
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
              <div className="p-2.5 rounded-btn bg-green-soft border border-green-line/40 text-green">
                <RefreshCcw className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">To'lovni Qaytarish Siyosati</h1>
                <p className="text-sm text-ink-3">To'lovni qaytarish shartlari va tartibi</p>
              </div>
            </div>
            <p className="text-sm text-ink-3 mt-2">So'nggi yangilanish: 2026-yil 16-noyabr</p>
          </div>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-solid"></span>
              1. Qachon qaytariladi
            </h2>
            <p className="text-sm text-ink-2 leading-relaxed">
              Xizmat yoki tarifda ko'rsatilgan asosiy imkoniyat texnik nosozlik sababli ishlamasa, to'lov qilingan kundan boshlab 7 (yetti) kalendar kuni ichida ariza bering. Ariza tasdiqlansa, to'langan summa to'liq qaytariladi.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-solid"></span>
              2. Qaytarish tartibi va arizani topshirish
            </h2>
            <div className="p-4 rounded-btn bg-paper border border-line space-y-3 text-sm text-ink-2">
              <p className="font-bold text-ink">Qaytarish uchun nimalar kerak:</p>
              <ul className="space-y-1.5 list-disc pl-5">
                <li>Buyurtma raqami (masalan: <code>ORD-123456</code>);</li>
                <li>To'lov qilingan telefon raqami yoki chek skrinshoti;</li>
                <li>Qaytarish sababi haqida qisqacha ma'lumot.</li>
              </ul>
              <p className="pt-2">
                Arizani rasmiy Telegram qo'llab-quvvatlash botimizga (<code>@quizgenrobot</code>) yoki administratsiya manziliga yuborishingiz kifoya.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-solid"></span>
              3. Qaytarish muddati
            </h2>
            <p className="text-sm text-ink-2 leading-relaxed">
              Mablag' ariza ma'qullanganidan so'ng 1 dan 3 ish kuni ichida to'lov qilingan bank kartasiga (Click / Payme orqali) avtomatik qaytariladi.
            </p>
          </section>

          <div className="pt-6 border-t border-line flex flex-wrap items-center justify-between gap-4 text-sm text-ink-3">
            <div className="flex items-center gap-2 text-green font-bold">
              <CheckCircle2 className="w-4 h-4" />
              <span>Texnik nosozlikda, 7 kun ichida</span>
            </div>
            <div className="flex items-center gap-4 font-bold">
              <Link to="/oferta" className="hover:text-ink transition-colors">Ommaviy oferta</Link>
              <Link to="/privacy" className="hover:text-ink transition-colors">Maxfiylik siyosati</Link>
              <Link to="/contacts" className="hover:text-ink transition-colors">Bog'lanish</Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

