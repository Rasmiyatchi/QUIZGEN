import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  ArrowLeft, Plus, Trash2, CheckCircle2, Save, PlayCircle, 
  Download, Clock, Copy, Sparkles, Lock, Crown, ArrowRight, Check
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useToast } from '../components/Toast';
import { useI18n } from '../lib/i18n';
import { downloadExport, type ExportFormat } from '../lib/download';

interface Question {
  id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
}

export default function Editor() {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const { user, subscription, authFetch } = useAuth();

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Umumiy');
  const [timeLimit, setTimeLimit] = useState(0);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [sourceType, setSourceType] = useState('hemis');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const toast = useToast();
  const { t } = useI18n();
  const skipNextRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const [copied, setCopied] = useState(false);

  // M1: Entitlements tekshiruvi (faqat Pro va Master uchun)
  const isProOrMaster = subscription.is_active && (subscription.plan === 'pro' || subscription.plan === 'master');

  useEffect(() => {
    async function loadQuiz() {
      if (!quizId) return;
      try {
        const res = await authFetch(`/api/quizzes/${quizId}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.quiz) throw new Error(data.error || "Test yuklanmadi. Qayta urinib ko'ring.");
        if (data.quiz.user_id !== user?.uid) throw new Error("Bu testni faqat egasi tahrirlay oladi.");
        setTitle(data.quiz.title);
        setSubject(data.quiz.subject || 'Umumiy');
        setTimeLimit(data.quiz.time_limit_minutes || 0);
        setSourceType(data.quiz.source_type || 'hemis');
        skipNextRef.current = true; // yuklangan holat "o'zgarish" emas
        setQuestions(data.quiz.questions || []);
      } catch (err: any) {
        setLoadError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadQuiz();
  }, [quizId]);

  const handleQuestionChange = (index: number, text: string) => {
    const updated = [...questions];
    updated[index].question = text;
    setQuestions(updated);
  };

  const handleOptionChange = (qIndex: number, optIndex: number, text: string) => {
    const updated = [...questions];
    updated[qIndex].options[optIndex] = text;
    setQuestions(updated);
  };

  const handleCorrectAnswerChange = (qIndex: number, optIndex: number) => {
    const updated = [...questions];
    updated[qIndex].correctAnswer = optIndex;
    setQuestions(updated);
  };

  const addQuestion = () => {
    setQuestions([
      ...questions,
      {
        question: 'Yangi savol matni',
        options: ['Variant A', 'Variant B', 'Variant C', 'Variant D'],
        correctAnswer: 0
      }
    ]);
  };

  const removeQuestion = (index: number) => {
    if (questions.length <= 1) return;
    setQuestions(questions.filter((_, i) => i !== index));
  };

  const latest = useRef({ title, subject, timeLimit, questions });
  latest.current = { title, subject, timeLimit, questions };

  /**
   * Saqlash (avtosaqlash va qo'lda). Bir vaqtda faqat bitta so'rov: saqlash paytida yangi o'zgarish bo'lsa,
   * u tugagach darhol yana bir marta saqlanadi (oxirgi holat hech qachon yo'qolmaydi). Ko'rinish (isPublic) YUBORILMAYDI —
   * avval har saqlashda test ommaviy bo'lib qolardi.
   */
  const persist = useCallback(async (manual = false) => {
    if (!quizId) return;
    if (savingRef.current) { queuedRef.current = true; return; }
    savingRef.current = true;
    setStatus('saving');
    try {
      const cur = latest.current;
      const res = await authFetch(`/api/quizzes/${quizId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(cur.title.trim() ? { title: cur.title.trim() } : {}),
          subject: cur.subject,
          timeLimitMinutes: cur.timeLimit,
          questions: cur.questions,
        }),
      });
      if (res.status === 402) {
        setStatus('error');
        toast.error(t('toast.paywall'));
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.details?.[0]?.message || data.error || t('editor.error'));
      }
      setStatus('saved');
      setLastSavedAt(new Date());
      if (manual) toast.success(t('editor.saved'));
    } catch (err: any) {
      setStatus('error');
      if (manual) toast.error(err.message || t('editor.error'));
    } finally {
      savingRef.current = false;
      if (queuedRef.current) { queuedRef.current = false; persist(); }
    }
  }, [quizId]);

  // Avtosaqlash: o'zgarishdan 1.5 soniya keyin
  useEffect(() => {
    if (loading) return;
    if (skipNextRef.current) { skipNextRef.current = false; return; }
    setStatus('dirty');
    const h = setTimeout(() => persist(), 1500);
    return () => clearTimeout(h);
  }, [title, subject, timeLimit, questions]);

  // Saqlanmagan o'zgarish bilan sahifani yopishdan ogohlantirish
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (status === 'dirty' || status === 'saving') { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const doExport = async (format: ExportFormat) => {
    if (!quizId) return;
    const r = await downloadExport(authFetch, quizId, format, title || 'test');
    if (r.ok) toast.success(t('export.done'));
    else if (r.paywall) { toast.info(r.message || t('toast.paywall')); navigate('/pricing'); }
    else toast.error(r.message || t('common.error'));
  };

  // Paywall ko'rsatish
  if (!isProOrMaster) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-paper border rounded-card p-8 md:p-10 border-marker relative overflow-hidden">
          <div className="w-20 h-20 rounded-card bg-marker-soft border-2 border-marker text-ink flex items-center justify-center mx-auto mb-6">
            <Crown className="w-10 h-10" />
          </div>

          <span className="text-sm font-bold text-ink bg-marker-soft px-4 py-1.5 rounded-full border border-marker mb-4 inline-block">
            PRO TARIF IMKONIYATI
          </span>

          <h2 className="text-2xl sm:text-3xl font-extrabold text-ink mb-3">
            Test Muharriri (Editor)
          </h2>

          <p className="text-base text-ink-2 leading-relaxed mb-8 max-w-md mx-auto font-medium">
            Test savollarini tahrirlash, yangi savol qo'shish va qayta HEMIS shablonida yuklab olish imkoniyati <strong>Sessiya Pro</strong> va <strong>Grand Master</strong> tariflarida ochiq.
          </p>

          <button
            onClick={() => navigate('/pricing')}
            className="w-full py-4 bg-marker text-on-marker font-bold text-sm rounded-btn flex items-center justify-center gap-2 mb-4 transition-colors"
          >
            <span>Tariflarni ko'rish</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button 
            onClick={() => navigate(-1)}
            className="text-sm font-bold text-ink-3 hover:text-ink"
          >
            Orqaga qaytish
          </button>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p role="alert" className="text-base text-ink-2 mb-6">{loadError}</p>
        <button onClick={() => navigate('/library')} className="px-5 py-2.5 rounded-full bg-paper border border-line text-ink text-sm font-bold min-h-11">
          Kutubxonaga qaytish
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto w-full pt-4 pb-24 px-4">
      
      {/* Yuqori panel */}
      <div className="flex items-center justify-between gap-3 mb-6 flex-wrap">
        <button 
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-ink-3 hover:text-ink font-bold text-sm bg-paper border border-line px-4 py-2 rounded-full transition-colors min-h-11"
        >
          <ArrowLeft className="w-4 h-4" /> Orqaga
        </button>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-paper border border-line rounded-full p-1" role="group" aria-label={t('export.title')}>
            <Download className="w-3.5 h-3.5 text-link ml-2" aria-hidden="true" />
            {(['txt', 'docx', 'xlsx'] as ExportFormat[]).map((f) => (
              <button key={f} onClick={() => doExport(f)} className="px-2.5 py-1 rounded-full text-sm font-bold text-ink-2 hover:bg-pen-soft transition-colors min-h-11" title={`${t('export.title')} .${f}`}>
                {f}
              </button>
            ))}
          </div>

          <span
            role="status"
            aria-live="polite"
            className={cn('hidden sm:inline text-sm font-bold px-2', status === 'error' ? 'text-red' : status === 'saved' ? 'text-green' : 'text-ink-3')}
          >
            {status === 'saving' ? t('editor.saving') : status === 'dirty' ? t('editor.unsaved') : status === 'error' ? t('editor.error') : status === 'saved' && lastSavedAt ? `${t('editor.saved')} ${lastSavedAt.toLocaleTimeString()}` : ''}
          </span>

          <button
            onClick={() => persist(true)}
            disabled={status === 'saving'}
            className="flex items-center gap-2 px-5 py-2.5 bg-pen text-on-pen rounded-full font-bold text-sm transition-colors min-h-11"
          >
            <Save className="w-4 h-4" />
            <span>{status === 'saving' ? t('editor.saving') : t('common.save')}</span>
          </button>
        </div>
      </div>

      {/* Test sarlavhasi kartasi */}
      <div className="bg-paper border rounded-card p-6 sm:p-8 mb-6 border-line">
        <label className="text-sm font-bold text-link block mb-2">
          Test Nomi
        </label>
        <input 
          type="text" 
          value={title} 
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Test nomini kiriting..."
          className="w-full text-xl sm:text-2xl font-extrabold bg-transparent border-b border-line focus:border-pen pb-2 text-ink placeholder:text-ink-3 mb-6"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-bold text-ink-3 block mb-1.5">Fan / Kategoriya</label>
            <input 
              type="text" 
              value={subject} 
              onChange={(e) => setSubject(e.target.value)}
              className="w-full bg-paper border border-line rounded-xl px-3.5 py-2 text-sm text-ink focus:border-pen"
            />
          </div>
          <div>
            <label className="text-sm font-bold text-ink-3 block mb-1.5">Vaqt chegarasi (daqiqa, 0 = cheklanmagan)</label>
            <input 
              type="number" 
              min={0}
              value={timeLimit} 
              onChange={(e) => setTimeLimit(parseInt(e.target.value) || 0)}
              className="w-full bg-paper border border-line rounded-xl px-3.5 py-2 text-sm text-ink focus:border-pen"
            />
          </div>
        </div>
      </div>

      {/* Savollar ro'yxati */}
      <div className="space-y-4 mb-8">
        {questions.map((q, qIdx) => (
          <div key={qIdx} className="bg-paper border rounded-card p-6 border-line hover:border-pen transition-colors">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-link">
                Savol {qIdx + 1} / {questions.length}
              </span>
              {questions.length > 1 && (
                <button 
                  onClick={() => removeQuestion(qIdx)}
                  className="text-red hover:text-red p-1.5 rounded-lg hover:bg-pen-soft transition-colors"
                  title="Savolni o'chirish"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <textarea 
              value={q.question}
              onChange={(e) => handleQuestionChange(qIdx, e.target.value)}
              rows={2}
              className="w-full bg-paper border border-line rounded-xl p-3 text-sm sm:text-base text-ink focus:border-pen mb-4 resize-none leading-relaxed"
              placeholder="Savol matnini kiriting..."
            />

            <div className="space-y-2">
              <span className="text-sm font-bold text-ink-3 block">Variantlar (to'g'ri javobni tanlang):</span>
              {q.options.map((opt, oIdx) => {
                const isCorrect = q.correctAnswer === oIdx;
                return (
                  <div 
                    key={oIdx} 
                    className={cn(
                      "flex items-center gap-2.5 p-2 rounded-xl border transition-colors",
                      isCorrect ? "bg-green-soft border-green-line/40" : "bg-paper border-line"
                    )}
                  >
                    <button 
                      onClick={() => handleCorrectAnswerChange(qIdx, oIdx)}
                      className={cn(
                        "w-6 h-6 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 transition-colors",
                        isCorrect ? "bg-green-solid text-on-pen" : "bg-desk text-ink-3 hover:bg-pen-soft"
                      )}
                      title="To'g'ri javob sifatida belgilash"
                    >
                      {String.fromCharCode(65 + oIdx)}
                    </button>
                    <input 
                      type="text" 
                      value={opt}
                      onChange={(e) => handleOptionChange(qIdx, oIdx, e.target.value)}
                      className="flex-1 bg-transparent border-none text-sm text-ink-2"
                    />
                    {isCorrect && (
                      <Check className="w-4 h-4 text-green shrink-0 mr-1" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Savol qo'shish tugmasi */}
      <button 
        onClick={addQuestion}
        className="w-full py-4 border-2 border-dashed border-line hover:border-pen rounded-btn text-sm font-bold text-ink-2 hover:text-ink hover:bg-pen-soft flex items-center justify-center gap-2 transition-colors mb-8"
      >
        <Plus className="w-4 h-4" /> Yangi Savol Qo'shish
      </button>

    </div>
  );
}
