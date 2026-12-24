import { useState } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { useApi } from '../lib/api';
import { useToast } from './Toast';
import { Button } from './ui/Button';

/** "Kutubxonaga qo'shish": yangi test faqat havola bilan ochiladi, ommaviy qilish egasining alohida qarori (E1). */
export default function AddToLibrary({ quizId, visibility, onChange }: { quizId: string; visibility: string; onChange: (v: 'public') => void }) {
  const api = useApi();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (visibility === 'public') {
    return <p className="flex min-h-11 items-center gap-2 font-bold text-green" role="status"><Check className="size-5" strokeWidth={3} aria-hidden="true" /> Kutubxonada, hamma topa oladi</p>;
  }

  const add = async () => {
    setBusy(true);
    try {
      await api('PATCH', `/api/quizzes/${quizId}/settings`, { visibility: 'public' });
      onChange('public');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-ink-2">Kutubxonaga qo'ysangiz, boshqa talabalar ham topib yechadi.</p>
      <Button variant="outline" size="sm" loading={busy} onClick={add}>{!busy && <BookOpen className="size-5" aria-hidden="true" />} Kutubxonaga qo'shish</Button>
    </div>
  );
}
