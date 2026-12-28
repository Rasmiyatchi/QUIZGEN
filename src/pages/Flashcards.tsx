import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, RefreshCw } from 'lucide-react';
import { ApiError, useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { useHaptic, useMainButton, useNoVerticalSwipes, useSecondaryButton } from '../tma/hooks';
import { isTma } from '../tma/sdk';
import PageLoading from '../components/PageLoading';
import { AnswerNote } from '../components/QuestionHelp';
import Paywall from '../components/Paywall';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Segments } from '../components/ui/Segments';
import { Pictures } from '../components/ui/Picture';
import { textBeside, type WithImages } from '../../shared/media';

type Grade = 'again' | 'hard' | 'good' | 'easy';
interface Card extends WithImages { id: string; question: string; options: string[]; correctAnswer: number; explanation?: string; box: number; isNew: boolean }
interface Stats { total: number; due: number; fresh: number; learned: number; nextDueAt: number | null }
interface Session { title: string; cards: Card[]; stats: Stats }

const GRADES: { id: Grade; label: string }[] = [
  { id: 'again', label: "Yana ko'rsat" }, { id: 'hard', label: 'Qiyin' }, { id: 'good', label: 'Bilaman' }, { id: 'easy', label: 'Oson' },
];

// Serverdagi jadval bilan bir xil (services/flashcards.ts). Faqat tugmadagi muddat uchun, hisobni server yuritadi.
const MIN = 60_000, DAY = 24 * 60 * MIN;
const BOX_MS = [10 * MIN, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
const waitOf = (box: number, grade: Grade) => {
  const next = grade === 'again' ? 0 : Math.min(5, box + { hard: 0, good: 1, easy: 2 }[grade]);
  return grade === 'hard' ? Math.max(5 * MIN, BOX_MS[next] / 2) : BOX_MS[next];
};
const span = (ms: number) => (ms < 60 * MIN ? `${Math.max(1, Math.round(ms / MIN))} daqiqa` : ms < DAY ? `${Math.round(ms / (60 * MIN))} soat` : `${Math.round(ms / DAY)} kun`);

function Face({ back, label, aside, hidden, children, ref }: { back?: boolean; label: string; aside: string; hidden: boolean; children: ReactNode; ref: Ref<HTMLDivElement> }) {
  return (
    <div inert={hidden} className={cn('ticket-shadow flex min-w-0 flex-col backface-hidden [grid-area:1/1]', back && 'rotate-y-180')}>
      <div className="ticket flex grow flex-col">
        <div className="flex h-(--notch-y) items-center justify-between gap-3 border-b-2 border-dashed border-line px-6 font-mono sm:px-8">
          <span className="font-bold text-link">{label}</span><span className="text-ink-3">{aside}</span>
        </div>
        <div ref={ref} tabIndex={-1} className="flex grow flex-col items-center justify-center gap-3 px-6 py-8 text-center outline-none sm:px-12">{children}</div>
      </div>
    </div>
  );
}

const big = (text: string) => cn('max-w-full font-extrabold text-pretty break-words', text.length > 160 ? 'text-xl leading-snug' : 'text-[clamp(24px,3.4vw,34px)] leading-[1.25]');

/** /flashcards/:quizId — savolni eslab, javobni ochib tekshirish. Qachon qaytishini odamning bahosi belgilaydi. */
export default function Flashcards() {
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const toast = useToast();
  const haptic = useHaptic();
  const tma = isTma();
  const [data, setData] = useState<Session | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  /** Shu kartochkaning javobi ochilganmi: izoh shundan keyin so'raladi */
  const [opened, setOpened] = useState(false);
  const [offline, setOffline] = useState(false);
  const [front, back] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  /** Yuborilmagan baholar. Keyingi kartochka javobni kutib o'tirmaydi. */
  const queue = useRef<{ questionId: string; grade: Grade }[]>([]);
  const sending = useRef<Promise<void> | null>(null);
  const url = `/api/quizzes/${quizId}/flashcards`;

  const load = useCallback(async () => {
    setError(null);
    setData(null);
    setAt(0);
    setFlipped(false);
    setOpened(false);
    try { setData(await api('GET', `${url}/session`)); } catch (e) { setError(e as ApiError); }
  }, [api, url]);
  useEffect(() => { load(); }, [load]);

  const flush = useCallback(() => {
    sending.current ??= (async () => {
      while (queue.current.length) {
        try {
          await api('POST', `${url}/review`, queue.current[0]);
        } catch (e: any) {
          if (e.offline) return setOffline(true);
          toast.error(e.message);
        }
        queue.current.shift();
      }
      setOffline(false);
    })().finally(() => { sending.current = null; });
    return sending.current;
  }, [api, url]);

  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(flush, 4000);
    window.addEventListener('online', flush);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => { window.clearInterval(id); window.removeEventListener('online', flush); window.removeEventListener('beforeunload', warn); };
  }, [offline, flush]);

  const cards = data?.cards ?? [];
  const card: Card | undefined = cards[at];
  const done = cards.length > 0 && at >= cards.length;

  // Tugagach, qolgani va keyingi muddat serverdan qayta olinadi
  useEffect(() => {
    if (!done || offline) return;
    flush()?.then(() => api('GET', `${url}/session?limit=1`)).then((d) => setData((s) => s && { ...s, stats: d.stats })).catch(() => {});
  }, [done, offline]);

  const flip = () => {
    if (!card) return;
    const next = !flipped;
    setFlipped(next);
    if (next) setOpened(true);
    window.requestAnimationFrame(() => (next ? back : front).current?.focus({ preventScroll: true }));
  };
  const grade = (g: Grade) => {
    // Mini App'da baho tugmalari doim ko'rinib turadi: bilgan odam javobni ochmasa ham bo'ladi
    if (!card || !(flipped || tma)) return;
    queue.current.push({ questionId: card.id, grade: g });
    flush();
    haptic.impact(g === 'again' ? 'light' : 'medium');
    setFlipped(false);
    setOpened(false);
    setAt(at + 1);
    window.scrollTo(0, 0);
    window.requestAnimationFrame(() => front.current?.focus({ preventScroll: true }));
  };

  useNoVerticalSwipes();
  useMainButton(card ? { text: 'Bilaman', onClick: () => grade('good') } : null);
  const native = useSecondaryButton(card ? { text: "Yana ko'rsat", danger: true, onClick: () => grade('again') } : null);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const el = e.target as HTMLElement;
    if (el.closest?.('input, textarea, select, [contenteditable], dialog')) return;
    if (e.code === 'Space' && !el.closest?.('button, a')) { e.preventDefault(); flip(); }
    else if (/^[1-4]$/.test(e.key)) grade(GRADES[Number(e.key) - 1].id);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const leave = () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/library'));

  const body = () => {
    if (error?.paywall) {
      return (
        <Paywall feature="flashcards" title="Kartochkalar bilan yodlash" back={{ to: `/quiz/${quizId}`, label: "Testni oddiy yo'l bilan yechish" }}>
          Savolni ko'rib javobni eslaysiz, keyin ochib tekshirasiz. Qiynalgan savolingiz tezroq, bilganingiz kechroq qaytadi.
        </Paywall>
      );
    }
    if (error) {
      return (
        <div className="mx-auto w-full max-w-[640px] px-4 py-16">
          {error.offline || error.status >= 500
            ? <EmptyState title={error.message} action={<Button onClick={load}>Qayta urinish</Button>} />
            : <EmptyState title={error.status === 403 ? 'Bu test yopiq.' : 'Bunday test topilmadi.'} action={<Button to="/library">Kutubxonani ochish</Button>} />}
        </div>
      );
    }
    if (!data) return <PageLoading />;

    const { stats } = data;
    if (!card) {
      const more = stats.due + stats.fresh;
      const next = stats.nextDueAt && `Keyingisi ${span(Math.max(0, stats.nextDueAt - Date.now()))}dan keyin qaytadi.`;
      return (
        <div className="mx-auto w-full max-w-[640px] px-4 py-[clamp(28px,10vh,110px)]">
          {!stats.total
            ? <EmptyState title="Bu testda hali tayyor savol yo'q." action={!tma && <Button onClick={leave}>Orqaga</Button>} />
            : (
              <EmptyState
                title={done ? `${cards.length} ta kartochka ko'rildi.` : "Hozir takrorlanadigan kartochka yo'q."}
                action={more > 0 && !offline ? <Button onClick={load}>Yana kartochka olish</Button> : <Button to={`/quiz/${quizId}`}>Testni yechish</Button>}
              >
                {stats.learned > 0 && `${stats.total} tadan ${stats.learned} tasi yodlandi. `}{more > 0 ? `Yana ${more} tasi kutib turibdi.` : next}
              </EmptyState>
            )}
        </div>
      );
    }

    const images = card.optionImages?.[card.correctAnswer];
    const answer = textBeside(card.options[card.correctAnswer] ?? '', images);
    const question = textBeside(card.question, card.images);
    return (
      <div className="mx-auto flex w-full max-w-[820px] grow flex-col pt-5 sm:justify-center sm:px-6 sm:py-8">
        <div className="px-4 sm:px-0">
          <p className="mb-3 flex justify-between gap-4 text-ink-2"><span className="truncate" title={data.title}>{data.title}</span>{tma && <span className="shrink-0 font-mono font-bold text-ink">{at + 1} / {cards.length}</span>}</p>
          <Segments at={at} total={cards.length} label="Ko'rilgan kartochkalar" />
        </div>

        <div className="mt-5 flex grow px-4 perspective-[1600px] sm:min-h-[430px] sm:grow-0 sm:px-0" onClick={(e) => { if (!window.getSelection()?.toString() && !(e.target as HTMLElement).closest('button, a')) flip(); }}>
          {/* key: yangi kartochka aylanib emas, darhol savol tomoni bilan chiqadi (javobi ko'rinib qolmaydi) */}
          <div key={at} className={cn('grid grow cursor-pointer transition-transform duration-500 transform-style-3d', flipped && 'rotate-y-180')}>
            <Face ref={front} hidden={flipped} label={`Kartochka ${at + 1}`} aside={card.isNew ? 'yangi' : 'takror'}>
              <p className="text-ink-3">Savol</p>
              <h1 className={big(question)}>{question || <span className="sr-only">Savol rasmda</span>}</h1>
              <Pictures images={card.images} alt="Savol rasmi" size="option" className="justify-center" />
              {tma && <button type="button" onClick={flip} className="mt-auto flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-pen/50 px-3 font-semibold text-ink-2"><RefreshCw className="size-4.5 shrink-0" aria-hidden="true" />Javobni ko'rish uchun aylantiring</button>}
            </Face>
            <Face ref={back} back hidden={!flipped} label={`Kartochka ${at + 1}`} aside="javob">
              <p className="line-clamp-3 text-ink-3">{question}</p>
              {(answer || !images) && <p className={cn(big(answer), 'text-green')}>{answer}</p>}
              <Pictures images={images} alt="Javob rasmi" size="option" className="justify-center" />
              {card.explanation && <p className="max-w-[56ch] text-ink-2">{card.explanation}</p>}
              {opened && <AnswerNote q={card} className="w-full max-w-[56ch]" />}
            </Face>
          </div>
        </div>

        {tma ? (
          <div className="px-4 pt-4 pb-[calc(16px+var(--safe-bottom))] sm:px-0">{!native && <Button variant="outline" className="w-full border-red-line text-red" onClick={() => grade('again')}>Yana ko'rsat</Button>}</div>
        ) : (
        <div className="sticky bottom-0 z-10 mt-5 border-t border-line bg-paper pb-safe sm:static sm:border-0 sm:bg-transparent">
          <div className="grid min-h-15 grid-cols-2 gap-2.5 p-4 sm:grid-cols-4 sm:px-0 sm:py-0">
            {!flipped
              ? <Button size="lg" className="col-span-full" onClick={flip}>Javobni ko'rish</Button>
              : GRADES.map(({ id, label }) => (
                <Button key={id} size="lg" variant={id === 'good' ? 'primary' : 'outline'} className={cn('flex-col gap-0 px-3', id === 'again' && 'border-red-line text-red hover:border-red')} onClick={() => grade(id)}>
                  {label}<span className="text-sm font-semibold">{span(waitOf(card.box, id))}</span>
                </Button>
              ))}
          </div>
          <p className="mt-4 hidden text-center text-[15px] text-ink-3 sm:block pointer-coarse:hidden">Aylantirish: <kbd className="font-mono font-bold">Space</kbd>, baholash: <kbd className="font-mono font-bold">1 2 3 4</kbd></p>
        </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-app flex-col bg-desk bg-grid-paper tma:min-h-[calc(var(--tg-viewport-stable-height,100dvh)-var(--safe-top))]">
      <header className="border-b border-line bg-paper pt-safe tma:hidden">
        <div className="grid min-h-16 grid-cols-[1fr_auto_1fr] items-center gap-3 px-[clamp(16px,3vw,44px)]">
          <button type="button" onClick={leave} className="flex min-h-11 items-center gap-2 justify-self-start font-bold text-link"><ChevronLeft className="size-5" strokeWidth={2.4} aria-hidden="true" />Orqaga</button>
          <span className="text-lg font-extrabold">Kartochkalar</span>
          {card && <span className="justify-self-end font-mono font-bold whitespace-nowrap">{at + 1} / {cards.length}</span>}
        </div>
      </header>
      {offline && <p role="status" className="border-b border-marker bg-marker-soft px-[clamp(16px,3vw,44px)] py-3 font-semibold">Internet uzildi. Sahifani yopmang, ulanishi bilan baholaringizni yuboramiz.</p>}
      <div className="flex grow flex-col">{body()}</div>
    </div>
  );
}
