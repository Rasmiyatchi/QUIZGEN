import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Crown, Sparkles, Lock, ArrowRight, X } from 'lucide-react';
import { cn } from '../lib/utils';

interface PaywallProps {
  feature: 'editor' | 'flashcards' | 'export_formats' | 'wrong_only' | 'priority';
  requiredPlan?: 'pro' | 'master';
  title?: string;
  description?: string;
  children: React.ReactNode;
}

export function Paywall({
  feature,
  requiredPlan = 'pro',
  title,
  description,
  children
}: PaywallProps) {
  const { subscription } = useAuth();
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);

  const planLevels: Record<string, number> = { free: 0, start: 1, pro: 2, master: 3 };
  const currentLevel = planLevels[subscription.plan] || 0;
  const requiredLevel = planLevels[requiredPlan] || 2;
  const hasAccess = subscription.is_active && currentLevel >= requiredLevel;

  if (hasAccess) {
    return <>{children}</>;
  }

  const defaultTitles: Record<string, string> = {
    editor: "Test Muharriri (Editor)",
    flashcards: "Kartochkalar",
    export_formats: "Barcha Formatlarda Eksport",
    wrong_only: "Faqat Xatolar Ustida Ishlash",
    priority: "VIP Ustuvor Tezlik"
  };

  const defaultDescriptions: Record<string, string> = {
    editor: "Savollarni tahrirlash, qo'shish va HEMIS shablonida yuklab olish uchun Sessiya Pro tarifi talab etiladi.",
    flashcards: "Savollarni yodlash kartochkalariga aylantirish Sessiya Pro tarifida mavjud.",
    export_formats: "Testni fayl qilib yuklab olish pullik tarifda ochiq.",
    wrong_only: "Faqat xato javob berilgan savollarni qayta ishlash pullik tariflarda ochiq.",
    priority: "Bu imkoniyat pullik tarifda ochiq."
  };

  return (
    <>
      <div 
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setShowModal(true);
        }}
        className="relative group cursor-pointer"
        title="Ushbu imkoniyat pullik tarifda ochiq"
      >
        <div className="pointer-events-none opacity-60">
          {children}
        </div>
        <div className="absolute inset-0 rounded-btn flex items-center justify-center border-2 border-dashed border-marker bg-paper/70">
          <div className="flex items-center gap-2 bg-marker text-on-marker font-bold text-sm px-3.5 py-1.5 rounded-full">
            <Lock className="w-3.5 h-3.5 stroke-[3]" />
            <span>{requiredPlan.toUpperCase()} tarifida</span>
          </div>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 md:p-8 max-w-sm w-full border-marker text-center relative overflow-hidden">
            <div className="w-16 h-16 rounded-card bg-marker-soft border-2 border-marker text-ink flex items-center justify-center mx-auto mb-4">
              <Crown className="w-8 h-8" />
            </div>

            <span className="text-sm font-bold text-ink bg-marker-soft px-3 py-1 rounded-full border border-marker mb-3 inline-block">
              {requiredPlan.toUpperCase()} tarifida ochiladi
            </span>

            <h3 className="text-xl font-extrabold text-ink mb-2">
              {title || defaultTitles[feature] || "Maxsus Imkoniyat"}
            </h3>

            <p className="text-sm text-ink-2 leading-relaxed mb-6 font-medium">
              {description || defaultDescriptions[feature]}
            </p>

            <button
              onClick={() => {
                setShowModal(false);
                navigate('/pricing');
              }}
              className="w-full py-4 bg-marker text-on-marker font-bold text-sm rounded-btn flex items-center justify-center gap-2 mb-3 transition-colors"
            >
              <span>Tariflarni ko'rish</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              onClick={() => setShowModal(false)}
              className="text-sm font-bold text-ink-3 hover:text-ink"
            >
              Yopish
            </button>
          </div>
        </div>
      )}
    </>
  );
}

