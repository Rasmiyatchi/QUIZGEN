/** Fayl yuklash: fayl → savollar → saqlangan test. Kabinet va "Yangi test" sahifasi shu yerdan foydalanadi. */
import type { GateChat } from '../../shared/gate';
import { tooBigFile } from '../../shared/media';
import { useCallback, useRef, useState } from 'react';
import { ApiError, useApi } from './api';
import { useAppConfig } from './app-config';
import { mergeDraft, type DraftQuestion } from '../../shared/draft';

export const FILE_TYPES = '.docx,.pdf,.txt';

export interface UploadProblem {
  text: string;
  /** pick — boshqa fayl tanlash, retry — shu faylni qayta yuborish, plans — tariflar, join — avval kanalga a'zo bo'lish (v6/F9.3) */
  action: 'pick' | 'retry' | 'plans' | 'join';
  channels?: GateChat[];
}

/** Bitta testga sig'magan fayl bir nechta testga bo'lingan: tekshirish sahifasi qismlarini shu yerdan biladi (sahifa manzili bilan birga saqlanadi) */
export interface Split { text: string; parts: { id: string; label: string; review_count: number }[] }

export interface UploadedQuiz {
  id: string;
  slug: string;
  title: string;
  visibility: string;
  total_questions: number;
  review_count?: number;
  /** AI yoki tarif chegarasi haqida eslatma */
  notice?: string;
  split?: Split;
}
export const splitOf = (saved: { parts?: Split['parts']; notice?: string }): Split | undefined => (saved.parts ? { text: saved.notice || '', parts: saved.parts } : undefined);

/** O'qilgan, hali saqlanmagan fayl */
export interface FileDraft { title: string; questions: DraftQuestion[]; source: string; notice?: string }

const UNREADABLE = "Bu fayldan savol topa olmadik. Savollar ++++ yoki 1., 2. bilan ajratilganini tekshiring.";

export function uploadProblem(e: unknown, maxMb: number): UploadProblem {
  if (!(e instanceof ApiError)) return { text: UNREADABLE, action: 'pick' };
  if (e.status === 413) return { text: maxMb ? tooBigFile(maxMb) : e.message, action: 'pick' };
  if (e.status === 402) return { text: e.message, action: 'plans' };
  if (e.code === 'SUBSCRIBE') return { text: e.message, action: 'join', channels: e.data.channels };
  if (e.code === 'VALIDATION') {
    // "questions.241.options.2": fayldagi bitta savol sig'magan, qolganlari joyida
    const at = /^questions\.(\d+)/.exec(e.data?.details?.[0]?.field || '')?.[1];
    if (at) return { text: `${Number(at) + 1}-savol yoki uning varianti juda uzun. Fayldagi shu joyda ajratuvchi tushib qolmaganini tekshiring.`, action: 'pick' };
  }
  if (e.status === 429) return { text: "Hozir fayllar ko'p. Bir daqiqadan keyin qayta yuboring.", action: 'retry' };
  if (e.status === 0 || e.status === 422) return { text: e.message, action: 'retry' };
  // HEMIS yozuvi topilmadi, AI ham yordam bera olmadi (kalit yo'q, o'chiq, budjet tugagan, javob bermadi)
  if (e.code?.startsWith('AI_') || !e.code) return { text: UNREADABLE, action: 'pick' };
  return { text: e.message, action: 'pick' };
}

/** onDraft berilsa, fayl o'qiladi, lekin saqlanmaydi: savollarni odam avval o'zi ko'radi */
export function useQuizUpload(onDone: (quiz: UploadedQuiz) => void, onDraft?: (draft: FileDraft) => void) {
  const api = useApi();
  const maxMb = useAppConfig()?.maxUploadMb || 0;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  /** O'qilgan, lekin saqlanmagan fayl: qayta urinishda ikkinchi marta o'qilmaydi (AI limiti ham ketmaydi) */
  const parsed = useRef<{ file: File; questions: DraftQuestion[]; source: string; notice?: string } | null>(null);
  const running = useRef(false);

  const upload = useCallback(async (next: File) => {
    if (running.current) return;
    setFile(next);
    setProblem(null);
    if (/\.doc$/i.test(next.name)) return setProblem({ text: "Bu Word'ning eski formati (.doc). Faylni Word'da .docx qilib saqlang va qayta yuklang.", action: 'pick' });
    if (!FILE_TYPES.split(',').some((ext) => next.name.toLowerCase().endsWith(ext))) return setProblem({ text: 'Bu turdagi fayl ochilmaydi. Word (.docx), PDF yoki matn (.txt) fayl yuklang.', action: 'pick' });
    if (maxMb && next.size > maxMb * 1024 * 1024) return setProblem({ text: tooBigFile(maxMb), action: 'pick' });
    running.current = true;
    setBusy(true);
    try {
      if (parsed.current?.file !== next) {
        const form = new FormData();
        form.append('file', next);
        const d = await api('POST', '/api/generate-quiz', form);
        parsed.current = { file: next, questions: mergeDraft(d.questions || [], d.review), source: d.source || 'hemis', notice: d.notice };
      }
      const { questions, source, notice } = parsed.current!;
      if (!questions.length) throw new Error();
      const title = next.name.replace(/\.[^/.]+$/, '').slice(0, 200);
      if (onDraft) return onDraft({ title, questions, source, notice });
      const saved = await api('POST', '/api/quizzes', { title: title || undefined, sourceType: source, questions, timeLimitMinutes: 0, temporary: true });
      parsed.current = null;
      const split = splitOf(saved);
      onDone({ ...saved.quiz, split, notice: [notice, !split && saved.notice].filter(Boolean).join(' ') || undefined });
    } catch (e) {
      setProblem(uploadProblem(e, maxMb));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [api, maxMb, onDone, onDraft]);

  return { file, busy, problem, maxMb, upload, clear: () => { setProblem(null); setFile(null); } };
}
