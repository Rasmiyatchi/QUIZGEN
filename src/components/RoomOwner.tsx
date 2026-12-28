import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, FileSpreadsheet, ListPlus, Loader2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { downloadFile } from '../lib/download';
import { som, usePlanData } from '../lib/plans';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';
import RoomInvite from './RoomInvite';
import { useToast } from './Toast';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { field } from './ui/field';
import { Pictures } from './ui/Picture';
import { textBeside, type Img, type WithImages } from '../../shared/media';
import { DAY_MS, dayStart, momentText, tashkentDay, tashkentTime } from '../../shared/tashkent';

interface OwnRoom { id: string; people: number; closesAt: number | null; closed: boolean }

// ---------- Muddat ----------

const HOUR = 3_600_000;
const SOON: [string, number][] = [['1 soat', HOUR], ['1 kun', DAY_MS], ['3 kun', 3 * DAY_MS], ['1 hafta', 7 * DAY_MS]];

/** Muddat satri va uni o'zgartirish. Faqat xonani ochgan odamda */
export function RoomDeadline<R extends OwnRoom>({ room, onChange }: { room: R; onChange: (room: R) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>{room.closed ? 'Xonani qayta ochish' : room.closesAt ? "Muddatni o'zgartirish" : "Muddat qo'yish"}</Button>
      {open && <DeadlineDialog room={room} onClose={() => setOpen(false)} onSaved={(r) => { setOpen(false); onChange(r); }} />}
    </>
  );
}

