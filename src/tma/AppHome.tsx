import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Layers, PencilLine, Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { GOOD, rowAction, ticketNo, untilExam, type Dashboard, type Exam, type Row } from '../lib/dashboard';
import { cn } from '../lib/utils';
import { addDays, examDayText, monday } from '../../shared/tashkent';
import { DaySeal, ExamList } from '../components/ExamCalendar';
import FileDrop from '../components/FileDrop';
import FormatGuide from '../components/FormatGuide';
import PageLoading from '../components/PageLoading';
import PlanCard from '../components/PlanCard';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Marked } from '../components/ui/Marked';
import { TicketStub } from '../components/ui/TicketStub';
import { percentText } from '../../shared/percent';
import { temporaryShort } from '../../shared/temporary';

const SHOWN = 6;
const greeting = (hour: number) => (hour >= 5 && hour < 11 ? 'Xayrli tong' : hour >= 11 && hour < 18 ? 'Xayrli kun' : 'Xayrli kech');

/** Mini App bosh sahifasi (docs/design, 04) */
export default function AppHome() {
  const api = useApi();
  const { user } = useAuth();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api('GET', '/api/me/dashboard')); } catch (e) { setError(e as ApiError); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const fresh = data?.quizCount === 0 && !data.active && data.mistakes === 0 && !data.exams.length;
  const name = user?.displayName?.split(' ')[0];
  return (
    <div className="flex flex-col gap-3.5 px-4 pt-4 sm:mx-auto sm:w-full sm:max-w-[640px]">
      <div>
        <p className="text-[15px] text-ink-3">{greeting(new Date().getHours())}{name && `, ${name}`}</p>
        <h1 className="mt-0.5 text-2xl leading-tight font-extrabold tracking-[-0.01em] text-balance">{fresh ? 'Birinchi testingizni yuklang' : 'Bugun nimani takrorlaymiz?'}</h1>
      </div>

      {error && <EmptyState title={error.offline ? 'Internet uzildi. Testlaringiz yuklanmadi.' : error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />}
      {!data && !error && <PageLoading />}

      {data && fresh && (
        <>
          <p className="text-ink-2">Hali test yo'q. O'qituvchi bergan faylni yuklang yoki <Link to="/library" className="font-bold text-link underline">kutubxonadan</Link> tayyor test oling.</p>
          <FileDrop primary />
          <FormatGuide />
        </>
      )}

      {data && !fresh && (
        <>
          <Countdown data={data} onChange={(exams) => { setData((d) => d && { ...d, exams }); load(); }} />
          {data.active && (
            <TicketStub
              compact
              {...(data.active.ticket ? { number: ticketNo(data.active.ticket) } : { number: data.active.total, label: data.active.quizId ? 'savol' : 'xato' })}
              title={data.active.title}
              note="Davom ettirish"
              done={data.active.done}
              total={data.active.total}
              to={`${data.active.quizId ? `/quiz/${data.active.quizId}` : '/mistakes'}?attemptId=${data.active.attemptId}`}
            />
          )}
          {data.plan && <PlanCard plan={data.plan} compact />}
          <div className="grid grid-cols-2 gap-2.5">
            <Card to={data.mistakes ? '/mistakes' : '/library'} icon={<PencilLine className="size-5.5 text-red" aria-hidden="true" />} title="Xatolarim">
              {data.mistakes ? <><b className="font-mono text-red">{data.mistakes}</b> ta savol kutyapti</> : "takrorlanadigani yo'q"}
            </Card>
            <Card to={cardsPath(data)} icon={<Layers className="size-5.5 text-link" aria-hidden="true" />} title="Kartochkalar">
              {data.cards.due ? <>bugun <b className="font-mono text-ink">{data.cards.due}</b> ta</> : 'savollarni yodlash'}
            </Card>
          </div>
          <section aria-labelledby="testlarim" className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 id="testlarim" className="text-[17px] font-extrabold">Testlarim</h2>
              {data.quizCount > 0 && <Link to="/library?tab=mine" className="flex min-h-11 items-center font-semibold text-link">Hammasi</Link>}
            </div>
            {data.quizzes.length ? <ul className="flex flex-col gap-2">{data.quizzes.slice(0, SHOWN).map((r) => <li key={r.id}><Quiz row={r} /></li>)}</ul>
              : <EmptyState title="Hali o'z testingiz yo'q." action={<Button to="/create" variant="outline">Fayl yuklash</Button>} />}
          </section>
        </>
      )}
    </div>
  );
}

const WEEK = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

/** Imtihongacha necha kun, shu haftada qaysi kunlari yechilgani. Pastdagi qator taqvimni ochadi. */
function Countdown({ data, onChange }: { data: Dashboard; onChange: (exams: Exam[]) => void }) {
  const [open, setOpen] = useState(false);
  const { today, solvedDays, sealedDays, streak, exams } = data;
  const exam = exams[0] as Exam | undefined;
  const [label, value] = exam ? untilExam(exam.days) : [];
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday(today), i));
  return (
    <section aria-label="Sessiya taqvimi" className="rounded-[18px] border border-line bg-paper bg-grid-paper px-4 pt-3.5 pb-1.5">
      {(exam || streak > 1) && (
        <div className="mb-3.5 flex items-end justify-between gap-4">
          {exam && <p className="min-w-0"><span className="block text-[15px] font-semibold text-ink-3 first-letter:uppercase">{label}</span><span className="mt-2 block font-mono text-[40px] leading-none font-bold [word-spacing:-0.3em]"><Marked>{value}</Marked></span></p>}
          {streak > 1 && <p className="shrink-0 text-right leading-tight"><b className="block font-mono text-xl">{streak}</b><span className="text-sm text-ink-3">kun ketma-ket</span></p>}
        </div>
      )}
      <div role="img" aria-label={`Shu haftada ${solvedDays.length} kun test yechgansiz${sealedDays.length ? `, ${sealedDays.length} kun muhrlangan` : ''}`} className="grid grid-cols-7 gap-1.5 text-center text-[13px]">
        {week.map((day, i) => {
          const now = day === today;
          return (
            <span key={day} className={cn(now ? 'font-bold' : 'text-ink-3')}>
              <span className={cn('relative mb-1 block h-7.5 rounded-lg', solvedDays.includes(day) ? 'bg-pen' : now ? 'border-2 border-dashed border-pen' : 'bg-line/55')}>{sealedDays.includes(day) && <DaySeal />}</span>
              {WEEK[i]}
            </span>
          );
        })}
      </div>
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 flex min-h-11 w-full items-center gap-2 text-left font-semibold text-link">
        {exam ? <><span className="min-w-0 flex-1 truncate">{exam.title}, {examDayText(exam.date)}</span><ChevronRight className="size-5 shrink-0" aria-hidden="true" /></>
          : <><Plus className="size-5 shrink-0" aria-hidden="true" />Imtihon sanasini qo'shish</>}
      </button>
      {open && (
        <Dialog title="Imtihonlarim" onClose={() => setOpen(false)} actions={<Button variant="outline" size="sm" onClick={() => setOpen(false)}>Yopish</Button>}>
          <ExamList exams={exams} today={today} quizzes={data.quizzes} onChange={onChange} />
        </Dialog>
      )}
    </section>
  );
}

