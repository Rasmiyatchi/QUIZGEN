import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { GOOD, rowAction, ticketNo, untilExam, type Dashboard, type Exam, type Row } from '../lib/dashboard';
import { cn } from '../lib/utils';
import { CalendarCard } from '../components/ExamCalendar';
import FileDrop, { type FileDropHandle } from '../components/FileDrop';
import FormatGuide from '../components/FormatGuide';
import PageLoading from '../components/PageLoading';
import PlanCard from '../components/PlanCard';
import Sidebar from '../components/Sidebar';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Marked } from '../components/ui/Marked';
import { TicketStub } from '../components/ui/TicketStub';
import { percentText } from '../../shared/percent';
import { examDayText } from '../../shared/tashkent';
import { temporaryShort } from '../../shared/temporary';

/** Kabinetda oxirgi testlar, qolgani kutubxonaning "Mening testlarim" bo'limida */
const SHOWN = 8;

/** / — kirgan foydalanuvchining kabineti */
export default function Home() {
  const api = useApi();
  const { user, subscription } = useAuth();
  const drop = useRef<FileDropHandle>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api('GET', '/api/me/dashboard')); } catch (e) { setError(e as ApiError); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const fresh = data?.quizCount === 0 && !data.active && data.mistakes === 0 && !data.exams.length;
  const exam = data?.exams[0];

  return (
    <div className="flex bg-pen/20">
      <Sidebar />
      <div className="min-h-app min-w-0 flex-1 bg-paper bg-grid-paper px-[clamp(16px,3.4vw,52px)] pt-8 pb-12 max-lg:min-h-page lg:rounded-l-[26px] lg:pt-10">
        <div className="mx-auto max-w-[1180px]">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4.5">
            <div className="min-w-0">
              <h1 className="text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em] text-balance">
                {fresh ? <>Birinchi testingizni <Marked>yuklang</Marked></> : exam ? <Until days={exam.days} first={data!.exams.length > 1} /> : <>Bugun nimani <Marked>yechamiz?</Marked></>}
              </h1>
              <p className="mt-3 text-lg text-ink-2">
                {fresh ? "Fayl o'zi testga aylanadi. Javobi noaniq savollarni alohida ko'rsatamiz." : data?.plan && exam ? <span className="break-words">{exam.title}, {examDayText(exam.date)}.</span> : <Today mistakes={data?.mistakes ?? 0} exam={exam} />}
              </p>
            </div>
            {data && !fresh && <Button variant={data.plan ? 'outline' : 'primary'} onClick={() => drop.current?.pick()}><Upload className="size-5" strokeWidth={2.4} aria-hidden="true" />Fayl yuklash</Button>}
          </div>

          {error && (
            <EmptyState
              className="mt-9"
              title={error.offline ? 'Internet uzildi. Daftaringiz yuklanmadi.' : error.message}
              action={<Button variant="outline" onClick={load}>Qayta urinish</Button>}
            />
          )}
          {!data && !error && <PageLoading />}

          {data && fresh && (
            <div className="mt-9 flex max-w-[760px] flex-col gap-6">
              <FileDrop primary className="py-10" />
              <p>Hali test yo'q. O'qituvchi bergan faylni yuklang yoki <Link to="/library" className="font-bold text-link underline">kutubxonadan</Link> tayyor test oling.</p>
              <FormatGuide />
            </div>
          )}

          {data && !fresh && (
            <div className="mt-9 flex flex-wrap items-start gap-x-12 gap-y-9">
              <div className="flex w-full min-w-0 flex-col gap-9 xl:w-auto xl:flex-[2_1_500px]">
                {data.active && (
                  <TicketStub
                    {...(data.active.ticket ? { number: ticketNo(data.active.ticket) } : { number: data.active.total, label: data.active.quizId ? 'savol' : 'xato' })}
                    title={data.active.title}
                    note={`to'xtagan joyingiz: ${data.active.next}-savol`}
                    done={data.active.done}
                    total={data.active.total}
                    to={`${data.active.quizId ? `/quiz/${data.active.quizId}` : '/mistakes'}?attemptId=${data.active.attemptId}`}
                  />
                )}
                {data.plan && <PlanCard plan={data.plan} />}
                <Quizzes rows={data.quizzes} count={data.quizCount} />
                <div className="flex flex-col gap-3">
                  <FileDrop ref={drop} />
                  <FormatGuide />
                </div>
              </div>
              <div className="flex w-full min-w-0 flex-col gap-6 xl:w-auto xl:flex-[1_1_320px]">
                <CalendarCard exams={data.exams} today={data.today} solved={data.solvedDays} streak={data.streak} sealed={data.sealedDays} level={data.plan ? data.level : undefined} quizzes={data.quizzes} onChange={(exams) => { setData((d) => d && { ...d, exams }); load(); }} />
                <Mistakes total={data.mistakes} rows={data.quizzes} exam={exam} locked={!subscription?.is_active && user?.role === 'student'} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Until({ days, first }: { days: number; first: boolean }) {
  const [label, value] = untilExam(days);
  return <>{first && days > 1 ? `Birinchi ${label}` : label[0].toUpperCase() + label.slice(1)} <Marked>{value}</Marked></>;
}

/** Bugunga reja: ochiq xatolar va eng yaqin imtihonga bog'langan test */
function Today({ mistakes, exam }: { mistakes: number; exam?: Exam }) {
  const full = exam?.quizId && <Link to={`/quiz/${exam.quizId}?mode=exam`} className="font-semibold text-link underline underline-offset-3">bitta to'liq imtihon</Link>;
  if (full) return <span className="break-words">Bugunga reja: {mistakes > 0 && `${mistakes} ta xato va `}«{exam.title}» fanidan {full}.</span>;
  return <>{mistakes > 0 ? `${mistakes} ta xato takrorlashni kutyapti.` : 'Testingizni tanlang yoki yangi fayl yuklang.'}</>;
}

function Quizzes({ rows, count }: { rows: Row[]; count: number }) {
  const th = 'border-b-[1.5px] border-ink pr-3 pb-2.5 text-[15px] font-semibold text-ink-3';
  const td = 'border-b border-line py-2 pr-3 group-last:border-b-0';
  const result = (r: Row) => (r.percentage === null
    ? <span className="text-ink-3">yangi</span>
    : <span className={cn('font-mono font-bold', r.percentage >= GOOD ? 'text-green' : 'text-red')}>{percentText(r.percentage, r.underOne)}%</span>);
  return (
    <section aria-labelledby="testlarim">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-5">
        <h2 id="testlarim" className="text-2xl font-extrabold tracking-[-0.015em]">Testlarim</h2>
        {count > 0 && <Link to="/library?tab=mine" className="flex min-h-11 items-center font-bold text-link hover:underline">Hammasi: {count}</Link>}
      </div>
      {!rows.length ? (
        <EmptyState title="Hali o'z testingiz yo'q.">O'qituvchi bergan faylni pastga tashlang.</EmptyState>
      ) : (
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              <th scope="col" className={cn(th, 'w-[11%]')}>Chipta</th>
              <th scope="col" className={th}>Test</th>
              <th scope="col" className={cn(th, 'w-[13%] text-right max-sm:hidden')}>Savol</th>
              <th scope="col" className={cn(th, 'w-[13%] text-right')}>Natija</th>
              <th scope="col" className={cn(th, 'w-[30%] pr-0 max-sm:hidden')}><span className="sr-only">Amal</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, SHOWN).map((r) => {
              const { to, label } = rowAction(r);
              const link = (className: string) => <Link to={to} aria-label={`${r.title}: ${label}`} className={cn('min-h-11 items-center font-bold text-link underline underline-offset-3', className)}>{label}</Link>;
              return (
                <tr key={r.id} className="group">
                  <td className={cn(td, 'font-mono font-bold max-sm:align-top max-sm:pt-4')}>{ticketNo(r.ticket)}</td>
                  <th scope="row" className={cn(td, 'font-normal')}>
                    <span className="line-clamp-2 py-1.5 text-[17px] leading-snug font-bold break-words">{r.title}</span>
                    {r.reviewCount > 0 && r.total > 0 && <Link to={`/review/${r.id}`} className="flex min-h-11 items-center text-ink-2 underline underline-offset-3">{r.reviewCount} ta savol tekshirishingizni kutyapti</Link>}
                    {Boolean(r.reportedCount) && <Link to={`/review/${r.id}`} className="flex min-h-11 items-center text-ink-2 underline underline-offset-3">{r.reportedCount} ta savolda javob xato deyilgan</Link>}
                    {r.expiresAt && <span className="block pb-1.5 text-ink-2">{temporaryShort(r.expiresAt)}</span>}
                    <span className="flex flex-wrap items-center gap-x-4 sm:hidden"><span className="text-ink-3">{r.total} savol</span>{link('inline-flex')}</span>
                  </th>
                  <td className={cn(td, 'text-right font-mono max-sm:hidden')}>{r.total}</td>
                  <td className={cn(td, 'text-right max-sm:pr-0 max-sm:align-top max-sm:pt-4')}>{result(r)}</td>
                  <td className={cn(td, 'pr-0 text-right max-sm:hidden')}>{link('inline-flex')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Mistakes({ total, rows, exam, locked }: { total: number; rows: Row[]; exam?: Exam; locked: boolean }) {
  if (!total) {
    return (
      <section className="rounded-card border border-line bg-paper p-6">
        <h2 className="text-[21px] font-extrabold">Xatolarim</h2>
        <p className="mt-2 mb-4 text-ink-2">Takrorlanadigan xato qolmadi.</p>
        <Button to="/library" variant="outline" size="sm">Yangi test yechish</Button>
      </section>
    );
  }
  const top = rows.reduce<Row | null>((best, r) => (r.mistakes > (best?.mistakes ?? 0) ? r : best), null);
  const urgent = top && top.id === exam?.quizId ? ', imtihoni ham yaqin' : '';
  return (
    <section className="rounded-card bg-red-soft p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[21px] font-extrabold tracking-[-0.01em]">Xatolarim</h2>
        <span className="font-mono text-[34px] leading-none font-bold text-red">{total}</span>
      </div>
      <p className="mt-2.5 mb-4 break-words text-ink-2">
        {top && top.mistakes < total ? `${top.mistakes} tasi «${top.title}» testidan${urgent}. Shundan boshlaganingiz ma'qul.` : top && rows.length > 1 ? `Hammasi «${top.title}» testidan.` : "To'g'ri topgan savolingiz bu ro'yxatdan chiqadi."}
      </p>
      <Button to="/mistakes" variant="outline" className="min-h-12 w-full rounded-xl border-red text-red hover:border-red hover:bg-red-soft">Xatolarni yechish</Button>
      {locked && <p className="mt-3 text-[15px] text-ink-2">Xatolarni alohida yechish pullik tarifda ochiladi.</p>}
    </section>
  );
}
