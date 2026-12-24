import React from 'react';
import { Mail, Send, MapPin, Clock, ArrowLeft, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Contacts() {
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
                <Send className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">Bog'lanish va Rekvizitlar</h1>
                <p className="text-sm text-ink-3">QUIZGEN qo'llab-quvvatlash xizmati va rasmiy ma'lumotlar</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-card bg-paper border border-line flex items-start gap-4">
              <div className="p-3 rounded-btn bg-pen-soft border border-pen/30 text-link">
                <Send className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink mb-1">Telegram Bot</h3>
                <p className="text-sm text-ink-3 mb-2">Asosiy bot va savollar uchun</p>
                <a 
                  href="https://t.me/quizgenrobot" 
                  target="_blank" 
                  rel="noreferrer" 
                  className="text-sm font-bold text-link hover:underline"
                >
                  @quizgenrobot
                </a>
              </div>
            </div>

            <div className="p-5 rounded-card bg-paper border border-line flex items-start gap-4">
              <div className="p-3 rounded-btn bg-pen-soft border border-pen/30 text-link">
                <Mail className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink mb-1">Elektron Pochta</h3>
                <p className="text-sm text-ink-3 mb-2">Rasmiy murojaatlar uchun</p>
                <a 
                  href="mailto:support@quizgen.uz" 
                  className="text-sm font-bold text-link hover:underline"
                >
                  support@quizgen.uz
                </a>
              </div>
            </div>

            <div className="p-5 rounded-card bg-paper border border-line flex items-start gap-4">
              <div className="p-3 rounded-btn bg-marker-soft border border-marker text-ink">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink mb-1">Ish Vaqti</h3>
                <p className="text-sm text-ink-3 mb-2">Onlayn avtomatlashgan tizim</p>
                <span className="text-sm font-bold text-ink">24/7 (Dam olish kunlarisiz)</span>
              </div>
            </div>

            <div className="p-5 rounded-card bg-paper border border-line flex items-start gap-4">
              <div className="p-3 rounded-btn bg-green-soft border border-green-line/40 text-green">
                <MapPin className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink mb-1">Manzil</h3>
                <p className="text-sm text-ink-3 mb-2">O'zbekiston Respublikasi</p>
                <span className="text-sm font-bold text-green">Toshkent shahri</span>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-line flex flex-wrap items-center justify-between gap-4 text-sm text-ink-3">
            <div className="flex items-center gap-2 text-link font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>Tezkor texnik yordam</span>
            </div>
            <div className="flex items-center gap-4 font-bold">
              <Link to="/oferta" className="hover:text-ink transition-colors">Ommaviy oferta</Link>
              <Link to="/privacy" className="hover:text-ink transition-colors">Maxfiylik siyosati</Link>
              <Link to="/refund" className="hover:text-ink transition-colors">Pulni qaytarish</Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