/** Takrorlash vaqti kelgan test, bo'lmasa oxirgi yuklangani. Testi yo'q odam kutubxonadan boshlaydi. */
function cardsPath({ cards, quizzes }: Dashboard): string {
  const id = cards.quizId ?? quizzes.find((q) => q.total > 0)?.id;
  return id ? `/flashcards/${id}` : '/library';
}

function Card({ to, icon, title, children }: { to: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-line bg-paper px-3.5 py-3">
      {icon}
      <span className="mt-0.5 font-bold">{title}</span>
      <span className="text-[14.5px] leading-snug text-ink-3">{children}</span>
    </Link>
  );
}

function Quiz({ row }: { row: Row }) {
  const { to, label } = rowAction(row);
  return (
    <Link to={to} aria-label={`${row.title}: ${label}`} className="flex min-h-15 items-center gap-3 rounded-btn border border-line bg-paper px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-pen-soft font-mono text-sm font-bold text-link">{ticketNo(row.ticket)}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 leading-snug font-bold break-words">{row.title}</span>
        <span className="block text-sm text-ink-3">{row.total} savol{row.expiresAt ? `, ${temporaryShort(row.expiresAt)}` : row.reviewCount > 0 ? `, ${row.reviewCount} tasi tekshirilmagan` : row.reportedCount ? `, ${row.reportedCount} tasida javob xato deyilgan` : row.hasRoom && ', guruh xonasi'}</span>
      </span>
      {row.percentage !== null && <span className={cn('shrink-0 font-mono font-bold', row.percentage >= GOOD ? 'text-green' : 'text-red')}>{percentText(row.percentage, row.underOne)}%</span>}
    </Link>
  );
}
