import React, { useState } from 'react';
import { BookOpen, Check, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../lib/i18n';
import { useToast } from './Toast';

/** "Kutubxonaga qo'shish": yangi test faqat havola bilan ochiladi, ommaviy qilish egasining alohida qarori (E1). */
export default function AddToLibrary({ quizId, visibility, onChange }: { quizId: string; visibility: string; onChange: (v: 'public') => void }) {
  const { authFetch } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (visibility === 'public') {
    return <p className="text-sm font-bold text-green flex items-center justify-center gap-1.5" role="status"><Check className="w-4 h-4" /> {t('create.inLibrary')}</p>;
  }

  const add = async () => {
    setBusy(true);
    try {
      const res = await authFetch(`/api/quizzes/${quizId}/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility: 'public' }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || t('common.error'));
      onChange('public');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-3">{t('create.toLibrary.hint')}</p>
      <button onClick={add} disabled={busy} className="px-5 py-3 rounded-btn bg-paper border border-line hover:border-pen disabled:opacity-60 text-ink-2 font-bold text-sm inline-flex items-center gap-2 min-h-11">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />} {t('create.toLibrary')}
      </button>
    </div>
  );
}
