import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff, ZoomIn } from 'lucide-react';
import { imageUrl, textBeside, type Img } from '../../../shared/media';
import { cn } from '../../lib/utils';
import { AnswerOption, type AnswerOptionProps } from './AnswerOption';
import { Button } from './Button';
import { Dialog } from './Dialog';

/** Rasm balandligi shundan oshmaydi: savol, rasm va variantlar bitta ekranga sig'sin */
const MAX_HEIGHT = { question: 340, option: 150, small: 110 };
type Size = keyof typeof MAX_HEIGHT;

const RETRY_MS = [1500, 4000, 10_000, 30_000];

interface PicProps { image: Img; alt: string; lazy?: boolean; className?: string; style?: CSSProperties }

/** Joyi rasm kelguncha ham band: matn sakramaydi. Yuklanmasa, o'zi qayta urinadi va ulanish tiklanganda ham */
function Pic({ image, alt, lazy, className, style }: PicProps) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const again = () => { setFailed(false); setTries((n) => n + 1); };
  useEffect(() => {
    if (!failed) return;
    const id = RETRY_MS[tries] ? window.setTimeout(again, RETRY_MS[tries]) : 0;
    window.addEventListener('online', again);
    return () => { window.clearTimeout(id); window.removeEventListener('online', again); };
  }, [failed, tries]);
  const box = { aspectRatio: `${image.w} / ${image.h}`, ...style };
  if (failed) {
    return (
      <span className={cn('flex min-h-12 min-w-32 items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-desk px-3 text-center text-[15px] font-normal text-ink-2', className)} style={box}>
        <ImageOff className="size-5 shrink-0" aria-hidden="true" />{alt} ochilmadi
      </span>
    );
  }
  // Rasm foni doim oq: Word'dagi qora chiziqli shaffof sxema qorong'i mavzuda ko'rinmay qolardi
  return <img src={`${imageUrl(image.file)}${tries ? `?n=${tries}` : ''}`} alt={alt} width={image.w} height={image.h} loading={lazy ? 'lazy' : undefined} decoding="async" draggable={false} onError={() => setFailed(true)} className={cn('block max-w-full rounded-lg border border-line bg-picture object-contain', className)} style={box} />;
}

export const shownWidth = ({ w, h }: Img, size: Size) => Math.max(44, Math.round(Math.min(w, (MAX_HEIGHT[size] * w) / h)));
/** O'zidan katta qilib cho'zilmaydi, eni joydan chiqmaydi */
const fit = (im: Img, size: Size): CSSProperties => ({ width: `min(100%, ${shownWidth(im, size)}px)`, height: 'auto' });

function Viewer({ image, alt, onClose }: { image: Img; alt: string; onClose: () => void }) {
  const [big, setBig] = useState(false);
  const ratio = image.w / image.h;
  // Kichik rasm ham oynani to'ldiradi, lekin xiralashib ketadigan darajada emas
  const width = `min(100%, ${image.w * 4}px, calc((100dvh - 230px) * ${ratio}))`;
  // Portal: kartochka ichida bosilgan joy kartani ag'darib yubormasin
  return createPortal(
    <span onClick={(e) => e.stopPropagation()}>
      <Dialog title={alt} onClose={onClose} className="w-[min(1100px,calc(100vw-16px))] max-w-none" actions={<><Button variant="outline" size="sm" onClick={() => setBig((v) => !v)}>{big ? 'Kichraytirish' : 'Kattalashtirish'}</Button><Button size="sm" onClick={onClose}>Yopish</Button></>}>
        <div tabIndex={big ? 0 : undefined} className="-mx-3 max-h-[calc(100dvh-220px)] overflow-auto overscroll-contain sm:mx-0">
          <Pic image={image} alt={alt} className={cn('max-w-none', !big && 'mx-auto')} style={{ width: big ? `calc(${width} * 2.5)` : width, height: 'auto' }} />
        </div>
      </Dialog>
    </span>, document.body);
}

interface PicturesProps { images?: Img[]; /** "Savol rasmi": bir nechta bo'lsa, raqami qo'shiladi */ alt: string; size?: Size; lazy?: boolean; className?: string }
const nameOf = (alt: string, i: number, total: number) => (total > 1 ? `${alt} ${i + 1}` : alt);

/** Savolning rasmlari. Bosilsa, kattalashtirilgan oynada ochiladi. Rasm bo'lmasa hech narsa chizmaydi. */
export function Pictures({ images, alt, size = 'question', lazy, className }: PicturesProps) {
  const [open, setOpen] = useState<number | null>(null);
  if (!images?.length) return null;
  return (
    <span className={cn('flex flex-wrap items-start gap-3', className)}>
      {images.map((im, i) => (
        <button key={`${im.file}-${i}`} type="button" title="Kattalashtirish" onClick={() => setOpen(i)} className="flex min-h-11 min-w-11 cursor-zoom-in items-center" style={fit(im, size)}>
          <Pic image={im} alt={nameOf(alt, i, images.length)} lazy={lazy} className="w-full" />
          <span className="sr-only">, kattalashtirish</span>
        </button>
      ))}
      {open !== null && <Viewer image={images[open]} alt={nameOf(alt, open, images.length)} onClose={() => setOpen(null)} />}
    </span>
  );
}

/** Variant: rasmi bo'lsa, matni yonida rasm va alohida kattalashtirish tugmasi. Variantni bosish uni tanlaydi. */
export function Choice({ text, images, lazy, ...option }: Omit<AnswerOptionProps, 'children'> & { text: string; images?: Img[]; lazy?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!images?.length) return <AnswerOption {...option}>{text}</AnswerOption>;
  const alt = `${option.letter} variant rasmi`;
  const beside = textBeside(text, images);
  return (
    <div className="relative flex">
      <AnswerOption {...option} className={cn(option.className, 'pr-14')}>
        {beside && <span className="mb-2 block">{beside}</span>}
        <span className="flex flex-wrap gap-2">
          {images.map((im, i) => <Pic key={`${im.file}-${i}`} image={im} alt={nameOf(alt, i, images.length)} lazy={lazy} style={fit(im, 'option')} />)}
        </span>
      </AnswerOption>
      <span className="absolute top-1 right-1 flex flex-col">
        {images.map((im, i) => (
          <button key={`${im.file}-${i}`} type="button" onClick={() => setOpen(i)} aria-label={`${nameOf(alt, i, images.length)}ni kattalashtirish`} title="Kattalashtirish" className="flex size-11 items-center justify-center rounded-xl text-link hover:bg-pen-soft"><ZoomIn className="size-5" aria-hidden="true" /></button>
        ))}
      </span>
      {open !== null && <Viewer image={images[open]} alt={nameOf(alt, open, images.length)} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Keyingi savolning rasmlari oldindan yuklab qo'yiladi */
export function usePreload(q?: { images?: Img[]; optionImages?: Img[][] }) {
  useEffect(() => {
    for (const { file } of [...(q?.images || []), ...(q?.optionImages || []).flat()]) new Image().src = imageUrl(file);
  }, [q]);
}
