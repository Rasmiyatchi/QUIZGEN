import { memo, useEffect, useState, type KeyboardEvent } from 'react';
import { Check, ImagePlus, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { acceptText, isMediaReason, reasonOf } from '../../../shared/draft';
import { MAX_IMAGES_PER_PLACE, type Img } from '../../../shared/media';
import { useApi } from '../../lib/api';
import { pickImage, uploadImage } from '../../lib/image-upload';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { field } from '../ui/field';
import { Pictures, shownWidth } from '../ui/Picture';
import { changeImages, isOpen, MAX_OPTIONS, problemOf, type Change, type EditableQuestion } from './questions';

interface CardProps {
  n: number;
  q: EditableQuestion;
  /** Kamchilik faqat saqlashga urinilgandan keyin ko'rsatiladi */
  strict: boolean;
  onEdit: (key: string, change: Change) => void;
  onRemove: (key: string) => void;
}

const letter = (k: number) => String.fromCharCode(65 + k);
const iconButton = 'flex size-11 shrink-0 items-center justify-center rounded-[9px] text-ink-3';
const oneLine = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };

/** Qo'yilgan rasmlar: bosilsa kattalashadi, yonida almashtirish va o'chirish */
function Attached({ images, name, onReplace, onRemove }: { images?: Img[]; name: string; onReplace: (i: number) => void; onRemove: (i: number) => void }) {
  if (!images?.length) return null;
  return (
    <ul className="flex w-full flex-wrap gap-x-4 gap-y-2 py-1">
      {images.map((im, i) => {
        const alt = images.length > 1 ? `${name} rasmi ${i + 1}` : `${name} rasmi`;
        return (
          <li key={`${im.file}-${i}`} className="flex items-center gap-0.5" style={{ width: `min(100%, ${shownWidth(im, 'small') + 94}px)` }}>
            <Pictures images={[im]} alt={alt} size="small" lazy className="min-w-0 flex-1" />
            <button type="button" onClick={() => onReplace(i)} aria-label={`${alt}ni almashtirish`} title="Almashtirish" className={cn(iconButton, 'hover:text-link')}><RefreshCw className="size-5" aria-hidden="true" /></button>
            <button type="button" onClick={() => onRemove(i)} aria-label={`${alt}ni o'chirish`} title="Rasmni o'chirish" className={cn(iconButton, 'hover:text-red')}><Trash2 className="size-5" aria-hidden="true" /></button>
          </li>
        );
      })}
    </ul>
  );
}