function DeadlineDialog<R extends OwnRoom>({ room, onClose, onSaved }: { room: R; onClose: () => void; onSaved: (room: R) => void }) {
  const api = useApi();
  const initial = room.closesAt && !room.closed ? room.closesAt : Date.now() + DAY_MS;
  const [day, setDay] = useState(tashkentDay(initial));
  const [time, setTime] = useState(tashkentTime(initial));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'now' | 'none' | null>(null);
  useEffect(() => setError(''), [day, time]);
  const set = (ms: number) => { setDay(tashkentDay(ms)); setTime(tashkentTime(ms)); };

  const send = async (what: 'save' | 'now' | 'none') => {
    const at = day && time ? dayStart(day) + Number(time.slice(0, 2)) * HOUR + Number(time.slice(3, 5)) * 60_000 : NaN;
    if (what === 'save' && !(at > Date.now())) return setError('Hozirgi vaqtdan keyingi kun va soatni tanlang.');
    setBusy(what);
    try {
      onSaved((await api('PUT', `/api/rooms/${room.id}/deadline`, { closesAt: what === 'save' ? at : what === 'now' ? 'now' : null })).room);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); send('save'); };
  return (
    <Dialog title={room.closed ? 'Xonani qayta ochish' : 'Xona muddati'} onClose={busy ? undefined : onClose} className="w-[min(500px,calc(100vw-32px))]">
      <form noValidate onSubmit={submit}>
        <p>Shu vaqtdan keyin tugagan imtihon reytingga kirmaydi, guruhdagi xabarga «Yopilgan» deb yoziladi.{room.closed && ' Yangi muddatgacha tugagan imtihonlar, kechikkanlari ham, reytingga kiradi.'}</p>
        <div role="group" aria-label="Tayyor muddatlar" className="mt-4 flex flex-wrap gap-2">
          {SOON.map(([text, ms]) => <button key={text} type="button" onClick={() => set(Date.now() + ms)} className="min-h-11 rounded-xl border-[1.5px] border-line bg-paper px-4 font-bold text-ink hover:border-ink/40">{text}</button>)}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <label className="min-w-40 flex-[1.4] font-semibold text-ink">Kun
            <input type="date" value={day} min={tashkentDay()} max={tashkentDay(Date.now() + 365 * DAY_MS)} onChange={(e) => setDay(e.target.value)} className={cn(field, 'mt-1.5 min-h-12')} />
          </label>
          <label className="min-w-28 flex-1 font-semibold text-ink">Soat
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cn(field, 'mt-1.5 min-h-12')} />
          </label>
        </div>
        <p className="mt-2 text-[15px]">Toshkent vaqti bilan.</p>
        <p role="alert" className={cn('font-semibold text-red', error && 'mt-3')}>{error}</p>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          {room.closesAt && <Button variant="quiet" size="sm" className="-ml-2 sm:mr-auto" loading={busy === 'none'} disabled={busy !== null} onClick={() => send('none')}>{room.closed ? 'Muddatsiz ochish' : 'Muddatni olib tashlash'}</Button>}
          {!room.closed && <Button variant="outline" size="sm" loading={busy === 'now'} disabled={busy !== null} onClick={() => send('now')}>Hozir yopish</Button>}
          <Button type="submit" size="sm" loading={busy === 'save'} disabled={busy !== null}>Saqlash</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- Tahlil ----------

interface Hard extends WithImages {
  no: number;
  question: string;
  options: string[];
  correctAnswer: number;
  asked: number;
  wrong: number;
  blank: number;
  percent: number;
  trap: { option: number; people: number };
}
/** GET /api/rooms/:id/analysis */
interface Analysis {
  people: number;
  solved: number;
  average: number | null;
  unfinished: { name: string; startedAt: number; answered: number; total: number }[];
  late: { name: string; percentage: number; finishedAt: number }[];
  notStarted: number;
  questions: Hard[];
  /** Savollar nega ko'rsatilmagani */
  hidden?: 'closed' | 'running' | 'few';
  needed?: number;
}

/** Xonani ochgan odamga: o'rtacha natija, eng qiyin savollar, tugatmaganlar, Excel va yangi test */
export function RoomAnalysis({ room }: { room: OwnRoom }) {
  const api = useApi();
  const toast = useToast();
  const { authFetch } = useAuth();
  const [data, setData] = useState<Analysis | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<'excel' | 'quiz' | null>(null);
  const [made, setMade] = useState<{ id: string; title: string; total: number } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData((await api('GET', `/api/rooms/${room.id}/analysis`)).analysis); } catch (e) { setError(e as ApiError); }
  }, [api, room.id]);
  // Muddat o'zgarsa, kechikkanlar reytingga o'tgan bo'lishi mumkin
  useEffect(() => { load(); }, [load, room.people, room.closesAt]);

  const excel = async () => {
    setBusy('excel');
    const url = `/api/rooms/${room.id}/results.xlsx`;
    try {
      if (isTma()) {
        await api('POST', url);
        toast.success('Excel fayl bot bilan chatingizga yuborildi.');
      } else {
        const r = await downloadFile(authFetch, url, 'natijalar.xlsx');
        if (!r.ok) toast.error(r.message || "Fayl yuklanmadi. Qayta urinib ko'ring.");
      }
    } catch (e: any) { toast.error(e.message); }
    setBusy(null);
  };
  const newQuiz = async () => {
    setBusy('quiz');
    try { setMade((await api('POST', `/api/rooms/${room.id}/hardest-quiz`)).quiz); } catch (e: any) { toast.error(e.message); }
    setBusy(null);
  };

  return (
    <section aria-labelledby="tahlil" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h2 id="tahlil" className="text-[clamp(26px,3vw,36px)] leading-tight font-extrabold tracking-[-0.02em]">Tahlil</h2>
          <p className="text-ink-2">Faqat sizga ko'rinadi: xonani siz ochgansiz.</p>
        </div>
        {data && data.people > 0 && !error && (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" size="sm" loading={busy === 'excel'} disabled={busy !== null} onClick={excel}>{busy !== 'excel' && <FileSpreadsheet className="size-5 shrink-0" aria-hidden="true" />}Excel qilib olish</Button>
            {data.questions.length > 0 && <Button variant="outline" size="sm" loading={busy === 'quiz'} disabled={busy !== null} onClick={newQuiz}>{busy !== 'quiz' && <ListPlus className="size-5 shrink-0" aria-hidden="true" />}Xatolardan yangi test</Button>}
          </div>
        )}
      </div>
      {error ? (error.paywall ? <Locked error={error} /> : <EmptyState className="mt-5" title={error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />)
        : !data ? <p role="status" className="mt-6 flex items-center gap-2.5 text-ink-2"><Loader2 className="size-5 animate-spin" aria-hidden="true" />Tahlil tuzilmoqda</p>
        : <Report data={data} />}
      {made && (
        <Dialog
          title="Yangi test tayyor"
          onClose={() => setMade(null)}
          className="w-[min(500px,calc(100vw-32px))]"
          actions={<><Button variant="outline" size="sm" to="/library?tab=mine">Testlarim</Button><RoomInvite quiz={{ id: made.id, visibility: 'unlisted', total_questions: made.total }} /><Button size="sm" to={`/quiz/${made.id}`}>Yechib ko'rish</Button></>}
        >
          <p className="font-semibold break-words text-ink">{made.title}</p>
          <p className="mt-1">Test hisobingizda saqlandi. Uni havolasi bor odam ochadi, kutubxonada ko'rinmaydi.</p>
        </Dialog>
      )}
    </section>
  );
}

function Locked({ error }: { error: ApiError }) {
  const { plans } = usePlanData();
  const plan = plans.find((p) => p.id === error.data.requiredPlan);
  return (
    <div className="mt-5 rounded-[22px] bg-block px-[clamp(22px,4vw,40px)] py-8 text-on-block">
      <p className="text-[22px] leading-snug font-extrabold text-balance">Eng qiyin savollar, tugatmaganlar va Excel jadval</p>
      <p className="mt-2 max-w-[620px] text-lg text-on-block-2">{error.message}{plan && ` ${plan.durationDays} kun, ${som(plan.price)}.`} Reyting va muddat bepul qoladi.</p>
      <Link to="/pricing" className="mt-5 inline-flex min-h-13 items-center rounded-btn bg-marker px-6 text-[17px] font-bold text-on-marker hover:bg-marker/90 focus-visible:outline-on-block">Tariflarni ko'rish</Link>
    </div>
  );
}

const card = 'rounded-[22px] border border-line bg-paper px-5 py-5 sm:px-7';
const WHY = {
  closed: "Test yopilgan yoki o'chirilgan, savollari ko'rsatilmaydi.",
  running: 'Shu testdan boshlagan imtihoningiz bor. Yakunlasangiz, eng qiyin savollar shu yerda chiqadi.',
};

/** Shuncha savol darhol ko'rinadi, qolgani tugma bilan: telefonda "Kim tugatmagan" juda pastga tushib ketmasin */
const TOP = 5;

function Report({ data }: { data: Analysis }) {
  const { questions, unfinished, late, notStarted } = data;
  const [all, setAll] = useState(false);
  const more = questions.length - TOP;
  if (!data.people) return <p className={cn(card, 'mt-5 text-ink-2')}>Xonaga hali hech kim kirmadi. Tahlil birinchi natijadan keyin chiqadi.</p>;
  const stats: [string, string][] = [
    ["O'rtacha natija", data.average === null ? '—' : `${data.average}%`],
    ['Yechganlar', `${data.solved} / ${data.people}`],
    ['Boshlab tugatmagan', String(unfinished.length)],
  ];
  return (
    <>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map(([name, value], i) => (
          <div key={name} className={cn('flex flex-col-reverse justify-end rounded-[18px] border border-line bg-paper px-5 py-4', i === 0 && 'col-span-2 sm:col-span-1')}>
            <dt className="leading-snug text-ink-2">{name}</dt>
            <dd className="font-mono text-[28px] leading-tight font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap items-start gap-6">
        <section aria-labelledby="qiyin" className={cn(card, 'w-full min-w-0 lg:flex-[1.7_1_520px]')}>
          <h3 id="qiyin" className="text-[22px] font-extrabold">Eng qiyin savollar</h3>
          {questions.length > 0 ? (
            <>
              <ol className="mt-1 divide-y divide-line">{(all ? questions : questions.slice(0, TOP)).map((q) => <HardItem key={q.no} q={q} />)}</ol>
              {!all && more > 0 && <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full border-t border-line pt-3 text-left font-bold text-link">Yana {more} ta savol</button>}
            </>
          ) : (
            <p className="mt-2 text-ink-2">
              {data.hidden === 'few' ? `O'zingizdan boshqa kamida ${data.needed} kishi yechgach chiqadi: bitta odamning javoblari oshkor bo'lmasin.` : data.hidden ? WHY[data.hidden] : "Hech kim xato variantni tanlamagan."}
            </p>
          )}
        </section>
        <section aria-labelledby="qolgan" className={cn(card, 'w-full min-w-0 lg:flex-[1_1_300px]')}>
          <h3 id="qolgan" className="text-[22px] font-extrabold">Kim tugatmagan</h3>
          {!unfinished.length && !late.length && !notStarted && <p className="mt-2 text-ink-2">Xonaga kirganlarning hammasi tugatgan.</p>}
          {unfinished.length > 0 && <People list={unfinished.map((p) => ({ name: p.name, note: `${momentText(p.startedAt)} da boshlagan`, value: `${p.answered}/${p.total}` }))} />}
          {late.length > 0 && (
            <>
              <h4 className="mt-5 font-bold">Muddatdan keyin tugatgan</h4>
              <People list={late.map((p) => ({ name: p.name, note: momentText(p.finishedAt), value: `${p.percentage}%` }))} />
            </>
          )}
          {notStarted > 0 && <p className={cn('text-ink-2', unfinished.length || late.length ? 'mt-3 border-t border-line pt-3.5' : 'mt-2')}>{notStarted} kishi xonaga kirgan, imtihonni boshlamagan.</p>}
        </section>
      </div>
    </>
  );
}

const FIRST = 8;
function People({ list }: { list: { name: string; note: string; value: ReactNode }[] }) {
  const [all, setAll] = useState(false);
  return (
    <ul className="mt-2">
      {(all ? list : list.slice(0, FIRST)).map((p, i) => (
        <li key={i} className="flex items-center gap-3.5 border-t border-line py-2.5">
          <span className="min-w-0 flex-1 leading-snug"><b className="block font-semibold break-words">{p.name}</b><span className="text-[15px] text-ink-2">{p.note}</span></span>
          <span className="font-mono font-bold">{p.value}</span>
        </li>
      ))}
      {!all && list.length > FIRST && <li className="border-t border-line"><button type="button" onClick={() => setAll(true)} className="min-h-11 font-bold text-link">Yana {list.length - FIRST} kishi</button></li>}
    </ul>
  );
}

function HardItem({ q }: { q: Hard }) {
  return (
    <li className="py-5">
      <div className="flex items-center gap-4">
        <span className="shrink-0 font-bold">{q.no}-savol</span>
        <span aria-hidden="true" className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-sm bg-line/60"><span className="block h-full rounded-sm bg-red" style={{ width: `${q.percent}%` }} /></span>
        <span className="shrink-0 font-mono font-bold">{q.percent}% <span className="font-sans font-semibold text-ink-2">xato</span></span>
      </div>
      <p className="mt-2.5 text-[18px] leading-snug font-semibold break-words whitespace-pre-wrap">{textBeside(q.question, q.images)}</p>
      <Pictures images={q.images} alt="Savol rasmi" size="option" lazy className="mt-3" />
      <dl className="mt-3 flex flex-col gap-2">
        <Option good={false} name={`${q.trap.people > 1 ? "Ko'p tanlangan" : 'Tanlangan'} xato, ${q.trap.people} kishi`} at={q.trap.option} q={q} />
        <Option good name="To'g'ri javob" at={q.correctAnswer} q={q} />
      </dl>
      <p className="mt-2.5 text-[15px] text-ink-2">{q.asked} kishidan {q.wrong} tasi xato qildi{q.blank > 0 && `, ${q.blank} tasi javobsiz qoldirdi`}.</p>
    </li>
  );
}

function Option({ good, name, at, q }: { good: boolean; name: string; at: number; q: Hard }) {
  const Icon = good ? Check : X;
  const images: Img[] | undefined = q.optionImages?.[at];
  return (
    <div className={cn('flex gap-3 rounded-xl px-3.5 py-2.5', good ? 'bg-green-soft' : 'bg-red-soft')}>
      <Icon className={cn('mt-0.5 size-5 shrink-0', good ? 'text-green' : 'text-red')} strokeWidth={2.6} aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-[15px] text-ink-2">{name}</dt>
        <dd className="leading-snug break-words"><b className="font-mono">{String.fromCharCode(65 + at)})</b> {textBeside(q.options[at], images)}<Pictures images={images} alt={`${String.fromCharCode(65 + at)} variant rasmi`} size="small" lazy className="mt-2" /></dd>
      </div>
    </div>
  );
}
