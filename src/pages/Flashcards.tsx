import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../lib/i18n';
import { useToast } from '../components/Toast';
import { triggerHaptic } from '../lib/telegram-tma';
import { ArrowLeft, RotateCw, PlayCircle, Crown, ArrowRight, RefreshCw, Layers } from 'lucide-react';
import { cn } from '../lib/utils';

type Grade = 'again' | 'hard' | 'good' | 'easy';

interface Card {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
  box: number;
  isNew: boolean;
}

interface Stats { total: number; due: number; fresh: number; learned: number; nextDueAt: number | null }

// Server bilan bir xil Leitner jadvali (faqat ko'rsatish uchun; haqiqiy hisob serverda)
const MIN = 60_000, DAY = 24 * 60 * MIN;
const BOX_MS = [10 * MIN, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
function previewMs(box: number, grade: Grade): number {
  const nb = grade === 'again' ? 0 : grade === 'good' ? Math.min(5, box + 1) : grade === 'easy' ? Math.min(5, box + 2) : box;
  return grade === 'hard' ? Math.max(5 * MIN, BOX_MS[nb] / 2) : BOX_MS[nb];
}
function fmt(ms: number, lang: 'uz' | 'ru'): string {
  const u = lang === 'ru' ? { m: 'мин', h: 'ч', d: 'дн' } : { m: 'daq', h: 'soat', d: 'kun' };
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))} ${u.m}`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))} ${u.h}`;
  return `${Math.round(ms / DAY)} ${u.d}`;
}

