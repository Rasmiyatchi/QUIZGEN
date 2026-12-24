/**
 * v5/F5 — Urinish javoblarini yo'qotmaslik.
 *
 * Har o'zgarish darhol shu qurilmada yoziladi, serverga esa oxirgi o'zgarishdan 1,5 soniya keyin ketadi.
 * Internet uzilsa javoblar qurilmada kutadi va ulanish tiklanganda yuboriladi. Bu yerda faqat tanlangan
 * variantlar turadi: ball ham, to'g'ri javob ham serverda.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, useApi } from './api';

export const SAVE_DELAY_MS = 1500;
const RETRY_MS = 8000;
const PREFIX = 'quizgen_progress_';
const KEEP_MS = 14 * 24 * 3600 * 1000;

export interface Progress {
  answers: number[];
  flags: boolean[];
  at: number;
  seconds: number;
  /** Serverga hali yetmagan javob bor */
  dirty: boolean;
  /** Foydalanuvchi "Yakunlash"ni bosgan, natija hali yuborilmagan */
  finishing?: boolean;
  savedAt: number;
}

export function readProgress(attemptId: string, total: number): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(PREFIX + attemptId) || 'null');
    return p && Array.isArray(p.answers) && p.answers.length === total ? p : null;
  } catch {
    return null;
  }
}

export function clearProgress(attemptId: string) {
  try { localStorage.removeItem(PREFIX + attemptId); } catch { /* maxfiy rejim */ }
}

function writeProgress(attemptId: string, p: Omit<Progress, 'savedAt'>) {
  try { localStorage.setItem(PREFIX + attemptId, JSON.stringify({ ...p, savedAt: Date.now() })); } catch { /* joy yo'q yoki maxfiy rejim: server nusxasi qoladi */ }
}

/** Tashlab ketilgan urinishlar qurilmada yig'ilib qolmasin */
function dropOldProgress() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      const savedAt = JSON.parse(localStorage.getItem(key) || '{}')?.savedAt || 0;
      if (Date.now() - savedAt > KEEP_MS) localStorage.removeItem(key);
    }
  } catch { /* maxfiy rejim */ }
}

type Snapshot = Pick<Progress, 'answers' | 'flags' | 'at' | 'seconds'>;
export type SaveState = 'ok' | 'offline' | 'session';

interface Options {
  attemptId: string | null;
  /** Ekrandagi joriy holat. Har chaqirilganda eng yangisini qaytarishi kerak */
  snapshot: () => Snapshot;
  /** false — server javobni boshqa yo'l bilan saqlaydi (o'rganish rejimi), qurilmada faqat belgi va joy turadi */
  sync: boolean;
  /** Urinish yakunlandi (shu yerda, botda yoki boshqa oynada) */
  onFinished: (attemptId: string) => void;
  /** Yakunlab bo'lmadi va buning sababi internet emas */
  onError: (message: string) => void;
}

export function useAttemptProgress({ attemptId, snapshot, sync, onFinished, onError }: Options) {
  const api = useApi();
  const [state, setState] = useState<SaveState>('ok');
  const [closing, setClosing] = useState<null | 'sending' | 'waiting'>(null);

  const timer = useRef(0);
  const edits = useRef(0);
  const synced = useRef(0);
  const finishing = useRef(false);
  const now = useRef({ attemptId, snapshot, sync, onFinished, onError });
  now.current = { attemptId, snapshot, sync, onFinished, onError };

  const store = useCallback(() => {
    if (attemptId) writeProgress(attemptId, { ...now.current.snapshot(), dirty: edits.current > synced.current, finishing: finishing.current });
  }, [attemptId]);

  const later = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };

  /** Yuborilmagan javob bo'lsa, hozir yuboradi. `leaving` — sahifa yopilyapti, so'rov undan keyin ham yakunlansin. */
  const flush = useCallback(async (leaving = false) => {
    // Ekranda boshqa urinish ochilgan bo'lsa, uning javoblari eskisiga yozilmasin
    if (!attemptId || now.current.attemptId !== attemptId || finishing.current || edits.current <= synced.current) return;
    window.clearTimeout(timer.current);
    const version = edits.current;
    const { answers, seconds } = now.current.snapshot();
    try {
      await api('PUT', `/api/attempts/${attemptId}/answers`, { answersGiven: answers, timeSpentSeconds: seconds }, { keepalive: leaving });
      synced.current = Math.max(synced.current, version);
      if (!finishing.current) store();
      setState('ok');
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409) { clearProgress(attemptId); now.current.onFinished(attemptId); return; }
      // Boshqa oynada boshidan boshlangan: eskisi o'chirilgan, qayta urinishdan foyda yo'q
      if (err.status === 404) { clearProgress(attemptId); synced.current = edits.current; now.current.onError("Bu urinish boshqa oynada boshidan boshlangan. Sahifani yangilang."); return; }
      setState(err.status === 401 ? 'session' : 'offline');
      if (!leaving && err.status !== 401) later(() => flush(), RETRY_MS);
    }
  }, [api, attemptId, store]);

  /** Javob o'zgardi */
  const touch = useCallback(() => {
    if (now.current.sync) {
      edits.current++;
      later(() => flush(), SAVE_DELAY_MS);
    }
    // Holat React'da yangilangach yoziladi
    window.setTimeout(store, 0);
  }, [flush, store]);

  const finish = useCallback(async () => {
    if (!attemptId) return;
    finishing.current = true;
    window.clearTimeout(timer.current);
    store();
    setClosing('sending');
    const { answers, seconds } = now.current.snapshot();
    try {
      await api('POST', `/api/attempts/${attemptId}/finish`, { answersGiven: answers, timeSpentSeconds: seconds });
      clearProgress(attemptId);
      now.current.onFinished(attemptId);
    } catch (e) {
      const err = e as ApiError;
      if (err.offline) {
        setState('offline');
        setClosing('waiting');
        later(() => finish(), RETRY_MS);
        return;
      }
      finishing.current = false;
      store();
      setClosing(null);
      if (err.status === 401) setState('session');
      else now.current.onError(err.message);
    }
  }, [api, attemptId, store]);

  useEffect(() => { dropOldProgress(); }, []);

  // Yangi urinish: hisob boshidan
  useEffect(() => {
    edits.current = 0;
    synced.current = 0;
    finishing.current = false;
    setState('ok');
    setClosing(null);
    return () => window.clearTimeout(timer.current);
  }, [attemptId]);

  useEffect(() => {
    const online = () => { if (finishing.current) finish(); else flush(); };
    const hidden = () => { flush(document.visibilityState === 'hidden'); };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', hidden);
    const leave = () => { flush(true); };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
      flush(true);
    };
  }, [flush, finish]);

  return { state, closing, touch, finish, store };
}