// Bitta harf yozilganda qolgan yuzlab savol qayta chizilmasin; ekrandan tashqaridagilari umuman chizilmaydi
const QuestionCard = memo(function QuestionCard({ n, q, strict, onEdit, onRemove }: CardProps) {
  const api = useApi();
  const toast = useToast();
  /** Rasm yuklanayotgan joy: 'savol' yoki variant raqami */
  const [loading, setLoading] = useState<string | null>(null);
  const open = isOpen(q);
  const media = open && isMediaReason(q.reviewReason) ? q.reviewReason : null;
  const problem = strict ? problemOf(q) : null;
  const setOption = (k: number, text: string) => onEdit(q.key, (x) => ({ ...x, options: x.options.map((o, i) => (i === k ? text : o)) }));
  // To'g'ri variant o'chirilsa, javob qaytadan belgilanadi: birinchi variant jimgina tanlanmaydi
  const dropOption = (k: number) => onEdit(q.key, (x) => ({ ...x, options: x.options.filter((_, i) => i !== k), optionImages: x.optionImages?.filter((_, i) => i !== k), correctAnswer: x.correctAnswer === k ? -1 : x.correctAnswer > k ? x.correctAnswer - 1 : x.correctAnswer }));

  /** at berilsa shu rasm almashadi, berilmasa oxiriga qo'shiladi */
  const putImage = (slot: number | null, at?: number) => pickImage(async (file) => {
    setLoading(String(slot ?? 'savol'));
    try {
      const image = await uploadImage(api, file);
      onEdit(q.key, (x) => changeImages(x, slot, (list) => (at === undefined ? [...list, image] : list.map((old, i) => (i === at ? image : old)))));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(null);
    }
  });
  const attached = (slot: number | null) => ({
    images: slot === null ? q.images : q.optionImages?.[slot],
    name: slot === null ? `${n}-savol` : `${n}-savol, ${letter(slot)} variant`,
    onReplace: (i: number) => putImage(slot, i),
    onRemove: (i: number) => onEdit(q.key, (x) => changeImages(x, slot, (list) => list.filter((_, k) => k !== i))),
  });
  const room = (list?: Img[]) => (list?.length ?? 0) < MAX_IMAGES_PER_PLACE;

  return (
    <li id={`savol-${q.key}`} className={cn('rounded-card border bg-paper px-4 pt-2.5 pb-4 [contain-intrinsic-height:auto_430px] [content-visibility:auto] sm:px-6 sm:pb-6', problem ? 'border-red-line' : open ? 'border-marker' : 'border-line')}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-mono font-bold">{n}-savol</h3>
        <button type="button" onClick={() => onRemove(q.key)} aria-label={`${n}-savolni o'chirish`} title="Savolni o'chirish" className="-mr-2.5 flex size-11 items-center justify-center rounded-xl text-ink-3 hover:bg-red-soft hover:text-red"><Trash2 className="size-5" aria-hidden="true" /></button>
      </div>
      {problem && <p className="mb-2 font-semibold text-red first-letter:uppercase">{problem}.</p>}
      <textarea value={q.question} maxLength={2000} rows={2} onChange={(e) => onEdit(q.key, (x) => ({ ...x, question: e.target.value }))} placeholder="Savol matni" aria-label={`${n}-savol matni`} className={cn(field, 'field-sizing-content resize-none text-[17px] font-semibold')} />
      <Attached {...attached(null)} />
      {room(q.images) && (
        <button type="button" disabled={loading !== null} onClick={() => putImage(null)} aria-label={`${n}-savolga rasm qo'shish`} className="flex min-h-11 items-center gap-2 font-bold text-link disabled:text-ink-3">
          <ImagePlus className="size-5" aria-hidden="true" />{loading === 'savol' ? 'Yuklanmoqda…' : "Rasm qo'shish"}
        </button>
      )}
      {open && (
        <div className="mt-3 rounded-xl bg-marker-soft px-4 py-3">
          <p className="font-semibold">{reasonOf(q)}. {!media ? 'Hozir belgilang yoki keyinroqqa qoldiring.' : q.correctAnswer < 0 && `${acceptText(q)} bo'lsa, to'g'ri javobning harfini bosing.`}</p>
          {media && q.correctAnswer >= 0 && <Button variant="outline" size="sm" className="my-2" onClick={() => onEdit(q.key, (x) => ({ ...x, needsReview: false }))}>{acceptText(q)}</Button>}
          {q.sourceText && (
            <details>
              <summary className="flex min-h-11 w-fit items-center font-bold text-link">Faylda qanday yozilgan</summary>
              <pre className="pb-1 font-mono text-[15px] leading-relaxed break-words whitespace-pre-wrap">{q.sourceText}</pre>
            </details>
          )}
        </div>
      )}
      <div role="group" aria-label={`${n}-savol variantlari`} className="mt-3 flex flex-col gap-2">
        {q.options.map((text, k) => {
          const right = q.correctAnswer === k;
          return (
            <div key={k} className={cn('flex flex-wrap items-center gap-1 rounded-xl border-[1.5px] p-1', right ? 'border-green-line bg-green-soft' : 'border-line')}>
              <button type="button" aria-pressed={right} aria-label={`${letter(k)}, to'g'ri javob`} title="To'g'ri javob deb belgilash" onClick={() => onEdit(q.key, (x) => ({ ...x, correctAnswer: k, needsReview: x.needsReview && !isMediaReason(x.reviewReason) }))} className={cn('flex size-11 shrink-0 items-center justify-center rounded-[9px] font-mono font-bold', right ? 'bg-green-solid text-on-pen' : 'bg-desk text-ink-2 hover:bg-pen-soft')}>
                {right ? <Check className="size-5" strokeWidth={3} aria-hidden="true" /> : letter(k)}
              </button>
              <textarea value={text} maxLength={1000} rows={1} onKeyDown={oneLine} onChange={(e) => setOption(k, e.target.value.replace(/\n/g, ' '))} placeholder={`${letter(k)} variant`} aria-label={`${n}-savol, ${letter(k)} variant`} className="field-sizing-content min-h-11 min-w-0 flex-1 resize-none rounded-[9px] bg-transparent px-2.5 py-2.5 leading-normal text-ink placeholder:text-ink-3" />
              {room(q.optionImages?.[k]) && <button type="button" disabled={loading !== null} onClick={() => putImage(k)} aria-label={loading === String(k) ? 'Rasm yuklanmoqda' : `${n}-savol, ${letter(k)} variantga rasm qo'shish`} title="Rasm qo'shish" className={cn(iconButton, 'hover:text-link disabled:opacity-50', loading === String(k) && 'animate-pulse text-link')}><ImagePlus className="size-5" aria-hidden="true" /></button>}
              {q.options.length > 2 && <button type="button" onClick={() => dropOption(k)} aria-label={`${letter(k)} variantni o'chirish`} className={cn(iconButton, 'hover:text-red')}><X className="size-5" aria-hidden="true" /></button>}
              <Attached {...attached(k)} />
            </div>
          );
        })}
      </div>
      {q.options.length < MAX_OPTIONS && <button type="button" onClick={() => onEdit(q.key, (x) => ({ ...x, options: [...x.options, ''] }))} className="mt-1.5 flex min-h-11 items-center gap-2 font-bold text-link"><Plus className="size-5" aria-hidden="true" />Variant qo'shish</button>}
    </li>
  );
});

interface ListProps extends Pick<CardProps, 'strict' | 'onEdit' | 'onRemove'> { questions: EditableQuestion[]; onAdd: () => void }

export default function QuestionList({ questions, onAdd, ...card }: ListProps) {
  // Yuzlab savol birdan chizilsa, telefon bir necha soniya qotadi: avval ko'rinadigani, qolgani bo'lak-bo'lak
  const [limit, setLimit] = useState(8);
  useEffect(() => {
    if (limit === Infinity) return;
    const id = window.setTimeout(() => setLimit(limit >= questions.length ? Infinity : limit + 8), 20);
    return () => window.clearTimeout(id);
  }, [limit, questions.length]);

  return (
    <section aria-label="Savollar">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-[22px] font-extrabold">Savollar <span className="ml-1 font-mono text-lg text-ink-3">{questions.length}</span></h2>
        <p className="text-ink-2">To'g'ri javobning harfini bosing.</p>
      </div>
      <ol className="mt-4 flex flex-col gap-4">{questions.slice(0, limit).map((q, i) => <QuestionCard key={q.key} n={i + 1} q={q} {...card} />)}</ol>
      <button type="button" onClick={onAdd} className="mt-4 flex min-h-16 w-full items-center justify-center gap-2.5 rounded-card border-2 border-dashed border-pen/50 bg-paper font-bold hover:border-pen hover:bg-pen-soft"><Plus className="size-5" aria-hidden="true" />Savol qo'shish</button>
    </section>
  );
}
