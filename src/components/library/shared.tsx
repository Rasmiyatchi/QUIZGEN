import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2 } from 'lucide-react';
import { useApi } from '../../lib/api';
import RoomInvite from '../RoomInvite';
import TelegramShare from '../TelegramShare';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';

/** Kutubxona ro'yxatlaridagi test (/api/library/public, mine, saved) */
export interface LibraryQuiz {
  id: string;
  title: string;
  slug?: string;
  category?: string;
  subject?: string;
  visibility: 'public' | 'private' | 'unlisted';
  total_questions?: number;
  attempts_count?: number;
  is_featured?: number;
  isOwn?: boolean;
  isSaved?: boolean;
  /** Faqat o'z testlarida */
  ticket_no?: number | null;
  review_count?: number;
  /** Yechganlar "Javob xato" degan savollar soni */
  reported_count?: number;
  /** Bitta fayldan chiqqan qismlarda bir xil */
  bundle_id?: string | null;
  /** Vaqtincha saqlangan: shu paytda o'chadi, ms */
  expires_at?: number | null;
  time_limit_minutes?: number;
  /** Faqat saqlanganlarda */
  folder_id?: string | null;
  /** Egasi belgilagan OTM (qisqa nomi) va fan */
  otm_name?: string | null;
  fan_name?: string | null;
}

/** Bitta OTMning bitta fani: /library/<otm>/<fan> */
export interface LibrarySection { otm: { slug: string; name: string; short: string | null }; fan: { slug: string; name: string }; tests: number }

export const quizUrl = (quiz: { id: string; slug?: string }) => `/q/${quiz.slug || quiz.id}`;
/** Qidiruvda o', oʻ va o‘ bir xil */
export const plain = (s: string) => s.toLowerCase().replace(/[ʻʼ‘’`]/g, "'");

export const solvedText = (quiz: LibraryQuiz) => (quiz.attempts_count ? `${quiz.attempts_count} marta yechilgan` : 'Hali yechilmagan');
/** "Tibbiyot, 318 marta yechilgan" yoki "SamDU, Falsafa, 12 marta yechilgan" */
export const about = (quiz: LibraryQuiz) => `${[quiz.otm_name, quiz.fan_name || quiz.category || quiz.subject || 'Umumiy'].filter(Boolean).join(', ')}, ${solvedText(quiz).replace('Hali', 'hali')}`;
export const cardGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4.5';

export function ShareDialog({ quiz, onClose }: { quiz: LibraryQuiz; onClose: () => void }) {
  const toast = useToast();
  const url = window.location.origin + quizUrl(quiz);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast.success('Havola nusxalandi.'); onClose(); } catch { toast.info(url); }
  };
  return (
    <Dialog
      title="Testni ulashish"
      onClose={onClose}
      actions={<>
        <RoomInvite quiz={quiz} />
        <TelegramShare quiz={quiz} url={url} />
        <Button size="sm" onClick={copy}><Link2 className="size-5" aria-hidden="true" />Nusxalash</Button>
      </>}
    >
      <p>«{quiz.title}» shu havoladan ochiladi:</p>
      <p className="mt-2 font-mono text-[15px] break-all text-ink">{url}</p>
    </Dialog>
  );
}

export const REASONS = [
  ['incorrect_answers', "Javoblari noto'g'ri"],
  ['offensive_content', 'Nomaqbul yoki haqoratli matn'],
  ['copyright', 'Mualliflik huquqi buzilgan'],
  ['spam', 'Spam yoki keraksiz fayl'],
  ['other', 'Boshqa sabab'],
];

export function ReportDialog({ quiz, onClose }: { quiz: LibraryQuiz; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [reason, setReason] = useState(REASONS[0][0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const d = await api('POST', `/api/quizzes/${quiz.id}/report`, { reason, details: details.trim() || undefined });
      toast.info(d.message);
      onClose();
    } catch (e: any) {
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Test ustidan shikoyat"
      onClose={onClose}
      actions={<><Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button><Button size="sm" loading={busy} onClick={send}>Yuborish</Button></>}
    >
      <p className="break-words">«{quiz.title}»</p>
      <label className="mt-4 block font-semibold text-ink">Sabab
        <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${field} mt-1.5 min-h-12`}>
          {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="mt-4 block font-semibold text-ink">Izoh, xohlasangiz
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} rows={3} placeholder="Qaysi savolda nima xato" className={`${field} mt-1.5`} />
      </label>
    </Dialog>
  );
}

/** Begona testdan o'zingizga nusxa: nusxani tahrirlash mumkin */
export function useFork() {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  return async (quiz: LibraryQuiz) => {
    try {
      await api('POST', `/api/quizzes/${quiz.id}/fork`);
      toast.success(`«${quiz.title}» nusxasi testlaringizga qo'shildi.`);
      navigate('/library?tab=mine');
    } catch (e: any) {
      toast.error(e.message);
    }
  };
}
