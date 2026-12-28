import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Check } from 'lucide-react';
import { useApi } from '../lib/api';
import PlaceFields, { placeBody, placeDraft, placeText, type QuizPlace } from './PlaceFields';
import { useToast } from './Toast';
import { Button } from './ui/Button';

interface AddToLibraryProps {
  quizId: string;
  visibility: string;
  place?: QuizPlace | null;
  onChange: (v: 'public', place: QuizPlace | null) => void;
}

/** "Kutubxonaga qo'shish": yangi test faqat havola bilan ochiladi, ommaviy qilish egasining alohida qarori (E1). OTM va fan ixtiyoriy (v6/F6). */
export default function AddToLibrary({ quizId, visibility, place, onChange }: AddToLibraryProps) {
  const api = useApi();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => placeDraft(place));
  const added = visibility === 'public';

  const save = async () => {
    setBusy(true);
    try {
      const d = await api('PATCH', `/api/quizzes/${quizId}/settings`, { ...(added ? {} : { visibility: 'public' }), ...placeBody(draft) });
      onChange('public', d.place ?? null);
      setDraft(placeDraft(d.place));
      setEditing(false);
    } catch (e: any) {
      toast.error(e.data?.details?.[0]?.message || e.message);
    } finally {
      setBusy(false);
    }
  };
  const fields = <div className="grid w-full max-w-[520px] grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-3"><PlaceFields value={draft} onChange={setDraft} remember={!place} /></div>;

  if (added) {
    const text = placeText(place);
    return (
      <div className="flex flex-col items-start gap-1">
        <p className="flex min-h-11 items-center gap-2 font-bold text-green" role="status"><Check className="size-5 shrink-0" strokeWidth={3} aria-hidden="true" /> Kutubxonada, hamma topa oladi</p>
        {text && !editing && <p className="break-words text-ink-2">{place?.path ? <Link to={place.path} className="flex min-h-11 items-center font-bold text-link underline">{text}</Link> : text}</p>}
        {editing ? (
          <>
            {fields}
            <div className="mt-2 flex flex-wrap gap-2.5">
              <Button variant="outline" size="sm" onClick={() => { setEditing(false); setDraft(placeDraft(place)); }} disabled={busy}>Bekor qilish</Button>
              <Button size="sm" loading={busy} onClick={save}>Saqlash</Button>
            </div>
          </>
        ) : <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-left font-bold text-link hover:underline">{text ? "OTM va fanini o'zgartirish" : 'OTM va fanini yozish'}</button>}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-ink-2">Kutubxonaga qo'ysangiz, boshqa talabalar ham topib yechadi. Xuddi shu fayl u yerda bo'lsa, ro'yxatda bittasi ko'rinadi: eng ko'p yechilgani.</p>
      {fields}
      <Button variant="outline" size="sm" loading={busy} onClick={save}>{!busy && <BookOpen className="size-5" aria-hidden="true" />} Kutubxonaga qo'shish</Button>
    </div>
  );
}
