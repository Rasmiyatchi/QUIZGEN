import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import { LogOut, Flame, Sparkles, Send, ShieldCheck, Zap, Crown, BookOpen, PlusCircle } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '../lib/utils';
import { useI18n } from '../lib/i18n';
import { loginPath } from '../lib/return-to';

/** Kirmagan odam ko'radigan sahifalar. Bosh sahifaning o'z sarlavhasi bor. */
const GUEST_PAGES = /^\/(library|pricing|q\/)/;

function GuestNavbar({ next }: { next: string }) {
  const { t } = useI18n();
  const link = 'px-3 py-1.5 rounded-full text-xs font-bold text-slate-300 hover:text-white';
  return (
    <header className="h-16 flex items-center justify-between gap-2 px-4 sm:px-8 z-40 sticky top-0 bg-slate-950 border-b border-white/10">
      <Link to="/" className="font-black text-white tracking-tight">QUIZGEN</Link>
      <nav className="flex items-center gap-1">
        <Link to="/library" className={link}>{t('nav.library')}</Link>
        <Link to="/pricing" className={link}>{t('nav.pricing')}</Link>
        <Link to={loginPath(next)} className="px-4 py-2 rounded-full text-xs font-black bg-blue-600 hover:bg-blue-500 text-white">{t('landing.login')}</Link>
      </nav>
    </header>
  );
}

export default function Navbar() {
  const { user, loading, subscription, logout } = useAuth();
  const { lang, setLang, t } = useI18n();
  const location = useLocation();

  if (!user) return !loading && GUEST_PAGES.test(location.pathname) ? <GuestNavbar next={location.pathname + location.search} /> : null;

  const isPro = subscription?.is_active;
  const planName = subscription?.plan === 'master' ? 'Grand Master' : subscription?.plan === 'pro' ? 'Sessiya Pro' : subscription?.plan === 'start' ? 'Talaba Start' : null;

  return (
    <header className="h-[72px] flex items-center justify-between px-4 sm:px-8 z-40 sticky top-0 bg-[#0c121e]/70 backdrop-blur-2xl border-b border-white/[0.07]">
      {/* Profil Ma'lumotlari */}
      <Link to="/profile" className="flex items-center gap-3 hover:opacity-85 transition-opacity">
        <div className="relative">
          {user.photoURL ? (
            <img 
              src={user.photoURL} 
              alt="Avatar" 
              className="w-10 h-10 rounded-2xl border-2 border-blue-500/40 shadow-lg shadow-blue-500/20 object-cover" 
            />
          ) : (
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-sm font-black text-white border border-white/20 shadow-md shadow-blue-500/20">
              {user.displayName ? user.displayName[0].toUpperCase() : 'Q'}
            </div>
          )}
          <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-blue-500 flex items-center justify-center border-2 border-[#0c121e] shadow-sm">
            <Send className="w-2 h-2 text-white fill-current" />
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
            <span className="font-extrabold text-sm text-slate-100 leading-tight">
              {user.displayName || 'Foydalanuvchi'}
            </span>
            {isPro && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[9px] font-black uppercase tracking-wider border border-amber-500/30">
                PRO
              </span>
            )}
          </div>
          <span className="text-[11px] text-blue-400 font-bold flex items-center gap-1">
            {user.username ? `@${user.username}` : "Telegram User"}
          </span>
        </div>
      </Link>
      
      {/* Badjlar va Chiqish */}
      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* Til almashtirish (uz / ru) */}
        <button
          onClick={() => setLang(lang === 'uz' ? 'ru' : 'uz')}
          aria-label={t('lang.switch')}
          title={t('lang.switch')}
          className="px-2.5 py-1.5 rounded-full text-[11px] font-black bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08] uppercase"
        >
          {lang === 'uz' ? 'RU' : 'UZ'}
        </button>
        {/* Test yaratish tugmasi */}
        <Link
          to="/create"
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-600/30 transition-all"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          <span>{t('nav.create')}</span>
        </Link>
        {/* Admin panel tugmasi */}
        {(user.role === 'admin' || user.role === 'superadmin') && (
          <Link
            to="/admin"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-red-500/20 border border-red-500/40 text-red-300 hover:bg-red-500/30 transition-all shadow-sm shadow-red-500/20"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-red-400" />
            <span className="hidden sm:inline">Admin Panel</span>
            <span className="sm:hidden">Admin</span>
          </Link>
        )}

        {/* Kutubxona tugmasi */}
        <Link
          to="/library"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08] transition-all"
        >
          <BookOpen className="w-3.5 h-3.5 text-blue-400" />
          <span className="hidden sm:inline">{t('nav.library')}</span>
        </Link>

        {/* Premium / Tariflar tugmasi */}
        <Link 
          to="/pricing"
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black transition-all",
            isPro 
              ? "bg-amber-500/15 border border-amber-500/30 text-amber-400 hover:bg-amber-500/25"
              : "bg-gradient-to-r from-blue-600/30 to-purple-600/30 border border-blue-500/40 text-blue-300 hover:scale-105 shadow-sm shadow-blue-500/20"
          )}
        >
          <Crown className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          <span>{isPro ? planName : '💎 Tariflar'}</span>
        </Link>

        {/* Kunlik Seriya / XP (M5 — Real Gamifikatsiya) */}
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-black shadow-inner">
          <div className="flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 fill-current animate-bounce" />
            <span>{user?.streak_days && user.streak_days > 0 ? `${user.streak_days} kun` : "1 kun"}</span>
          </div>
          {user?.xp !== undefined && (
            <span className="text-[10px] bg-amber-500/20 px-1.5 py-0.5 rounded-md text-amber-300">
              {user.xp} XP
            </span>
          )}
        </div>

        {/* HEMIS Status */}
        <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs font-extrabold">
          <Zap className="w-3 h-3 fill-current" />
          <span>HEMIS: Bepul</span>
        </div>

        {/* Chiqish */}
        <button 
          onClick={logout}
          className="text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors p-2.5 rounded-2xl border border-white/5 bg-white/[0.03]"
          title="Tizimdan chiqish"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
