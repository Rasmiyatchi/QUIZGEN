import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Check, Pencil, X } from 'lucide-react';
import { ApiError, useApi } from '../lib/api';
import type { Split } from '../lib/upload';
import { acceptText, countReasons, isMediaReason, mediaLines, reasonOf, type ReviewReason } from '../../shared/draft';
import { textBeside, type WithImages } from '../../shared/media';
import { cn } from '../lib/utils';
import { useMainButton } from '../tma/hooks';
import BackLink from '../components/BackLink';
import PageLoading from '../components/PageLoading';
import ReportedAnswers, { type Reported } from '../components/ReportedAnswers';
import ShareQuiz from '../components/ShareQuiz';
import TemporaryNote from '../components/TemporaryNote';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Marked } from '../components/ui/Marked';
import { Choice, Pictures } from '../components/ui/Picture';
import { Ticket } from '../components/ui/Ticket';

interface Item extends WithImages {
  id: string;
  question: string;
  options: string[];
  reviewReason: ReviewReason;
  sourceText?: string | null;
  /** Fayldagi o'rni, 1 dan */
  position: number;
  /** null — egasi hali belgilamagan */
  answer: number | null;
  /** Rasm yoki formula sabab to'xtagan savol: fayldagi javob */
  fileAnswer?: number;
  /** Egasi testdan olib tashlagan */
  removed?: boolean;
}
const waits = (q: Item) => q.answer === null && !q.removed;
interface Data {
  quiz: { id: string; title: string; slug: string; visibility: string; /** Vaqtincha saqlangan test shu paytda o'chadi, ms */ expires_at?: number };
  total: number;
  items: Item[];
  /** Yechganlar "Javob xato" degan savollar */
  reported: Reported[];
}

