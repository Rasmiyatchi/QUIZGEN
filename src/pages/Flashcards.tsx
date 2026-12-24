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
        <div className="bg-paper border rounded-card p-8 border-marker">
          <div className="w-16 h-16 rounded-card bg-marker-soft border-2 border-marker text-ink flex items-center justify-center mx-auto mb-5"><Crown className="w-8 h-8" /></div>
          <h2 className="text-2xl font-extrabold text-ink mb-2">{t('cards.title')}</h2>
          <p className="text-base text-ink-2 mb-6">{t('paywall.needPlan', { plan: 'Sessiya Pro' })}</p>
          <button onClick={() => navigate('/pricing')} className="w-full py-3.5 bg-marker text-on-marker font-bold text-sm rounded-btn flex items-center justify-center gap-2">
            <span>{t('paywall.cta')}</span><ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="flex justify-center items-center h-64" role="status" aria-label={t('common.loading')}><div className="w-8 h-8 rounded-full border-2 border-pen border-t-transparent animate-spin" /></div>;
  }

  const finished = cards.length > 0 && idx >= cards.length;
  const card = cards[idx];

  return (
    <div className="max-w-3xl mx-auto w-full pt-4 pb-24 px-4">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-ink-3 hover:text-ink bg-paper border border-line px-4 py-2 rounded-full text-sm font-bold min-h-11">
          <ArrowLeft className="w-3.5 h-3.5" /> {t('common.back')}
        </button>
        <Link to={`/quiz/${quizId}`} className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-pen hover:opacity-90 text-on-pen text-sm font-bold min-h-11">
          <PlayCircle className="w-3.5 h-3.5" /> {t('common.start')}
        </Link>
      </div>

      <div className="mb-4">
        <div className="flex items-center justify-between text-sm font-bold text-ink-3 mb-2 gap-3">
          <span className="truncate text-ink">{title}</span>
          {stats && (
            <span className="text-sm flex gap-2 shrink-0">
              <span className="text-ink">{t('cards.due', { n: stats.due })}</span>
              <span className="text-link">{t('cards.new', { n: stats.fresh })}</span>
              <span className="text-green">{t('cards.learned', { n: stats.learned })}</span>
            </span>
          )}
        </div>
        <div className="h-1.5 w-full bg-line rounded-full overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={cards.length || 1} aria-valuenow={Math.min(idx, cards.length)}>
          <div className="h-full bg-pen rounded-full transition-[width]" style={{ width: `${cards.length ? (Math.min(idx, cards.length) / cards.length) * 100 : 0}%` }} />
        </div>
      </div>

      {cards.length === 0 || finished ? (
        <div className="bg-paper border rounded-card p-10 text-center border-line">
          <Layers className="w-10 h-10 text-green mx-auto mb-4" />
          <h3 className="text-xl font-extrabold text-ink mb-2">{cards.length === 0 ? t('cards.empty') : t('cards.done')}</h3>
          {stats?.nextDueAt && <p className="text-base text-ink-3 mb-5">{t('cards.next', { when: fmt(Math.max(0, stats.nextDueAt - Date.now()), lang) })}</p>}
          <button onClick={load} className="inline-flex items-center gap-2 px-5 py-3 rounded-btn bg-pen hover:opacity-90 text-on-pen text-sm font-bold min-h-11">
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
            className="w-full h-[360px] sm:h-[400px] cursor-pointer perspective-[1000px] mb-5 group select-none"
          >
            <div className={cn('w-full h-full relative transform-style-3d transition-transform duration-500 rounded-card', flipped && 'rotate-y-180')}>
              <div className="absolute inset-0 backface-hidden bg-paper border rounded-card p-7 md:p-9 flex flex-col justify-between border-line">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-link bg-pen-soft px-3 py-1 rounded-full border border-pen/30 whitespace-nowrap">{t('cards.question')}{card.isNew ? ' • NEW' : ''}</span>
                  <span className="text-sm font-bold text-ink-3 flex items-center gap-1"><RotateCw className="w-3.5 h-3.5" /> {t('cards.flip')}</span>
                </div>
                <h2 className="text-lg sm:text-2xl font-extrabold text-ink leading-relaxed text-center my-auto">{card.question}</h2>
                <div className="text-center text-sm text-ink-3 font-bold">{idx + 1} / {cards.length}</div>
              </div>
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-desk rounded-card p-7 md:p-9 flex flex-col justify-between border-2 border-green-line/40">
                <span className="self-start text-sm font-bold text-green bg-green-soft px-3 py-1 rounded-full border border-green-line/40">{t('cards.answer')}</span>
                <div className="text-center my-auto">
                  <span className="text-3xl font-extrabold text-green mb-2 block">{String.fromCharCode(65 + card.correctAnswer)}</span>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-ink leading-relaxed">{card.options[card.correctAnswer]}</h3>
                  {card.explanation && <p className="text-sm text-ink-3 mt-3">{card.explanation}</p>}
                </div>
              </div>
            </div>
          </div>

          <div className={cn('grid grid-cols-4 gap-2 transition-opacity', flipped ? 'opacity-100' : 'opacity-30 pointer-events-none')}>
            {([
              ['again', 'bg-red-solid text-on-pen hover:opacity-90'],
              ['hard', 'bg-marker text-on-marker hover:opacity-90'],
              ['good', 'bg-pen text-on-pen hover:opacity-90'],
              ['easy', 'bg-green-solid text-on-pen hover:opacity-90'],
            ] as [Grade, string][]).map(([g, cls], i) => (
              <button key={g} disabled={!flipped || busy} onClick={() => grade(g)} className={cn('py-3 rounded-btn font-bold text-sm flex flex-col items-center gap-0.5 transition-colors disabled:opacity-60', cls)}>
                <span>{t(`cards.${g}`)}</span>
                <span className="text-sm font-bold ">{fmt(previewMs(card.box, g), lang)} · {i + 1}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
