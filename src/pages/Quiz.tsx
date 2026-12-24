import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { triggerHaptic, setClosingConfirmation } from '../lib/telegram-tma';
import { 
  Loader2, ArrowRight, ArrowLeft, CheckCircle2, XCircle, X, Shuffle, 
  Clock, Flag, LayoutGrid, Check, AlertTriangle
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useToast } from '../components/Toast';

type Mode = 'study' | 'exam' | 'retry_wrong';

interface Question {
  question: string;
  options: string[];
}

interface QuizData {
  title: string;
  questions: Question[];
}

interface Feedback {
  isCorrect: boolean;
  correctAnswer: number;
  explanation?: string;
}

interface StartOptions {
  mode: Mode;
  shuffle?: boolean;
  restart?: boolean;
}

export default function Quiz() {
  const { quizId } = useParams();
  const [searchParams] = useSearchParams();
  const urlMode = searchParams.get('mode');
  const urlAttemptId = searchParams.get('attemptId');

  const navigate = useNavigate();
  const { authFetch } = useAuth();
  const toast = useToast();
  
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [flagged, setFlagged] = useState<boolean[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [paywall, setPaywall] = useState(false);
  
  // Rejim: study (o'rganish) vs exam (imtihon) vs retry_wrong (xatolar)
  const [mode, setMode] = useState<Mode>(
    urlMode === 'study' ? 'study' : urlMode === 'retry_wrong' ? 'retry_wrong' : 'exam'
  );

  // M5 — Server nazoratidagi faol urinish ID si
  const [currentAttemptId, setCurrentAttemptId] = useState<string | null>(urlAttemptId || null);
  // O'rganish rejimida savollar bo'yicha server tekshiruv natijasi
  const [studyFeedback, setStudyFeedback] = useState<Record<number, Feedback>>({});
  
  // Taymer
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [timeSpent, setTimeSpent] = useState(0);

  // Modallar (TZ qoidasi 8: alert/confirm ishlatilmaydi)
  const [showGridModal, setShowGridModal] = useState(false);
  const [showConfirmFinish, setShowConfirmFinish] = useState(false);
  // Javoblar bor paytda aralashtirish yoki rejim almashtirish so'ralsa, tasdiqni kutadi
  const [pendingStart, setPendingStart] = useState<StartOptions | null>(null);
  const [showTimeUpModal, setShowTimeUpModal] = useState(false);

  // Stale closure xatosini bartaraf qilish uchun ref'lar
  const answersRef = useRef<number[]>([]);
  answersRef.current = answers;

  const timeSpentRef = useRef<number>(0);
  timeSpentRef.current = timeSpent;

  useEffect(() => {
    setClosingConfirmation(true);
    return () => {
      setClosingConfirmation(false);
    };
  }, []);

  /** Serverdan kelgan urinishni ekranga qo'yadi (yangi, davom ettirilgan yoki aralashtirilgan). */
  const applyAttempt = (attempt: any, questions: Question[], feedback: Record<number, Feedback> = {}) => {
    const saved: (number | null)[] = attempt.answers_given || [];
    setCurrentAttemptId(attempt.id);
    setMode(attempt.mode || 'exam');
    setQuiz({ title: attempt.quiz_title || 'Test', questions });
    setAnswers(questions.map((_, i) => saved[i] ?? -1));
    setFlagged(new Array(questions.length).fill(false));
    setStudyFeedback(feedback);
    setCurrentIndex(0);
    setTimeSpent(attempt.time_spent_seconds || 0);
    setTimeLeft(attempt.deadline_at ? Math.max(0, Math.floor((new Date(attempt.deadline_at).getTime() - Date.now()) / 1000)) : null);
  };

  const requestNewAttempt = async (options: StartOptions) => {
    const res = await authFetch('/api/attempts', { method: 'POST', body: JSON.stringify({ quizId, ...options }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "Testni boshlab bo'lmadi."), { paywall: Boolean(data.paywall) });
    return data;
  };

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!quizId) return;
      setLoading(true);
      setError('');
      setPaywall(false);
      try {
        // 1. Aniq urinish (masalan, natija sahifasidan "Faqat xatolar")
        if (urlAttemptId) {
          const res = await authFetch(`/api/attempts/${urlAttemptId}`);
          const data = res.ok ? await res.json() : null;
          if (cancelled) return;
          if (data?.attempt && data.attempt.status !== 'in_progress') {
            navigate(`/result/${urlAttemptId}`, { replace: true });
            return;
          }
          if (data?.quiz) return applyAttempt(data.attempt, data.quiz.questions, data.feedback);
        }

        // 2. Tugallanmagan urinish davom etadi. Havoladagi rejim boshqa bo'lsa ham, javoblar bor urinish yo'qotilmaydi.
        const requested: Mode | null = urlMode === 'study' || urlMode === 'exam' || urlMode === 'retry_wrong' ? urlMode : null;
        const activeRes = await authFetch(`/api/attempts/active/${quizId}`);
        const active = activeRes.ok ? await activeRes.json() : null;
        if (cancelled) return;
        if (active?.hasActive) {
          const hasAnswers = (active.attempt.answers_given || []).some((a: number | null) => typeof a === 'number' && a >= 0);
          if (!requested || requested === active.attempt.mode || hasAnswers) return applyAttempt(active.attempt, active.questions, active.feedback);
        }

        // 3. Yangi urinish
        const created = await requestNewAttempt({ mode: requested || 'exam', restart: true });
        if (!cancelled) applyAttempt(created.attempt, created.questions);
      } catch (err: any) {
        if (cancelled) return;
        setError(err.message || 'Testni yuklashda xatolik yuz berdi.');
        setPaywall(Boolean(err.paywall));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [quizId, urlAttemptId]);

  // Taymer hisobi — stale closure xatosi bartaraf etilgan
  useEffect(() => {
    if (loading || !quiz) return;
    const interval = setInterval(() => {
      setTimeSpent(prev => prev + 1);
      setTimeLeft(prev => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          setShowTimeUpModal(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [loading, quiz]);

  const handleSelectOption = async (optionIndex: number) => {
    if (mode === 'study' && answers[currentIndex] !== -1) return;

    const questionIndex = currentIndex;
    const newAnswers = [...answers];
    newAnswers[currentIndex] = optionIndex;
    setAnswers(newAnswers);

    // Telegram Haptic
    triggerHaptic('selection');

    // O'rganish rejimida serverdan darhol javob va tushuntirish tekshiruvi (Section 8.5)
    if (mode === 'study' && currentAttemptId) {
      try {
        const res = await authFetch(`/api/attempts/${currentAttemptId}/answer`, {
          method: 'POST',
          body: JSON.stringify({ questionIndex, chosenOption: optionIndex })
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        triggerHaptic('notification', data.isCorrect ? 'success' : 'error');
        setStudyFeedback(prev => ({
          ...prev,
          [questionIndex]: { isCorrect: data.isCorrect, correctAnswer: data.correctAnswer, explanation: data.explanation }
        }));
      } catch {
        // Tekshirilmagan javob "xato" bo'lib ko'rinmasin: tanlov bekor bo'ladi, qayta bosish mumkin
        setAnswers(prev => prev.map((a, i) => (i === questionIndex ? -1 : a)));
        toast.error("Javob tekshirilmadi. Internetni tekshirib, qayta bosing.");
      }
      return; // server javobni shu so'rovda saqladi
    }

    // Serverga oraliq saqlash (batch/progress saqlash — Section 8.5)
    if (currentAttemptId) {
      authFetch(`/api/attempts/${currentAttemptId}/answers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answersGiven: newAnswers,
          timeSpentSeconds: timeSpentRef.current
        })
      }).catch(() => {});
    }
  };

  const toggleFlagCurrent = () => {
    const updated = [...flagged];
    updated[currentIndex] = !updated[currentIndex];
    setFlagged(updated);
  };

  const handleNext = () => {
    if (quiz && currentIndex < quiz.questions.length - 1) {
      setCurrentIndex(curr => curr + 1);
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex(curr => curr - 1);
    }
  };

  // Aralashtirish va rejim almashtirish SERVERDA yangi urinish ochadi: ball va variantlar tartibi doim mos keladi.
  const startNew = async (options: StartOptions) => {
    setPendingStart(null);
    try {
      const d = await requestNewAttempt({ ...options, restart: true });
      applyAttempt(d.attempt, d.questions);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const requestStart = (options: StartOptions) => {
    if (answers.some(a => a !== -1)) setPendingStart(options);
    else startNew(options);
  };

  // Testni serverga yuborish (S10: ball serverda hisoblanadi). Yuborilmasa, javoblar ekranda qoladi.
  const submitQuizInternal = async () => {
    if (!currentAttemptId || submitting) return;
    setSubmitting(true);
    try {
      const res = await authFetch(`/api/attempts/${currentAttemptId}/finish`, {
        method: 'POST',
        body: JSON.stringify({ answersGiven: answersRef.current, timeSpentSeconds: timeSpentRef.current })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.attempt?.id) throw new Error(data.error);
      setClosingConfirmation(false);
      navigate(`/result/${data.attempt.id}`);
    } catch (err: any) {
      toast.error(err.message && !(err instanceof TypeError) ? err.message : "Natija yuborilmadi. Internetni tekshirib, qayta urinib ko'ring.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitClick = () => {
    const unansweredCount = answers.filter(a => a === -1).length;
    if (unansweredCount > 0) {
      setShowConfirmFinish(true);
    } else {
      submitQuizInternal();
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-link" />
      </div>
    );
  }

  if (error || !quiz) {
    return (
      <div className="text-center mt-12 bg-paper border p-8 rounded-card max-w-md mx-auto border-line">
        <h2 className="text-xl font-bold text-red mb-2">{error || "Test topilmadi"}</h2>
        {paywall && (
          <button onClick={() => navigate('/pricing')} className="block mx-auto mb-3 min-h-11 px-5 rounded-xl bg-pen text-on-pen text-sm font-bold">Tariflarni ko'rish</button>
        )}
        <button onClick={() => navigate('/')} className="text-link font-bold hover:underline">Bosh sahifaga qaytish</button>
      </div>
    );
  }

  const currentQuestion = quiz.questions[currentIndex];
  const isLastQuestion = currentIndex === quiz.questions.length - 1;
  const answeredCount = answers.filter(a => a !== -1).length;
  const flaggedCount = flagged.filter(Boolean).length;
  const progressPercent = Math.round(((currentIndex + 1) / quiz.questions.length) * 100);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-3xl mx-auto w-full h-full flex flex-col pt-3 pb-[90px] md:pb-12 px-4">
      
      {/* 1. Yuqori Navigatsiya Qatori */}
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <button 
          onClick={() => navigate('/')}
          className="flex items-center gap-1.5 text-ink-3 hover:text-ink transition-colors bg-paper hover:bg-pen-soft px-3.5 py-1.5 rounded-full text-sm font-bold border border-line min-h-11"
        >
          <X className="w-3.5 h-3.5" /> Chiqish
        </button>

        <div className="flex items-center gap-2">
          {timeLeft !== null && (
            <div className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-bold border",
              timeLeft <= 120 
                ? "bg-red-soft text-red border-red-line/40 animate-pulse" 
                : "bg-pen-soft text-link border-pen/30"
            )}>
              <Clock className="w-3.5 h-3.5" />
              <span>{formatTimer(timeLeft)}</span>
            </div>
          )}

          {/* Rejim */}
          <div className="bg-paper border border-line p-0.5 rounded-full flex text-sm font-bold">
            <button 
              onClick={() => mode !== 'study' && requestStart({ mode: 'study' })}
              className={cn("px-2.5 py-1 rounded-full transition-colors min-h-11", mode === 'study' ? "bg-pen text-on-pen" : "text-ink-3")}
            >
              O'rganish
            </button>
            <button 
              onClick={() => mode !== 'exam' && requestStart({ mode: 'exam' })}
              className={cn("px-2.5 py-1 rounded-full transition-colors min-h-11", mode === 'exam' ? "bg-pen text-on-pen" : "text-ink-3")}
            >
              Imtihon
            </button>
          </div>

          <button 
            onClick={() => setShowGridModal(true)}
            className="flex items-center gap-1.5 bg-paper hover:bg-pen-soft border border-line px-3 py-1.5 rounded-full text-sm font-bold text-ink-2 min-h-11"
            title="Savollar xaritasi"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-link" />
            <span className="hidden sm:inline">Xarita</span>
          </button>

          <button 
            onClick={() => requestStart({ mode, shuffle: true })}
            className="p-1.5 rounded-full bg-paper hover:bg-pen-soft border border-line text-ink-3 hover:text-ink"
            title="Savollarni aralashtirish"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mb-3">
        <div className="h-1.5 w-full bg-line rounded-full overflow-hidden">
          <div 
            className="h-full bg-pen rounded-full transition-[width] relative" 
            style={{ width: `${progressPercent}%` }}
          ></div>
        </div>
      </div>

      {/* 2. Asosiy Test Kartasi */}
      <div className="bg-paper border rounded-card flex flex-col flex-1 overflow-hidden mb-4 min-h-[460px] relative border-line">
        
        {/* Header */}
        <div className="p-5 md:p-6 border-b border-line flex items-center justify-between gap-4">
          <div className="min-w-0">
            <span className="text-sm font-bold text-link block mb-1">
              SAVOL {currentIndex + 1} / {quiz.questions.length}
            </span>
            <h3 className="text-sm md:text-base font-bold text-ink truncate">{quiz.title}</h3>
          </div>

          <button
            onClick={toggleFlagCurrent}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-bold transition-colors shrink-0 border min-h-11",
              flagged[currentIndex]
                ? "bg-marker-soft text-ink border-marker"
                : "bg-paper text-ink-3 border-line hover:text-ink"
            )}
          >
            <Flag className={cn("w-3.5 h-3.5", flagged[currentIndex] && "fill-marker text-ink")} />
            <span className="hidden sm:inline">{flagged[currentIndex] ? "Belgilandi" : "Belgilash"}</span>
          </button>
        </div>
        
        {/* Savol va Variantlar */}
        <div className="flex-1 overflow-y-auto p-5 md:p-8 no-scrollbar">
          <h2 className="text-base md:text-xl font-bold mb-6 text-ink leading-relaxed">
            {currentQuestion.question}
          </h2>
          
          <div className="grid grid-cols-1 gap-3">
            {currentQuestion.options.map((option, idx) => {
              const isSelected = answers[currentIndex] === idx;
              const feedback = studyFeedback[currentIndex];
              const revealed = mode === 'study' && Boolean(feedback);
              const isCorrect = revealed && feedback.correctAnswer === idx;

              let cardStyle = "border-line bg-paper hover:border-pen hover:bg-pen-soft";
              let letterStyle = "bg-paper text-ink-2 border-line group-hover:border-pen group-hover:text-link";
              let textStyle = "text-ink-2 group-hover:text-ink";

              if (revealed) {
                  if (isCorrect) {
                    cardStyle = "border-green-line bg-green-soft text-green";
                    letterStyle = "bg-green-solid text-on-pen border-green-line";
                    textStyle = "text-green font-extrabold";
                  } else if (isSelected) {
                    cardStyle = "border-red-line bg-red-soft text-red";
                    letterStyle = "bg-red-solid text-on-pen border-red-line";
                    textStyle = "text-red font-extrabold";
                  } else {
                    cardStyle = "border-line bg-paper";
                    letterStyle = "bg-paper text-ink-3 border-line";
                    textStyle = "text-ink-3";
                  }
              } else if (isSelected) {
                cardStyle = "border-pen bg-pen-soft text-ink ring-1 ring-pen";
                letterStyle = "bg-pen text-on-pen border-pen";
                textStyle = "text-ink font-extrabold";
              }

              return (
                <button
                  key={idx}
                  onClick={() => handleSelectOption(idx)}
                  className={cn(
                    "w-full text-left p-4 text-sm md:text-base rounded-btn border-2 transition-colors flex items-center justify-between group",
                    cardStyle
                  )}
                >
                  <div className="flex items-center gap-3">
                     <span className={cn(
                       "w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold transition-colors border shrink-0",
                       letterStyle
                     )}>
                       {String.fromCharCode(65 + idx)}
                     </span>
                     <span className={cn("font-medium leading-relaxed", textStyle)}>
                       {option}
                     </span>
                  </div>
                  
                  {isCorrect && (
                     <CheckCircle2 className="w-5 h-5 text-green shrink-0 ml-2" />
                  )}
                  {revealed && isSelected && !isCorrect && (
                     <XCircle className="w-5 h-5 text-red shrink-0 ml-2" />
                  )}
                  {!revealed && isSelected && (
                     <Check className="w-5 h-5 text-link shrink-0 ml-2" />
                  )}
                </button>
              );
            })}
          </div>

          {/* O'rganish rejimida tushuntirish va izoh (Section 8.5) */}
          {mode === 'study' && answers[currentIndex] !== -1 && studyFeedback[currentIndex]?.explanation && (
            <div className="mt-5 p-4 rounded-btn bg-pen-soft border border-pen/30 text-sm text-link leading-relaxed">
              <strong className="text-link font-bold block mb-1">Tushuntirish</strong>
              {studyFeedback[currentIndex].explanation}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 md:p-5 border-t border-line bg-paper flex justify-between items-center gap-2">
          <button
            onClick={handlePrev}
            disabled={currentIndex === 0}
            className="flex items-center justify-center gap-1.5 px-4 md:px-5 py-3 border border-line rounded-xl text-sm font-bold text-ink-2 bg-paper hover:bg-pen-soft disabled:opacity-30 disabled:pointer-events-none min-h-11"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Oldingisi</span>
          </button>

          <span className="text-sm font-bold text-ink-3">
            {answeredCount} / {quiz.questions.length} javob berildi
          </span>
          
          {!isLastQuestion ? (
            <button
              onClick={handleNext}
              className="flex items-center justify-center gap-1.5 px-5 md:px-6 py-3 bg-pen text-on-pen rounded-xl font-bold text-sm hover:bg-pen/90 transition-colors min-h-11"
            >
              Keyingisi <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleSubmitClick}
              disabled={submitting}
              className="flex items-center justify-center gap-2 px-6 py-3 bg-pen text-on-pen rounded-xl font-bold text-sm transition-colors min-h-11"
            >
              {submitting ? 'Yakunlanmoqda...' : 'Yakunlash'}
            </button>
          )}
        </div>
      </div>

      {/* Savollar Xaritasi Modali */}
      {showGridModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-6 max-w-lg w-full max-h-[85vh] flex flex-col border-line">
            <div className="flex items-center justify-between pb-4 border-b border-line mb-4">
              <div>
                <h3 className="font-extrabold text-ink text-base">Savollar xaritasi</h3>
                <p className="text-sm text-ink-3">Istalgan savolga bitta bosishda sakrang</p>
              </div>
              <button 
                onClick={() => setShowGridModal(false)}
                className="p-2 rounded-full hover:bg-pen-soft text-ink-3"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3 text-sm font-bold text-ink-3 mb-4 flex-wrap">
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-pen"></span> Javob berilgan ({answeredCount})
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-marker"></span> Belgilangan ({flaggedCount})
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-line"></span> Qoldirilgan ({quiz.questions.length - answeredCount})
              </span>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-5 sm:grid-cols-6 gap-2 p-1 no-scrollbar">
              {quiz.questions.map((_, idx) => {
                const isAns = answers[idx] !== -1;
                const isFlg = flagged[idx];
                const isCurr = currentIndex === idx;

                let bg = "bg-paper text-ink-3 hover:bg-pen-soft border-line";
                if (isAns) bg = "bg-pen text-on-pen border-pen";
                if (isFlg) bg = "bg-marker text-on-marker border-marker font-extrabold";
                if (isCurr) bg += " ring-2 ring-ink ring-offset-2 ring-offset-paper";

                return (
                  <button
                    key={idx}
                    onClick={() => {
                      setCurrentIndex(idx);
                      setShowGridModal(false);
                    }}
                    className={cn(
                      "h-11 rounded-xl text-sm font-bold flex items-center justify-center border transition-colors",
                      bg
                    )}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="pt-4 border-t border-line mt-4">
              <button
                onClick={() => {
                  setShowGridModal(false);
                  handleSubmitClick();
                }}
                className="w-full py-3.5 bg-pen hover:opacity-90 text-on-pen rounded-xl text-sm font-bold"
              >
                Testni Yakunlash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Yangi urinish tasdig'i: aralashtirish yoki rejim almashtirish */}
      {pendingStart && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4" role="dialog" aria-modal="true">
          <div className="rounded-card bg-paper p-6 max-w-sm w-full border border-line text-center">
            <h3 className="font-extrabold text-ink text-lg mb-1">Yangi urinish boshlaysizmi?</h3>
            <p className="text-sm text-ink-3 leading-relaxed mb-6">
              {pendingStart.shuffle ? 'Savol va variantlar aralashadi.' : `Rejim "${pendingStart.mode === 'study' ? "O'rganish" : 'Imtihon'}"ga o'tadi.`} Bu urinishdagi javoblaringiz o'chadi.
            </p>
            <div className="flex gap-2.5">
              <button onClick={() => setPendingStart(null)} className="flex-1 min-h-11 bg-paper border border-line rounded-xl text-sm font-bold text-ink-2">
                Bekor qilish
              </button>
              <button onClick={() => startNew(pendingStart)} className="flex-1 min-h-11 bg-pen text-on-pen rounded-xl text-sm font-bold">
                Yangi urinish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vaqt Tugadi Modali (Rule 8: No alert) */}
      {showTimeUpModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 max-w-sm w-full border-red-line/40 text-center">
            <div className="w-16 h-16 rounded-card bg-red-soft border-2 border-red-line/40 text-red flex items-center justify-center mx-auto mb-4 animate-pulse">
              <Clock className="w-8 h-8" />
            </div>
            <h3 className="font-extrabold text-ink text-xl mb-2">Vaqt tugadi!</h3>
            <p className="text-sm text-ink-2 leading-relaxed mb-6">
              Imtihon vaqti yakunlandi. Javoblaringiz hisoblanmoqda va test avtomatik ravishda yakunlanadi.
            </p>
            <button 
              onClick={() => {
                setShowTimeUpModal(false);
                submitQuizInternal();
              }}
              className="w-full py-3.5 bg-pen text-on-pen rounded-xl text-sm font-bold"
            >
              Natijani ko'rish
            </button>
          </div>
        </div>
      )}

      {/* Yakunlash tasdig'i */}
      {showConfirmFinish && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-6 max-w-sm w-full border-line text-center">
            <div className="w-14 h-14 rounded-card bg-marker-soft border border-marker text-ink flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="font-extrabold text-ink text-lg mb-1">Testni yakunlaysizmi?</h3>
            <p className="text-sm text-ink-3 leading-relaxed mb-6">
              Siz hali <strong className="text-ink font-bold">{quiz.questions.length - answeredCount} ta</strong> savolga javob bermadingiz. Shunda ham yakunlamoqchimisiz?
            </p>
            <div className="flex gap-2.5">
              <button 
                onClick={() => setShowConfirmFinish(false)}
                className="flex-1 py-3 bg-paper hover:bg-pen-soft border border-line rounded-xl text-sm font-bold text-ink-2"
              >
                Davom etish
              </button>
              <button 
                onClick={() => {
                  setShowConfirmFinish(false);
                  submitQuizInternal();
                }}
                className="flex-1 py-3 bg-pen hover:opacity-90 text-on-pen rounded-xl text-sm font-bold"
              >
                Ha, yakunlash
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