const SEPARATOR = /^\s*(\+{3,}|={3,})\s*$/;
const MARK = /^\s*[#*]|\(\+\)\s*$/;

function reasonText(q: Item): string {
  const { reviewReason, sourceText, fileAnswer } = q;
  if (isMediaReason(reviewReason)) return `${reasonOf(q)}${fileAnswer === undefined ? ". To'g'ri javob ham aniq emas" : ''}`;
  const lines = (sourceText || '').split('\n');
  const hemis = lines.some((l) => SEPARATOR.test(l));
  if (reviewReason === 'multiple') return hemis ? `${lines.filter((l) => /^\s*#/.test(l)).length || 'Bir nechta'} ta variant # bilan belgilangan`.replace('nechta ta', 'nechta') : "Bir nechta variant to'g'ri deb belgilangan";
  return hemis ? 'Hech bir variant # bilan belgilanmagan' : "Faylda to'g'ri javob ko'rsatilmagan";
}

/** /review/:quizId — fayldan o'qilgan savollar xaritasi va javobi noaniqlarini belgilash. Har bir javob darhol saqlanadi. */
export default function Review() {
  const { quizId = '' } = useParams();
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const split: Split | undefined = useLocation().state?.split;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [at, setAt] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api('GET', `/api/quizzes/${quizId}/review`);
      const item = (q: any, state: Partial<Item>): Item => ({ ...q, answer: null, fileAnswer: q.correctAnswer, ...state });
      const items = [
        ...d.questions.map((q: any) => item(q, {})),
        ...d.answered.map((q: any) => item(q, { answer: q.correctAnswer })),
        ...(d.removed || []).map((q: any) => item(q, { removed: true })),
      ].sort((a, b) => a.position - b.position);
      setData({ quiz: d.quiz, total: d.totalInFile, items, reported: d.reported || [] });
      setAt(Math.max(0, items.findIndex(waits)));
    } catch (e) {
      setError(e as ApiError);
    }
  }, [api, quizId]);
  useEffect(() => { load(); }, [load]);

  const left = data?.items.filter(waits).length ?? 0;
  const removed = data?.items.filter((q) => q.removed).length ?? 0;
  const ready = data ? data.total - left - removed : 0;
  const startText = left ? `Hozircha ${ready} tasi bilan boshlash` : 'Testni boshlash';
  const native = useMainButton(ready > 0 ? { text: startText, onClick: () => navigate(`/quiz/${quizId}`) } : null);

  // Raqamlar ko'p bo'lsa ro'yxat o'zi aylanadi: tanlangani doim ko'rinib tursin (sahifa siljimaydi)
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = chips.current;
    const chip = box?.children[at] as HTMLElement | undefined;
    if (box && chip) box.scrollTop += chip.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.clientHeight - chip.offsetHeight) / 2;
  }, [at, data !== null]);

  if (error) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        {error.offline
          ? <EmptyState title={error.message} action={<Button onClick={load}>Qayta urinish</Button>} />
          : <EmptyState title={error.status === 404 ? 'Bu test topilmadi.' : error.message} action={<Button to="/">Daftarimga qaytish</Button>}>{error.status === 403 && 'Javoblarni faqat testni yuklagan odam belgilaydi.'}</EmptyState>}
      </div>
    );
  }
  if (!data) return <PageLoading />;

  const { quiz, total, items, reported } = data;
  const active = items[at];

  // Ekranda darhol o'zgaradi, saqlanmasa eski holatiga qaytadi
  const change = async (item: Item, next: Partial<Item>, path: string, body: object) => {
    const put = (q: Item) => setData((d) => d && { ...d, items: d.items.map((x) => (x.id === q.id ? q : x)) });
    put({ ...item, ...next });
    try {
      await api('PATCH', `/api/quizzes/${quiz.id}/questions/${item.id}/${path}`, body);
    } catch (e: any) {
      put(item);
      toast.error(e.offline ? 'Internet uzildi, javob saqlanmadi. Yana bir marta bosing.' : e.message);
    }
  };
  const mark = (item: Item, answer: number) => { if (item.answer !== answer) change(item, { answer, removed: false }, 'answer', { correctAnswer: answer }); };
  const remove = (item: Item, off: boolean) => change(item, { answer: null, removed: off }, 'removed', { removed: off });
  const nextOpen = items.map((_, i) => (at + 1 + i) % items.length).find((i) => i !== at && waits(items[i]));
  const open = countReasons(items.filter(waits).map((q) => ({ ...q, needsReview: true })));
  const media = mediaLines(open);

  return (
    <div className="pb-14 tma:pb-[calc(32px+var(--safe-bottom))]">
      <header className="border-b border-line bg-paper pt-safe tma:border-0 tma:bg-transparent tma:pt-0">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-[clamp(16px,3vw,40px)] py-3.5">
          <BackLink to="/">Daftarim</BackLink>
          <span className="min-w-0 flex-1 truncate text-right font-semibold sm:text-center tma:text-left tma:text-ink-3" title={quiz.title}>{quiz.title}</span>
          {ready > 0 && !native && (
            <Button to={`/quiz/${quiz.id}`} variant={left ? 'outline' : 'primary'} size="sm" className={cn('min-h-12 rounded-xl px-5.5', left > 0 && 'border-ink')}>
              {startText}
            </Button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-[1320px] px-[clamp(16px,3vw,40px)] pt-10 tma:pt-1">
        <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-5.5">
          <div className="max-w-[600px] flex-[1_1_300px]">
            <h1 className="text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em] text-balance">
              {total} savol topildi, <Marked>{left ? `${left} tasi` : ready ? 'hammasi' : 'hech biri'}</Marked> {left ? 'sizni kutyapti' : ready ? 'tayyor' : 'testda qolmadi'}
            </h1>
            <p className="mt-3.5 text-lg text-ink-2">
              {media.length ? [...media, open.answer > 0 && `${open.answer} ta savolda to'g'ri javob aniq emas, uni belgilang.`].filter(Boolean).join(' ')
                : left ? "Bu savollarda faylning o'zida to'g'ri javob aniq emas. Bir marta belgilang, butun guruh to'g'ri variantni yodlaydi."
                : removed ? `Tekshirib bo'ldingiz. ${removed} ta savol testdan olib tashlandi, pastda qaytarsa bo'ladi.`
                : reported.length ? `Yechganlar ${reported.length} ta savolda javobni xato dedi. Javob o'zi o'zgarmaydi, pastda ko'rib chiqing.`
                : items.length ? "Siz belgilagan javoblar saqlandi. Xato bosgan bo'lsangiz, pastda o'zgartirsa bo'ladi."
                : "Har bir savolda to'g'ri javob belgilangan ekan. Boshlasangiz bo'ladi."}
            </p>
          </div>
          <Map total={total} items={items} />
        </div>

        {quiz.expires_at && <TemporaryNote expiresAt={quiz.expires_at} className="mt-8" />}
        {split && (
          <nav aria-label="Faylning qismlari" className="mt-8 rounded-card border border-line bg-paper p-5">
            <p className="text-ink-2">{split.text}</p>
            <div className="mt-3.5 flex flex-wrap gap-2">
              {split.parts.map((p) => (
                <Link key={p.id} to={`/review/${p.id}`} replace state={{ split }} aria-current={p.id === quiz.id ? 'page' : undefined} className={cn('flex min-h-11.5 items-center rounded-xl border-[1.5px] px-4.5 font-bold', p.id === quiz.id ? 'border-block bg-block text-on-block' : 'border-line bg-paper')}>
                  {p.label}{p.review_count > 0 && p.id !== quiz.id && `, ${p.review_count} tasi tekshirilmagan`}
                </Link>
              ))}
            </div>
          </nav>
        )}

        {reported.length > 0 && (
          <ReportedAnswers quizId={quiz.id} list={reported} onDecided={(id, answer) => setData((d) => d && { ...d, items: d.items.map((x) => (x.id === id && x.answer !== null ? { ...x, answer } : x)) })} />
        )}

        {active && (
          <div className="mt-9 flex flex-wrap items-stretch gap-7">
            <section aria-label="Fayldagi matn" className="flex min-w-0 flex-[1_1_290px] flex-col self-stretch rounded-md border border-line bg-paper shadow-[0_18px_40px_-24px_rgb(20_33_61/0.35)] lg:flex-[1_1_400px]">
              <div className="flex justify-between gap-3 border-b border-line px-6.5 py-3.5 text-[15px] font-semibold text-ink-3">
                <span>Faylda shunday yozilgan</span><span className="font-mono font-medium">{active.position} / {total}</span>
              </div>
              <div className="mx-6.5 grow border-l-[1.5px] border-red-line/45 py-6 pl-5 font-mono text-[15px] leading-[1.95] break-words text-ink-2">
                <Source text={active.sourceText || [active.question, ...active.options].join('\n')} />
              </div>
            </section>

            <section aria-label="Savolni tuzatish" className="flex min-w-0 flex-[1.35_1_290px] flex-col gap-4 lg:flex-[1.35_1_440px]">
              <div ref={chips} className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-0.5">
                {items.map((q, i) => (
                  <button
                    key={q.id}
                    type="button"
                    aria-pressed={i === at}
                    onClick={() => setAt(i)}
                    className={cn('min-h-11.5 rounded-xl border-[1.5px] px-4.5 font-bold', i === at ? 'border-block bg-block text-on-block' : q.removed ? 'border-line bg-desk text-ink-3' : q.answer !== null ? 'border-green-line/60 bg-green-soft text-green' : 'border-line bg-paper')}
                  >
                    {q.position}-savol{q.answer !== null && <><Check className="ml-1.5 inline size-4" strokeWidth={3} aria-hidden="true" /><span className="sr-only">, belgilangan</span></>}
                    {q.removed && <><X className="ml-1.5 inline size-4" strokeWidth={3} aria-hidden="true" /><span className="sr-only">, olib tashlangan</span></>}
                  </button>
                ))}
              </div>
              <Ticket tone="soft" className="grow" title={<span className="flex items-center gap-3 text-base font-bold"><Pencil className="size-5 shrink-0" strokeWidth={2.3} aria-hidden="true" />{reasonText(active)}</span>}>
                <h2 className="text-[clamp(21px,2vw,26px)] leading-[1.3] font-bold tracking-[-0.01em] text-balance break-words whitespace-pre-wrap">{textBeside(active.question, active.images)}</h2>
                <Pictures key={active.id} images={active.images} alt="Savol rasmi" className="mt-4" />
                <div className="mt-5.5 flex flex-col gap-2.5">
                  {active.options.map((o, k) => (
                    <Choice key={`${active.id}-${k}`} text={o} images={active.optionImages?.[k]} letter={String.fromCharCode(65 + k)} state={(active.answer ?? active.fileAnswer) === k ? 'correct' : 'idle'} pressed={active.answer === k} onSelect={active.removed ? undefined : () => mark(active, k)} className={cn('min-h-14.5 rounded-[14px]', active.removed && 'opacity-60')} />
                  ))}
                </div>
                {isMediaReason(active.reviewReason) && (
                  <div className="mt-5.5 flex flex-wrap gap-2.5">
                    {waits(active) && active.fileAnswer !== undefined && <Button size="sm" className="min-h-12 rounded-xl px-5" onClick={() => mark(active, active.fileAnswer!)}>{acceptText(active)}</Button>}
                    <Button variant="outline" size="sm" className="min-h-12 rounded-xl px-5" onClick={() => remove(active, !active.removed)}>{active.removed ? 'Testga qaytarish' : 'Testdan olib tashlash'}</Button>
                  </div>
                )}
                <div className="mt-5.5 flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
                  <span aria-live="polite" className="text-ink-2">{active.removed ? 'Bu savol testda yo\'q.'
                    : active.answer !== null ? "Belgilandi. O'zgartirish uchun boshqasini bosing."
                    : !isMediaReason(active.reviewReason) ? "To'g'ri variantni bosing."
                    : active.fileAnswer === undefined ? `${acceptText(active)} bo'lsa, to'g'ri variantni bosing.` : 'Yashil variant faylda belgilangan.'}</span>
                  {nextOpen !== undefined && <Button variant="outline" size="sm" className="min-h-12 rounded-xl border-pen px-5 text-link" onClick={() => setAt(nextOpen)}>{media.length ? 'Keyingi savol' : 'Keyingi noaniq savol'}</Button>}
                </div>
              </Ticket>
            </section>
          </div>
        )}

        {left === 0 && ready > 0 && <div className="mt-9"><ShareQuiz quiz={quiz} onChange={(visibility, place) => setData((d) => d && { ...d, quiz: { ...d.quiz, visibility, place } })} /></div>}
      </div>
    </div>
  );
}

/** Har savolga bitta katak: ko'k — tayyor, sariq — sizni kutyapti, yashil — siz belgiladingiz, bo'sh — olib tashlangan. */
function Map({ total, items }: { total: number; items: Item[] }) {
  const byPosition = new globalThis.Map(items.map((q) => [q.position, q]));
  const waiting = items.filter(waits).length;
  return (
    <div className="max-w-[620px] flex-[1_1_300px]">
      <div role="img" aria-label={`${total} ta savol xaritasi, ${waiting ? `${waiting} tasi sizni kutmoqda` : 'hammasi tayyor'}`} className="flex flex-wrap gap-[3px]">
        {Array.from({ length: total }, (_, i) => {
          const q = byPosition.get(i + 1);
          return <span key={i} className={cn('size-2.5 rounded-[2.5px]', !q ? 'bg-pen/45' : q.removed ? 'border border-line' : q.answer === null ? 'relative bg-marker ring-2 ring-ink' : 'bg-green-solid')} />;
        })}
      </div>
    </div>
  );
}

function Source({ text }: { text: string }) {
  const lines = text.split('\n').filter((l) => l.trim());
  const first = lines.findIndex((l) => !SEPARATOR.test(l));
  return (
    <>
      {lines.map((line, i) => (
        <div key={i} className={cn(SEPARATOR.test(line) ? 'text-ink-3' : i === first ? 'font-bold text-ink' : MARK.test(line) && 'w-fit max-w-full bg-marker/60 px-0.5 font-bold text-ink')}>{line}</div>
      ))}
    </>
  );
}
