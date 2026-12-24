import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { 
  Loader2, Calendar, ChevronRight, PlayCircle, Award, Layers, 
  Trash2, Edit3, BarChart3, Clock, CheckCircle2, Flame, Sparkles, AlertTriangle, X
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';

interface AttemptMeta {
  id: string;
  quiz_id?: string;
  quizId?: string;
  quiz_title?: string;
  mode?: string;
  score: number;
  total: number;
  percentage: number;
  completed_at?: string;
  time_spent_seconds?: number;
}

interface QuizMeta {
  id: string;
  title: string;
  total_questions?: number;
  totalQuestions?: number;
  source_type?: string;
  created_at?: string;
  createdAt?: string;
}

interface UserStatsData {
  total_attempts: number;
  total_quizzes_created: number;
  avg_percentage: number;
  best_score: number;
  streak_days: number;
  xp: number;
  rank_title: string;
  rank_level: number;
  next_level_xp: number;
}

export default function History() {
  const { user, authFetch } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<'attempts' | 'quizzes'>('attempts');
  const [attempts, setAttempts] = useState<AttemptMeta[]>([]);
  const [quizzes, setQuizzes] = useState<QuizMeta[]>([]);
  const [stats, setStats] = useState<UserStatsData | null>(null);
  const [loading, setLoading] = useState(true);

  // O'chirish modal holati (Rule 8: alert/confirm ishlatilmaydi)
  const [deleteConfirmQuiz, setDeleteConfirmQuiz] = useState<QuizMeta | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    async function loadData() {
      if (!user) return;
      try {
        // 1. Urinishlarni yuklash (Server API)
        try {
          const aRes = await authFetch('/api/attempts');
          if (aRes.ok) {
            const aData = await aRes.json();
            if (aData.attempts) {
              setAttempts(aData.attempts);
            }
          }
        } catch (e) {
          console.warn("Attempts API xatosi:", e);
        }

        // 2. Testlarni yuklash
        try {
          const qRes = await authFetch('/api/quizzes');
          if (qRes.ok) {
            const qData = await qRes.json();
            if (qData.quizzes) {
              setQuizzes(qData.quizzes);
            }
          }
        } catch (e) {
          console.warn("Quizzes API xatosi:", e);
        }

        // 3. Foydalanuvchi statistika va gamifikatsiya ma'lumotlari
        try {
          const sRes = await authFetch('/api/users/me/stats');
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData.stats) {
              setStats(sData.stats);
            }
          }
        } catch (e) {
          console.warn("Stats API xatosi:", e);
        }

      } catch (err) {
        console.error("History load error:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [user]);

  const confirmDelete = async () => {
    if (!deleteConfirmQuiz) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/quizzes/${deleteConfirmQuiz.id}`, { method: 'DELETE' });
      if (res.ok) {
        setQuizzes(quizzes.filter(q => q.id !== deleteConfirmQuiz.id));
        setDeleteConfirmQuiz(null);
      }
    } catch (e) {
      console.error("Delete quiz error:", e);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-link" />
      </div>
    );
  }

  const totalCompleted = stats?.total_attempts ?? attempts.length;
  const avgScore = stats?.avg_percentage ?? (totalCompleted > 0
    ? Math.round(attempts.reduce((acc, curr) => acc + (curr.percentage || 0), 0) / totalCompleted)
    : 0);
  const bestScore = stats?.best_score ?? (totalCompleted > 0
    ? Math.max(...attempts.map(a => a.percentage || 0))
    : 0);

  const streakDays = stats?.streak_days ?? user?.streak_days ?? 1;
  const xp = stats?.xp ?? user?.xp ?? 0;
  const rankTitle = stats?.rank_title || 'Yangi talaba';

  return (
    <div className="max-w-4xl mx-auto px-4 pb-24 pt-4">
      {/* Profil Gamifikatsiya Bar */}
      <div className="bg-paper border rounded-card p-5 border-line mb-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-btn bg-marker text-on-marker flex items-center justify-center font-extrabold text-xl">
            <Flame className="w-8 h-8 fill-current" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold text-ink">{user?.displayName || 'Talaba'}</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-pen-soft text-link font-extrabold text-sm border border-pen/30">
                {rankTitle}
              </span>
            </div>
            <p className="text-sm text-ink-3 mt-0.5">
              Daraja: <b className="text-ink">{stats?.rank_level || 1}</b> • Jami tajriba: <b className="text-ink">{xp} XP</b>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-center px-4 py-2 rounded-btn bg-marker-soft border border-marker">
            <span className="text-sm text-ink font-bold block">Seriya</span>
            <span className="text-xl font-extrabold text-ink flex items-center justify-center gap-1">
              <Flame className="w-4 h-4 text-ink fill-current" /> {streakDays} kun
            </span>
          </div>

          <div className="text-center px-4 py-2 rounded-btn bg-pen-soft border border-pen/30">
            <span className="text-sm text-link font-bold block">Testlar</span>
            <span className="text-xl font-extrabold text-ink">{stats?.total_quizzes_created ?? quizzes.length} ta</span>
          </div>
        </div>
      </div>

      {/* 3 ta Katta Statistika Kartasi */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-8">
        <div className="bg-paper border rounded-card p-5 border-pen/30 flex items-center gap-4">
          <div className="w-12 h-12 rounded-btn bg-pen-soft border border-pen/30 text-link flex items-center justify-center font-bold">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-ink block leading-tight">{totalCompleted}</span>
            <span className="text-sm text-ink-3 font-bold">Topshirilgan testlar</span>
          </div>
        </div>

        <div className="bg-paper border rounded-card p-5 border-green-line/40 flex items-center gap-4">
          <div className="w-12 h-12 rounded-btn bg-green-soft border border-green-line/40 text-green flex items-center justify-center font-bold">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-green block leading-tight">{avgScore}%</span>
            <span className="text-sm text-ink-3 font-bold">O'rtacha natija</span>
          </div>
        </div>

        <div className="bg-paper border rounded-card p-5 border-marker flex items-center gap-4">
          <div className="w-12 h-12 rounded-btn bg-marker-soft border border-marker text-ink flex items-center justify-center font-bold">
            <Award className="w-6 h-6" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-ink block leading-tight">{bestScore}%</span>
            <span className="text-sm text-ink-3 font-bold">Eng yuqori ball</span>
          </div>
        </div>
      </div>

      {/* Tablar */}
      <div className="flex items-center gap-2 mb-6 border-b border-line pb-3">
        <button
          onClick={() => setActiveTab('attempts')}
          className={cn(
            "px-4 py-2 rounded-xl text-sm font-bold transition-colors min-h-11",
            activeTab === 'attempts' ? "bg-block text-on-block" : "text-ink-3 hover:text-ink"
          )}
        >
          Topshirilgan Imtihonlar ({attempts.length})
        </button>

        <button
          onClick={() => setActiveTab('quizzes')}
          className={cn(
            "px-4 py-2 rounded-xl text-sm font-bold transition-colors min-h-11",
            activeTab === 'quizzes' ? "bg-block text-on-block" : "text-ink-3 hover:text-ink"
          )}
        >
          Mening Testlarim ({quizzes.length})
        </button>
      </div>

      {/* 1-TAB: TOPSHIRILGAN TESTLAR */}
      {activeTab === 'attempts' && (
        <div>
          {attempts.length === 0 ? (
            <div className="bg-paper border rounded-card p-12 text-center border-line">
               <div className="w-14 h-14 bg-paper text-ink-3 rounded-card flex items-center justify-center mx-auto mb-4 border border-line">
                 <Calendar className="w-6 h-6" />
               </div>
               <h3 className="text-base font-bold text-ink mb-1">Hali testlar topshirilmagan</h3>
               <p className="text-sm text-ink-3 mb-6">Birinchi testni boshlash uchun fayl yuklang.</p>
               <Link to="/" className="inline-block bg-pen hover:opacity-90 text-on-pen px-6 py-3 rounded-btn font-bold text-sm min-h-11">
                 Yangi Test Yaratish
               </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {attempts.map((attempt) => {
                const percent = attempt.percentage || 0;
                const isPassing = percent >= 60;
                const title = attempt.quiz_title || 'Nomsiz test';
                const dateStr = attempt.completed_at ? new Date(attempt.completed_at).toLocaleDateString() : 'Yaqinda';

                return (
                  <div key={attempt.id} className="bg-paper border p-5 rounded-card border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-pen transition-colors">
                    <div className="flex items-center gap-4">
                      <div className={cn(
                        "w-12 h-12 rounded-btn flex items-center justify-center text-sm font-bold shrink-0 border",
                        isPassing ? "bg-green-soft text-green border-green-line/40" : "bg-red-soft text-red border-red-line/40"
                      )}>
                        {percent}%
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-ink leading-tight">{title}</h4>
                          {attempt.mode === 'retry_wrong' && (
                            <span className="text-sm bg-marker-soft text-ink px-2 py-0.5 rounded-full border border-marker">
                              Xatolar
                            </span>
                          )}
                          {attempt.mode === 'study' && (
                            <span className="text-sm bg-pen-soft text-link px-2 py-0.5 rounded-full border border-pen/30">
                              O'rganish
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-sm text-ink-3 font-medium mt-1">
                          <span>{attempt.score} / {attempt.total} to'g'ri</span>
                          <span>•</span>
                          <span>{dateStr}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <Link 
                        to={`/result/${attempt.id}`}
                        className="px-4 py-2 bg-paper hover:bg-pen-soft text-ink-2 text-sm font-bold rounded-xl border border-line transition-colors min-h-11"
                      >
                        Tahlil
                      </Link>
                      <Link 
                        to={`/quiz/${attempt.quiz_id || attempt.quizId}`}
                        className="p-2 bg-pen-soft hover:bg-pen-soft text-link rounded-xl transition-colors border border-pen/30"
                        title="Qaytadan topshirish"
                      >
                        <PlayCircle className="w-5 h-5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2-TAB: MENING TESTLARIM */}
      {activeTab === 'quizzes' && (
        <div>
          {quizzes.length === 0 ? (
            <div className="bg-paper border rounded-card p-12 text-center border-line">
               <h3 className="text-base font-bold text-ink mb-1">Sizda hali saqlangan testlar yo'q</h3>
               <p className="text-sm text-ink-3 mb-6">HEMIS yoki matn fayl yuklab yangi test yarating.</p>
               <Link to="/" className="inline-block bg-pen hover:opacity-90 text-on-pen px-6 py-3 rounded-btn font-bold text-sm min-h-11">
                 Test Yaratish
               </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {quizzes.map((quiz) => (
                <div key={quiz.id} className="bg-paper border p-5 rounded-card border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-pen transition-colors">
                  <div>
                    <h4 className="text-sm font-bold text-ink leading-tight mb-1">{quiz.title}</h4>
                    <div className="flex items-center gap-3 text-sm text-ink-3 font-medium">
                      <span>{quiz.total_questions || quiz.totalQuestions || 0} ta savol</span>
                      <span>•</span>
                      <span className="text-green font-extrabold">{quiz.source_type || 'HEMIS'}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
                    <Link
                      to={`/flashcards/${quiz.id}`}
                      className="px-3 py-2 bg-green-soft hover:bg-green-soft text-green text-sm font-bold rounded-xl border border-green-line/40 transition-colors flex items-center gap-1.5 min-h-11"
                    >
                      <Layers className="w-3.5 h-3.5" /> Kartochkalar
                    </Link>

                    <Link
                      to={`/editor/${quiz.id}`}
                      className="px-3 py-2 bg-paper hover:bg-pen-soft text-ink-2 text-sm font-bold rounded-xl border border-line transition-colors flex items-center gap-1.5 min-h-11"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Tahrirlash
                    </Link>

                    <Link
                      to={`/quiz/${quiz.id}`}
                      className="px-4 py-2 bg-pen text-on-pen text-sm font-bold rounded-xl transition-colors flex items-center gap-1.5 min-h-11"
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> Ishlash
                    </Link>

                    <button
                      onClick={() => setDeleteConfirmQuiz(quiz)}
                      className="p-2 text-ink-3 hover:text-red rounded-xl hover:bg-red-soft transition-colors"
                      title="O'chirish"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* O'chirishni tasdiqlash modali (Rule 8: Glass Modal) */}
      {deleteConfirmQuiz && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border max-w-md w-full p-6 rounded-card border-line relative">
            <button
              onClick={() => setDeleteConfirmQuiz(null)}
              className="absolute top-4 right-4 p-2 text-ink-3 hover:text-ink rounded-full bg-desk hover:bg-pen-soft"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-12 h-12 rounded-btn bg-red-soft text-red flex items-center justify-center mb-4 border border-red-line/40">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-ink mb-2">Testni o'chirish</h3>
            <p className="text-sm text-ink-2 mb-6 leading-relaxed">
              Haqiqatan ham <b className="text-ink">"{deleteConfirmQuiz.title}"</b> testini butunlay o'chirmoqchimisiz? Ushbu amalni bekor qilib bo'lmaydi.
            </p>

            <div className="flex gap-3">
              <button
                onClick={() => setDeleteConfirmQuiz(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border border-line text-ink-2 text-sm font-bold hover:bg-pen-soft min-h-11"
              >
                Bekor qilish
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="flex-1 px-4 py-2.5 rounded-xl bg-red-solid hover:opacity-90 text-on-pen text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 min-h-11"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                O'chirish
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
