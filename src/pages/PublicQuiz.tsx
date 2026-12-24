import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  PlayCircle, Layers, Share2, Copy, Trophy, CheckCircle2, 
  ArrowLeft, Eye, Calendar, Sparkles, BookOpen, AlertCircle, ExternalLink 
} from 'lucide-react';
import { cn } from '../lib/utils';

interface PublicQuizData {
  id: string;
  title: string;
  category: string;
  visibility: 'public' | 'private' | 'unlisted';
  status: string;
  slug?: string;
  total_questions?: number;
  views_count?: number;
  author_name?: string;
  author_username?: string;
  created_at?: string;
}

interface LeaderboardEntry {
  user_id: string;
  first_name: string;
  username?: string;
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds?: number;
  completed_at: string;
}

export default function PublicQuiz() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading, authFetch } = useAuth();

  const [quiz, setQuiz] = useState<PublicQuizData | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function loadQuiz() {
      if (!slug || authLoading) return; // egasi o'z yopiq testini ko'rishi uchun avval sessiya aniqlanadi
      setLoading(true);
      setError(null);
      try {
        const res = await authFetch(`/api/quizzes/slug/${encodeURIComponent(slug)}`);
        const data = await res.json();

        if (res.ok && data.quiz) {
          setQuiz(data.quiz);

          // Leaderboard yuklash
          try {
            const lbRes = await authFetch(`/api/quizzes/${data.quiz.id}/leaderboard?limit=5`);
            if (lbRes.ok) {
              const lbData = await lbRes.json();
              setLeaderboard(lbData.leaderboard || []);
            }
          } catch (_) {}
        } else {
          setError(data.error || "Test topilmadi yoki yopiq holatda");
        }
      } catch (err: any) {
        setError("Server bilan ulanishda xatolik yuz berdi");
      } finally {
        setLoading(false);
      }
    }

    loadQuiz();
  }, [slug, authLoading]);

  function handleCopyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function getTelegramShareUrl() {
    if (!quiz) return '';
    const text = `QUIZGEN test: "${quiz.title}"\nSavollar: ${quiz.total_questions || 0} ta\nBu yerda yeching:`;
    return `https://t.me/share/url?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(text)}`;
  }

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-ink-3">
        <div className="w-8 h-8 rounded-full border-2 border-pen border-t-transparent animate-spin"></div>
        <p className="text-sm font-bold">Test yuklanmoqda...</p>
      </div>
    );
  }

  if (error || !quiz) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <div className="p-4 rounded-card bg-red-soft border border-red-line/40 text-red inline-flex mb-4">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-extrabold text-ink mb-2">Test topilmadi</h2>
        <p className="text-sm sm:text-base text-ink-3 mb-6">
          {error || "Ushbu havola eskirgan yoki test muallifi tomonidan o'chirilgan bo'lishi mumkin."}
        </p>
        <Link
          to="/library"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm transition-colors min-h-11"
        >
          <BookOpen className="w-4 h-4" />
          <span>Kutubxonaga qaytish</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Orqaga qaytish */}
      <Link 
        to="/library" 
        className="inline-flex items-center gap-2 text-sm font-bold text-ink-3 hover:text-ink transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kutubxonaga qaytish</span>
      </Link>

      {/* Asosiy Kartochka */}
      <div className="p-6 sm:p-8 rounded-card bg-paper border border-line relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-3 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold px-3 py-1 rounded-full bg-pen-soft text-link border border-pen/30">
                {quiz.category || 'Umumiy'}
              </span>
              <span className="text-sm text-ink-3 flex items-center gap-1">
                <Eye className="w-3.5 h-3.5" /> {quiz.views_count || 0} marta ko'rilgan
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight leading-snug">
              {quiz.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 text-sm text-ink-3 pt-1">
              <span className="font-bold text-ink-2">
                {quiz.total_questions || 0} ta savol
              </span>
              <span>•</span>
              <span>
                Muallif: <b className="text-ink-2">{quiz.author_name || 'HEMIS'}</b>
              </span>
              {quiz.created_at && (
                <>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {new Date(quiz.created_at).toLocaleDateString()}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Harakatlar */}
          <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 w-full md:w-auto">
            <button
              onClick={() => navigate(`/quiz/${quiz.id}`)}
              className="py-3 px-6 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
            >
              <PlayCircle className="w-5 h-5" />
              <span>Testni Boshlash</span>
            </button>

            <button
              onClick={() => navigate(`/flashcards/${quiz.id}`)}
              className="py-2.5 px-4 rounded-btn bg-paper hover:bg-pen-soft border border-line text-ink-2 hover:text-ink font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
            >
              <Layers className="w-4 h-4" />
              <span>3D Flashcardlar</span>
            </button>
          </div>
        </div>

        {/* Ulashish qatori */}
        <div className="mt-8 pt-6 border-t border-line flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-bold text-ink-3">
            Ushbu testni do'stlaringiz bilan ulashing:
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyLink}
              className="px-3.5 py-1.5 rounded-xl bg-paper hover:bg-pen-soft border border-line text-ink-2 text-sm font-bold flex items-center gap-1.5 transition-colors min-h-11"
            >
              {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-green" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Nusxalandi!" : "Havolani nusxalash"}</span>
            </button>
            <a
              href={getTelegramShareUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl bg-pen-soft hover:bg-pen-soft border border-pen/30 text-link text-sm font-bold flex items-center gap-1.5 transition-colors min-h-11"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Telegram</span>
            </a>
          </div>
        </div>
      </div>

      {/* Leaderboard (Peshqadamlar) */}
      {leaderboard.length > 0 && (
        <div className="p-6 rounded-card bg-paper border border-line">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-ink" />
              <h2 className="text-base font-extrabold text-ink">Eng yaxshi natijalar (Top 5)</h2>
            </div>
          </div>

          <div className="space-y-2">
            {leaderboard.map((entry, i) => (
              <div
                key={i}
                className={cn(
                  "p-3 rounded-btn border flex items-center justify-between transition-colors",
                  i === 0 && "bg-marker-soft border-marker text-ink",
                  i === 1 && "bg-desk border-line text-ink-2",
                  i === 2 && "bg-desk border-line text-ink-2",
                  i > 2 && "bg-paper border-line text-ink-3"
                )}
              >
                <div className="flex items-center gap-3">
                  <span className="w-6 text-center font-mono font-bold text-sm">
                    {i + 1}
                  </span>
                  <div>
                    <span className="font-extrabold text-sm text-ink">
                      {entry.first_name}
                    </span>
                    {entry.username && (
                      <span className="text-sm text-ink-3 ml-1.5">
                        @{entry.username}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right">
                  <span className="font-bold text-sm text-green">
                    {entry.percentage}%
                  </span>
                  <span className="text-sm text-ink-3 ml-2">
                    ({entry.score}/{entry.total})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