export default function Flashcards() {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const { authFetch } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();

  const [title, setTitle] = useState('');
  const [cards, setCards] = useState<Card[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!quizId) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/quizzes/${quizId}/flashcards/session`);
      if (res.status === 402) { setLocked(true); return; }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
      const d = await res.json();
      setTitle(d.title);
      setCards(d.cards);
      setStats(d.stats);
      setIdx(0);
      setFlipped(false);
    } catch (e: any) {
      toast.error(e.message || t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => { load(); }, [load]);

  const grade = useCallback(async (g: Grade) => {
    const card = cards[idx];
    if (!card || busy) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/quizzes/${quizId}/flashcards/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questionId: card.id, grade: g }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
      triggerHaptic('impact', g === 'again' ? 'light' : 'medium');
      setFlipped(false);
      if (idx + 1 >= cards.length) {
        // sessiya tugadi: yangi statistikani olamiz
        const r2 = await authFetch(`/api/quizzes/${quizId}/flashcards/session?limit=1`);
        if (r2.ok) setStats((await r2.json()).stats);
        setIdx(cards.length);
      } else setIdx(idx + 1);
    } catch (e: any) {
      toast.error(e.message || t('common.error'));
    } finally {
      setBusy(false);
    }
  }, [cards, idx, busy, quizId]);

  // Klaviatura: Bo'shliq — aylantirish, 1–4 — baho
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') { e.preventDefault(); setFlipped((f) => !f); }
      else if (flipped && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) grade((['again', 'hard', 'good', 'easy'] as Grade[])[Number(e.code.slice(5)) - 1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flipped, grade]);

  if (locked) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="glass-card rounded-[2.5rem] p-8 border border-amber-500/40 shadow-2xl">
          <div className="w-16 h-16 rounded-3xl bg-amber-500/20 border-2 border-amber-500/50 text-amber-400 flex items-center justify-center mx-auto mb-5"><Crown className="w-8 h-8" /></div>
          <h2 className="text-2xl font-black text-white mb-2">{t('cards.title')}</h2>
          <p className="text-sm text-slate-300 mb-6">{t('paywall.needPlan', { plan: 'Sessiya Pro' })}</p>
          <button onClick={() => navigate('/pricing')} className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl flex items-center justify-center gap-2">
            <span>{t('paywall.cta')}</span><ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="flex justify-center items-center h-64" role="status" aria-label={t('common.loading')}><div className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" /></div>;
  }

  const finished = cards.length > 0 && idx >= cards.length;
  const card = cards[idx];

  return (
    <div className="max-w-3xl mx-auto w-full pt-4 pb-24 px-4">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-slate-400 hover:text-white bg-white/5 border border-white/10 px-4 py-2 rounded-full text-xs font-bold">
          <ArrowLeft className="w-3.5 h-3.5" /> {t('common.back')}
        </button>
        <Link to={`/quiz/${quizId}`} className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold">
          <PlayCircle className="w-3.5 h-3.5" /> {t('common.start')}
        </Link>
      </div>

      <div className="mb-4">
        <div className="flex items-center justify-between text-xs font-black text-slate-400 mb-2 uppercase tracking-wider gap-3">
          <span className="truncate text-white">{title}</span>
          {stats && (
            <span className="text-[10px] flex gap-2 shrink-0">
              <span className="text-amber-300">{t('cards.due', { n: stats.due })}</span>
              <span className="text-blue-300">{t('cards.new', { n: stats.fresh })}</span>
              <span className="text-emerald-300">{t('cards.learned', { n: stats.learned })}</span>
            </span>
          )}
        </div>
        <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={cards.length || 1} aria-valuenow={Math.min(idx, cards.length)}>
          <div className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 rounded-full transition-all" style={{ width: `${cards.length ? (Math.min(idx, cards.length) / cards.length) * 100 : 0}%` }} />
        </div>
      </div>

      {cards.length === 0 || finished ? (
        <div className="glass-card rounded-[2.5rem] p-10 text-center border border-white/10">
          <Layers className="w-10 h-10 text-emerald-400 mx-auto mb-4" />
          <h3 className="text-xl font-black text-white mb-2">{cards.length === 0 ? t('cards.empty') : t('cards.done')}</h3>
          {stats?.nextDueAt && <p className="text-sm text-slate-400 mb-5">{t('cards.next', { when: fmt(Math.max(0, stats.nextDueAt - Date.now()), lang) })}</p>}
          <button onClick={load} className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black uppercase tracking-wider">
            <RefreshCw className="w-4 h-4" /> {t('cards.more')}
          </button>
        </div>
      ) : (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label={t('cards.flip')}
            onClick={() => setFlipped((f) => !f)}
            onKeyDown={(e) => { if (e.key === 'Enter') setFlipped((f) => !f); }}
            className="w-full h-[360px] sm:h-[400px] cursor-pointer perspective-1000 mb-5 group select-none"
          >
            <div className={cn('w-full h-full relative duration-500 transform-style-3d transition-transform rounded-[2.5rem]', flipped && 'rotate-y-180')}>
              <div className="absolute inset-0 backface-hidden glass-card rounded-[2.5rem] p-7 md:p-9 flex flex-col justify-between border border-white/15 shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-blue-400 bg-blue-500/10 px-3 py-1 rounded-full border border-blue-500/20">{t('cards.question')}{card.isNew ? ' • NEW' : ''}</span>
                  <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1"><RotateCw className="w-3.5 h-3.5" /> {t('cards.flip')}</span>
                </div>
                <h2 className="text-lg sm:text-2xl font-black text-white leading-relaxed text-center my-auto">{card.question}</h2>
                <div className="text-center text-[11px] text-slate-500 font-bold uppercase tracking-widest">{idx + 1} / {cards.length}</div>
              </div>
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-gradient-to-br from-slate-900/95 via-indigo-950/90 to-blue-950/95 rounded-[2.5rem] p-7 md:p-9 flex flex-col justify-between border-2 border-emerald-500/50 shadow-2xl">
                <span className="self-start text-[10px] font-black uppercase tracking-widest text-emerald-400 bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-500/30">{t('cards.answer')}</span>
                <div className="text-center my-auto">
                  <span className="text-3xl font-black text-emerald-400 mb-2 block">{String.fromCharCode(65 + card.correctAnswer)}</span>
                  <h3 className="text-xl sm:text-2xl font-black text-white leading-relaxed">{card.options[card.correctAnswer]}</h3>
                  {card.explanation && <p className="text-xs text-slate-400 mt-3">{card.explanation}</p>}
                </div>
              </div>
            </div>
          </div>

          <div className={cn('grid grid-cols-4 gap-2 transition-opacity', flipped ? 'opacity-100' : 'opacity-30 pointer-events-none')}>
            {([
              ['again', 'bg-red-600/80 hover:bg-red-500'],
              ['hard', 'bg-orange-600/80 hover:bg-orange-500'],
              ['good', 'bg-blue-600/80 hover:bg-blue-500'],
              ['easy', 'bg-emerald-600/80 hover:bg-emerald-500'],
            ] as [Grade, string][]).map(([g, cls], i) => (
              <button key={g} disabled={!flipped || busy} onClick={() => grade(g)} className={cn('py-3 rounded-2xl text-white font-black text-[11px] uppercase tracking-wide flex flex-col items-center gap-0.5 active:scale-95 transition-all disabled:opacity-60', cls)}>
                <span>{t(`cards.${g}`)}</span>
                <span className="text-[10px] font-bold opacity-80 normal-case">{fmt(previewMs(card.box, g), lang)} · {i + 1}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
