import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  Loader2, ArrowLeft, CheckCircle2, XCircle, RotateCcw, Share2, 
  Printer, Layers, Clock, Award, HelpCircle, Check, Copy, Sparkles, Flame 
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useToast } from '../components/Toast';

/** GET /api/attempts/:id javobi (server bazadagi nomlarni beradi) */
interface ResultData {
  id: string;
  quiz_id: string;
  score: number;
  total: number;
  percentage: number;
  time_spent_seconds: number;
  answers_given: number[];
}

interface Question {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

interface QuizData {
  id?: string;
  title: string;
  questions: Question[];
}

export default function Result() {
  const { resultId } = useParams();
  const navigate = useNavigate();
  const { authFetch } = useAuth();
  const toast = useToast();
  
  const [result, setResult] = useState<ResultData | null>(null);
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    async function fetchData() {
      if (!resultId) return;
      try {
        const res = await authFetch(`/api/attempts/${resultId}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.attempt) throw new Error(data.error || 'Natija topilmadi');
        if (data.attempt.status === 'in_progress') {
          navigate(`/quiz/${data.attempt.quiz_id}?attemptId=${data.attempt.id}`, { replace: true });
          return;
        }
        if (!data.quiz) throw new Error("Bu test o'chirilgan.");
        setResult(data.attempt);
        setQuiz(data.quiz);
      } catch (err: any) {
        setError(err.message || "Natijani yuklashda xatolik yuz berdi");
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [resultId]);

  // Bayram konfettisi (Pure Canvas Confetti - 0 dependency!)
  useEffect(() => {
    if (!result || loading) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      color: string;
      rotation: number;
      vRot: number;
    }> = [];

    const css = getComputedStyle(document.documentElement);
    const colors = ['--qg-pen', '--qg-marker', '--qg-green-line', '--qg-red-line'].map((v) => css.getPropertyValue(v));

    for (let i = 0; i < 75; i++) {
      particles.push({
        x: canvas.width / 2 + (Math.random() - 0.5) * 200,
        y: canvas.height * 0.35,
        vx: (Math.random() - 0.5) * 12,
        vy: -Math.random() * 12 - 4,
        size: Math.random() * 8 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * 360,
        vRot: (Math.random() - 0.5) * 10
      });
    }

    let animId: number;
    let frames = 0;

    function render() {
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frames++;

      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.25; // gravity
        p.vx *= 0.99; // drag
        p.rotation += p.vRot;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      });

      if (frames < 140) {
        animId = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    render();

    return () => cancelAnimationFrame(animId);
  }, [result, loading]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-link" />
      </div>
    );
  }

  if (error || !result || !quiz) {
    return (
      <div className="text-center mt-12 bg-paper border p-8 rounded-card max-w-md mx-auto border-line">
        <h2 className="text-xl font-bold text-red mb-2">{error || "Natija topilmadi"}</h2>
        <button onClick={() => navigate('/')} className="text-link font-bold hover:underline">Bosh sahifaga qaytish</button>
      </div>
    );
  }

  const rawAnswers = result.answers_given || [];
  const scorePercent = result.percentage;
  const isPassing = scorePercent >= 60;
  
  const correctCount = result.score;
  const totalCount = quiz.questions.length;
  const incorrectCount = rawAnswers.filter((a, idx) => a !== -1 && a !== quiz.questions[idx]?.correctAnswer).length;
  // Javobsiz qolgan savollar ham "xatolar" rejimiga kiradi (server shunday sanaydi)
  const toRetryCount = Math.max(0, totalCount - correctCount);

  const timeSeconds = result.time_spent_seconds || 0;
  const timeStr = `${Math.floor(timeSeconds / 60)} daq ${timeSeconds % 60} son`;

  // Daraja medali
  const getRankBadge = () => {
    if (scorePercent >= 90) return { title: "Oltin daraja", text: "Mukammal natija!" };
    if (scorePercent >= 75) return { title: "Kumush daraja", text: "A'lo darajada!" };
    if (scorePercent >= 60) return { title: "Bronza daraja", text: "Muvaffaqiyatli o'tdingiz!" };
    return { title: "Mashq davom etadi", text: "Xatolar ustida ishlang!" };
  };

  const rank = getRankBadge();

  // Faqat xatolarni qayta ishlash (M5 — Server nazoratidagi retry_wrong urinishi)
  const retakeWrongQuestions = async () => {
    if (!quiz || !result) return;
    setRetrying(true);
    try {
      const res = await authFetch('/api/attempts', {
        method: 'POST',
        body: JSON.stringify({ quizId: result.quiz_id, mode: 'retry_wrong', retryWrongFromAttemptId: result.id, restart: true })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.attempt?.id) {
        navigate(`/quiz/${result.quiz_id}?mode=retry_wrong&attemptId=${data.attempt.id}`);
        return;
      }
      if (data.paywall) {
        toast.info(data.error);
        navigate('/pricing');
        return;
      }
      toast.error(data.error || "Xatolar bo'yicha testni boshlab bo'lmadi.");
    } catch {
      toast.error("Server bilan aloqa yo'q. Qayta urinib ko'ring.");
    } finally {
      setRetrying(false);
    }
  };

  const handleShare = () => {
    const shareText = `Men "${quiz.title}" testidan ${scorePercent}% (${correctCount}/${totalCount}) natija to'pladim!`;
    const shareUrl = window.location.origin;

    if (navigator.share) {
      navigator.share({
        title: quiz.title,
        text: shareText,
        url: shareUrl
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="max-w-3xl mx-auto w-full pb-24 px-4 pt-4 relative">
      {/* Confetti Canvas */}
      <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-50"></canvas>

      {/* Yuqori boshqaruv */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
        <Link to="/" className="inline-flex items-center gap-2 text-ink-3 hover:text-ink font-bold text-sm bg-paper border border-line px-4 py-2 rounded-full min-h-11">
          <ArrowLeft className="w-3.5 h-3.5" /> Bosh sahifaga qaytish
        </Link>

        <div className="flex items-center gap-2">
          <button 
            onClick={handleShare}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-bold hover:bg-pen-soft min-h-11"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{copied ? "Nusxalandi!" : "Ulashish"}</span>
          </button>

          <button 
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-paper border border-line text-ink-2 text-sm font-bold hover:bg-pen-soft min-h-11"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Chop etish</span>
          </button>
        </div>
      </div>

      {/* Asosiy Natija Kartasi (Hero) */}
      <div className="bg-paper border rounded-card p-6 sm:p-10 border-line mb-8 relative overflow-hidden text-center">
        
        {/* Daraja Medali */}
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-paper border border-line text-sm font-bold mb-3">
          <span className="text-ink">{rank.title}</span>
        </div>

        <h1 className="text-xl md:text-3xl font-extrabold text-ink mb-6">{quiz.title}</h1>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-8 md:gap-12 mb-8">
           {/* Foiz doirasi */}
           <div className="relative w-40 h-40 md:w-48 md:h-48 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-line"
                  strokeWidth="3"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className={isPassing ? "text-green" : "text-red"}
                  strokeWidth="3"
                  strokeDasharray={`${scorePercent}, 100`}
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center">
                <span className="text-4xl md:text-5xl font-extrabold text-ink tracking-tighter">{scorePercent}%</span>
                <span className="text-sm font-bold text-ink-3 mt-1">
                  {correctCount} / {totalCount} To'g'ri
                </span>
              </div>
           </div>

           {/* Statistika Kartachalari */}
           <div className="text-center sm:text-left space-y-4">
             <div>
               <p className="text-xl md:text-2xl font-extrabold tracking-tight text-ink">
                 {rank.text}
               </p>
               <p className="text-sm text-ink-3 font-medium mt-1">
                 {isPassing ? "Siz ushbu mavzuni puxta egallagansiz." : "Xatolar ustida ishlab, darajangizni oshiring."}
               </p>
             </div>

             <div className="grid grid-cols-3 gap-2.5 pt-2">
               <div className="bg-green-soft border border-green-line/40 rounded-btn p-3 text-center">
                 <span className="text-xl font-extrabold text-green block leading-tight">{correctCount}</span>
                 <span className="text-sm font-bold text-green">To'g'ri</span>
               </div>
               <div className="bg-red-soft border border-red-line/40 rounded-btn p-3 text-center">
                 <span className="text-xl font-extrabold text-red block leading-tight">{incorrectCount}</span>
                 <span className="text-sm font-bold text-red">Xato</span>
               </div>
               <div className="bg-paper border border-line rounded-btn p-3 text-center">
                 <span className="text-xl font-extrabold text-ink-2 block leading-tight">{timeStr.split(' ')[0]}</span>
                 <span className="text-sm font-bold text-ink-3">Vaqt</span>
               </div>
             </div>
           </div>
        </div>

        {/* Tugmalar */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-5 border-t border-line">
          <button 
            onClick={() => navigate(`/quiz/${result.quiz_id}`)}
            className="w-full sm:w-auto px-6 py-3.5 bg-pen text-on-pen rounded-btn font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <RotateCcw className="w-4 h-4" /> Qaytadan Topshirish
          </button>

          {toRetryCount > 0 && (
            <button 
              onClick={retakeWrongQuestions}
              disabled={retrying}
              className="w-full sm:w-auto px-6 py-3.5 bg-marker-soft hover:bg-marker-soft text-ink border border-marker rounded-btn font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 min-h-11"
            >
              {retrying ? <Loader2 className="w-4 h-4 text-ink animate-spin" /> : <RotateCcw className="w-4 h-4 text-ink" />}
              Faqat Xatolarni Qaytarish ({toRetryCount})
            </button>
          )}

          <Link 
            to={`/flashcards/${result.quiz_id}`}
            className="w-full sm:w-auto px-6 py-3.5 bg-green-soft hover:bg-green-soft text-green border border-green-line/40 rounded-btn font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <Layers className="w-4 h-4 text-green" /> Yodlash Kartochkalari
          </Link>
        </div>
      </div>

      {/* Savollar Tahlili */}
      <div className="space-y-4">
        <div className="flex items-center justify-between border-b border-line pb-3 mb-6">
          <h3 className="text-base font-extrabold text-ink tracking-tight">
             Savollar Tahlili ({quiz.questions.length} ta)
          </h3>
          <span className="text-sm text-ink-3 font-bold">Barcha javoblar</span>
        </div>

        {quiz.questions.map((q, idx) => {
          const userAnswer = rawAnswers[idx];
          const isCorrect = userAnswer === q.correctAnswer;
          const isSkipped = userAnswer === -1 || userAnswer === undefined;

          return (
            <div key={idx} className="bg-paper border p-5 md:p-6 rounded-card border-line">
              <div className="flex items-start gap-3.5 mb-4">
                <div className="pt-0.5 shrink-0">
                  {isCorrect ? (
                    <CheckCircle2 className="w-6 h-6 text-green" />
                  ) : isSkipped ? (
                    <HelpCircle className="w-6 h-6 text-ink-3" />
                  ) : (
                    <XCircle className="w-6 h-6 text-red" />
                  )}
                </div>
                <div>
                  <span className="text-sm font-bold text-ink-3 block mb-1">
                    {idx + 1}-savol
                  </span>
                  <h4 className="text-sm md:text-base font-bold text-ink leading-relaxed">{q.question}</h4>
                </div>
              </div>

              {/* Variantlar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pl-9">
                {q.options.map((opt, oIdx) => {
                  const isThisCorrect = oIdx === q.correctAnswer;
                  const isUserChoice = oIdx === userAnswer;

                  let style = "border-line bg-paper text-ink-3";
                  if (isThisCorrect) {
                    style = "border-green-line bg-green-soft text-green font-extrabold ring-1 ring-green-line/40";
                  } else if (isUserChoice && !isCorrect) {
                    style = "border-red-line bg-red-soft text-red font-extrabold ring-1 ring-red-line/40";
                  }

                  return (
                    <div key={oIdx} className={cn("px-4 py-3 border-2 rounded-btn text-sm flex items-center justify-between gap-3 transition-colors", style)}>
                      <span className="leading-relaxed">{String.fromCharCode(65 + oIdx)}. {opt}</span>
                      {isThisCorrect && <Check className="w-4 h-4 text-green shrink-0" />}
                      {isUserChoice && !isCorrect && <XCircle className="w-4 h-4 text-red shrink-0" />}
                    </div>
                  );
                })}
              </div>

              {q.explanation && (
                <div className="mt-4 ml-9 p-3 bg-pen-soft border border-pen/30 rounded-btn text-sm text-link">
                  <strong>Izoh:</strong> {q.explanation}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
