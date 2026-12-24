import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import { 
  User, Send, Crown, Flame, Zap, ShieldCheck, LogOut, 
  Award, BookOpen, Clock, Layers, Sparkles, TrendingUp, 
  CheckCircle2, AlertCircle, ChevronRight, Settings, Globe
} from 'lucide-react';
import { cn } from '../lib/utils';

export default function Profile() {
  const { user, subscription, logout, authFetch } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadStats() {
      if (!user) return;
      try {
        const res = await authFetch('/api/users/me/stats');
        if (res.ok) {
          const data = await res.json();
          setStats(data.stats || null);
        }
      } catch (e) {
        console.warn("Stats load error:", e);
      } finally {
        setLoading(false);
      }
    }
    loadStats();
  }, [user]);

  if (!user) return null;

  const isPro = subscription?.is_active;
  // Kartochkalar va muharrir Start tarifida yopiq (entitlements.ts)
  const hasStudyTools = !!isPro && (subscription?.plan === 'pro' || subscription?.plan === 'master');
  const planName = subscription?.plan === 'master' ? 'Grand Master' : subscription?.plan === 'pro' ? 'Sessiya Pro' : subscription?.plan === 'start' ? 'Talaba Start' : 'Oddiy (Bepul)';
  const daysLeft = subscription?.days_left || 0;

  const xp = stats?.xp || user.xp || 0;
  const streak = stats?.streak_days || user.streak_days || 1;
  const rankTitle = stats?.rank_title || 'Yangi talaba';
  const rankLevel = stats?.rank_level || 1;
  const nextLevelXp = stats?.next_level_xp || 100;
  const xpPercent = Math.min(100, Math.round((xp / nextLevelXp) * 100));

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Profil Header Kartochkasi */}
      <div className="p-6 sm:p-8 rounded-card bg-paper border border-line relative overflow-hidden flex flex-col sm:flex-row items-center sm:items-start justify-between gap-6 text-center sm:text-left">
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="relative">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt="Avatar"
                className="w-20 h-20 rounded-card border-2 border-pen/30 object-cover"
              />
            ) : (
              <div className="w-20 h-20 rounded-card bg-pen flex items-center justify-center font-extrabold text-2xl text-on-pen">
                {user.displayName ? user.displayName[0].toUpperCase() : 'Q'}
              </div>
            )}
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-pen flex items-center justify-center border-2 border-paper">
              <Send className="w-3 h-3 text-on-pen fill-current" />
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-ink">
                {user.displayName || 'Foydalanuvchi'}
              </h1>
              {isPro && (
                <span className="px-2 py-0.5 rounded-md bg-marker-soft text-ink text-sm font-bold border border-marker">
                  PRO
                </span>
              )}
            </div>
            <p className="text-sm text-link font-bold flex items-center justify-center sm:justify-start gap-1">
              {user.username ? `@${user.username}` : `ID: ${user.uid}`}
            </p>
            <p className="text-sm text-ink-3">
              Telegram orqali avtorizatsiya qilingan
            </p>
          </div>
        </div>

        {/* Chiqish tugmasi */}
        <button
          onClick={logout}
          className="px-4 py-2 rounded-btn bg-paper hover:bg-red-soft hover:text-red border border-line text-ink-3 text-sm font-bold flex items-center gap-1.5 transition-colors min-h-11"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Chiqish</span>
        </button>
      </div>

      {/* Gamifikatsiya & Daraja */}
      <div className="p-6 rounded-card bg-paper border border-line space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-ink" />
            <div>
              <span className="text-sm text-ink-3 font-bold">Daraja va Natijalar</span>
              <h3 className="text-base font-extrabold text-ink">{rankTitle} (Lv. {rankLevel})</h3>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-marker-soft border border-marker text-ink text-sm font-extrabold">
              <Flame className="w-4 h-4 fill-current" />
              <span>{streak} kun streak</span>
            </div>
            <div className="px-3 py-1.5 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-extrabold">
              <span>{xp} XP</span>
            </div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-sm font-bold text-ink-3">
            <span>Keyingi darajagacha:</span>
            <span>{xp} / {nextLevelXp} XP ({xpPercent}%)</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-line overflow-hidden border border-line">
            <div
              className="h-full rounded-full bg-pen transition-[width]"
              style={{ width: `${xpPercent}%` }}
            />
          </div>
        </div>

        {/* Statistika raqamlari */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <div className="p-3 rounded-btn bg-paper border border-line text-center">
            <span className="text-sm text-ink-3 block">Topshirilgan</span>
            <span className="text-lg font-extrabold text-ink">{stats?.total_attempts || 0} ta</span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line text-center">
            <span className="text-sm text-ink-3 block">O'rtacha ball</span>
            <span className="text-lg font-extrabold text-green">{stats?.avg_percentage || 0}%</span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line text-center">
            <span className="text-sm text-ink-3 block">Eng yuqori ball</span>
            <span className="text-lg font-extrabold text-ink">{stats?.best_score || 0}%</span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line text-center">
            <span className="text-sm text-ink-3 block">Yaratilgan</span>
            <span className="text-lg font-extrabold text-link">{stats?.total_quizzes_created || 0} ta</span>
          </div>
        </div>
      </div>

      {/* Obuna Kartochkasi */}
      <div className="p-6 rounded-card bg-paper border border-line space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={cn(
              "p-3 rounded-btn border",
              isPro ? "bg-marker-soft text-ink border-marker" : "bg-paper text-ink-3 border-line"
            )}>
              <Crown className="w-6 h-6 fill-current" />
            </div>
            <div>
              <span className="text-sm text-ink-3 font-bold">Obuna Holati</span>
              <h3 className="text-lg font-extrabold text-ink">{planName}</h3>
              <p className="text-sm text-ink-3">
                {isPro ? `Amal qilish muddati: ${daysLeft} kun qoldi` : "Bepul cheklangan rejim"}
              </p>
            </div>
          </div>

          <Link
            to="/pricing"
            className={cn(
              "py-2.5 px-5 rounded-btn font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11",
              isPro
                ? "bg-marker-soft border border-marker text-ink hover:bg-marker-soft"
                : "bg-pen hover:opacity-90 text-on-pen"
            )}
          >
            <Crown className="w-3.5 h-3.5" />
            <span>{isPro ? "Tarifni uzaytirish" : "Tarifni oshirish"}</span>
          </Link>
        </div>

        {/* Imkoniyatlar ro'yxati */}
        <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          <div className="p-3 rounded-btn bg-paper border border-line flex items-center justify-between">
            <span className="text-ink-3">HEMIS Word/TXT yuklash:</span>
            <span className="font-bold text-green">Bepul</span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line flex items-center justify-between">
            <span className="text-ink-3">Kunlik AI test kvotasi:</span>
            <span className="font-bold text-link">
              {subscription?.ai_tests_today || 0} ta ishlatildi
            </span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line flex items-center justify-between">
            <span className="text-ink-3">Kartochkalar:</span>
            <span className={cn("font-bold", hasStudyTools ? "text-green" : "text-ink-3")}>
              {hasStudyTools ? "Ochiq" : "Pro tarifda"}
            </span>
          </div>
          <div className="p-3 rounded-btn bg-paper border border-line flex items-center justify-between">
            <span className="text-ink-3">Test Muharriri (Editor):</span>
            <span className={cn("font-bold", hasStudyTools ? "text-green" : "text-ink-3")}>
              {hasStudyTools ? "Ochiq" : "Pro tarifda"}
            </span>
          </div>
        </div>
      </div>

      {/* Tezkor havolalar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link
          to="/library"
          className="p-4 rounded-btn bg-paper border border-line hover:border-pen transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-pen-soft text-link">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-extrabold text-sm text-ink group-hover:text-link transition-colors">
                Kutubxonam
              </h4>
              <p className="text-sm text-ink-3">Mening va saqlangan testlarim</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-3 group-hover:text-ink transition-colors" />
        </Link>

        <Link
          to="/history"
          className="p-4 rounded-btn bg-paper border border-line hover:border-pen transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-pen-soft text-link">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-extrabold text-sm text-ink group-hover:text-link transition-colors">
                Urinishlar Tarixi
              </h4>
              <p className="text-sm text-ink-3">Barcha topshirilgan testlar tahlili</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-3 group-hover:text-ink transition-colors" />
        </Link>
      </div>
    </div>
  );
}

