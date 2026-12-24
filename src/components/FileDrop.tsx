import { useCallback, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { FILE_TYPES, useQuizUpload, type UploadedQuiz } from '../lib/upload';
import { useToast } from './Toast';
import { Button, buttonClass } from './ui/Button';

/**
 * Fayl tashlanadigan joy: tanlangan zahoti testga aylanadi va tekshirish sahifasi ochiladi.
 * Xato bo'lsa, shu joyning o'zida bir gap va bitta tugma chiqadi.
 */
export default function FileDrop({ primary = false, className }: { primary?: boolean; className?: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const onDone = useCallback((quiz: UploadedQuiz) => {
    if (quiz.notice) toast.info(quiz.notice);
    navigate(`/review/${quiz.id}`);
  }, [navigate, toast]);
  const { file, busy, problem, maxMb, upload } = useQuizUpload(onDone);

  const pick = () => input.current?.click();
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) upload(f);
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={onDrop}
      className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-card border-2 border-dashed px-6 py-5.5', problem ? 'border-red-line/60 bg-red-soft' : 'border-pen/50 bg-pen-soft', over && 'border-pen bg-pen/10', className)}
    >
      <input ref={input} type="file" accept={FILE_TYPES} className="sr-only" tabIndex={-1} aria-label="Test fayli" data-testid="file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
      <div className="min-w-0 flex-[1_1_240px]" aria-live="polite">
        {busy ? (
          <>
            <p className="text-[19px] font-bold break-words">{file?.name}</p>
            <p className="flex items-center gap-2 text-ink-2"><Loader2 className="size-5 animate-spin text-link" aria-hidden="true" /> Savollar ajratilyapti. Sahifani yopmang.</p>
          </>
        ) : problem ? (
          <p className="text-[17px] leading-snug font-semibold">{problem.text}</p>
        ) : (
          <>
            <p className="text-[19px] font-bold">Yangi test faylini shu yerga tashlang</p>
            <p className="text-ink-2">HEMIS formati bepul. .docx, .pdf, .txt{maxMb ? `, ${maxMb} MB gacha` : ''}</p>
          </>
        )}
      </div>
      {!busy && (
        problem?.action === 'plans' ? <Button to="/pricing" variant="outline">Tariflarni ko'rish</Button>
          : problem?.action === 'retry' && file ? <Button variant="outline" onClick={() => upload(file)}>Qayta urinish</Button>
          : <button type="button" onClick={pick} className={buttonClass(primary && !problem ? 'primary' : 'outline')}>
              {!problem && <Upload className="size-5" strokeWidth={2.4} aria-hidden="true" />}
              {problem ? 'Boshqa fayl tanlash' : 'Fayl tanlash'}
            </button>
      )}
    </div>
  );
}
