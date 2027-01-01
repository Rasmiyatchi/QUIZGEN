import { useCallback, useImperativeHandle, useRef, useState, type DragEvent, type Ref } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp, Loader2, Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';
import { FILE_TYPES, useQuizUpload, type FileDraft, type UploadedQuiz } from '../lib/upload';
import GateNotice from './GateNotice';
import { useToast } from './Toast';
import { Button } from './ui/Button';

/** Sahifadagi boshqa tugma ham shu joyning fayl oynasini ocha olishi uchun */
export interface FileDropHandle { pick: () => void }

interface FileDropProps {
  ref?: Ref<FileDropHandle>;
  /** Ekrandagi asosiy tugma shu yerda */
  primary?: boolean;
  /** Berilsa, fayl saqlanmaydi: o'qilgan savollar shu yerga keladi */
  onDraft?: (draft: FileDraft) => void;
  className?: string;
}

/**
 * Fayl tashlanadigan joy: tanlangan zahoti testga aylanadi va tekshirish sahifasi ochiladi.
 * Xato bo'lsa, shu joyning o'zida bir gap va bitta tugma chiqadi.
 */
export default function FileDrop({ ref, primary = false, onDraft, className }: FileDropProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const onDone = useCallback((quiz: UploadedQuiz) => {
    if (quiz.notice) toast.info(quiz.notice);
    navigate(`/review/${quiz.id}`, { state: { split: quiz.split } });
  }, [navigate, toast]);
  const { file, busy, problem, maxMb, upload } = useQuizUpload(onDone, onDraft);

  const pick = () => { if (!busy) input.current?.click(); };
  useImperativeHandle(ref, () => ({ pick }));
  const start = (f?: File) => {
    if (!f) return;
    upload(f);
    // Yuqoridagi tugmadan tanlangan bo'lsa ham, jarayon ko'rinib tursin
    box.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); start(e.dataTransfer.files?.[0]); };

  const join = problem?.action === 'join' ? problem.channels : undefined;
  return (
    <div
      ref={box}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={onDrop}
      className={cn('flex scroll-my-6 flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-card border-2 border-dashed px-6 py-6', problem && !join ? 'border-red-line/60 bg-red-soft' : 'border-pen/50 bg-paper', over && 'border-pen bg-pen-soft', className)}
    >
      <input ref={input} type="file" accept={FILE_TYPES} className="sr-only" tabIndex={-1} aria-label="Test fayli" data-testid="file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; start(f); }} />
      <div className="min-w-0 flex-[1_1_240px]" aria-live="polite">
        {busy ? (
          <>
            <p className="text-lg font-bold break-words">{file?.name}</p>
            <p className="flex items-center gap-2 text-ink-2"><Loader2 className="size-5 shrink-0 animate-spin text-link" aria-hidden="true" />Savollar ajratilyapti. Sahifani yopmang.</p>
          </>
        ) : join && file ? (
          <GateNotice key={problem.text} action="file" channels={join} file={file.name} onJoined={() => upload(file)} />
        ) : problem ? (
          <p className="text-[17px] leading-snug font-semibold">{problem.text}</p>
        ) : (
          <button type="button" onClick={pick} className="flex w-full flex-wrap items-center gap-x-5 gap-y-3.5 text-left">
            <FileUp className="size-8.5 shrink-0 text-link" aria-hidden="true" />
            <span className="min-w-0 flex-[1_1_200px]">
              <span className="block text-lg font-bold">{isTma() ? 'Yangi test faylini yuklang' : 'Yangi test faylini shu yerga tashlang'}</span>
              <span className="block text-ink-3">HEMIS formati bepul. <span className="font-mono text-[15px]">{FILE_TYPES.replaceAll(',', ' ')}</span>{maxMb ? `, ${maxMb} MB gacha` : ''}</span>
            </span>
          </button>
        )}
      </div>
      {!busy && problem && !join && (
        problem.action === 'plans' ? <Button to="/pricing" variant="outline">Tariflarni ko'rish</Button>
          : problem.action === 'retry' && file ? <Button variant="outline" onClick={() => upload(file)}>Qayta urinish</Button>
          : <Button variant="outline" onClick={pick}>Boshqa fayl tanlash</Button>
      )}
      {!busy && !problem && primary && <Button onClick={pick}><Upload className="size-5" strokeWidth={2.4} aria-hidden="true" />Fayl tanlash</Button>}
    </div>
  );
}
