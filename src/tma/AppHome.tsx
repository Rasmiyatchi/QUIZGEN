import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Layers, PencilLine } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { GOOD, rowAction, ticketNo, type Dashboard, type Row } from '../lib/dashboard';
import { cn } from '../lib/utils';
import FileDrop from '../components/FileDrop';
import FormatGuide from '../components/FormatGuide';
import PageLoading from '../components/PageLoading';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { TicketStub } from '../components/ui/TicketStub';

const SHOWN = 6;
const greeting = (hour: number) => (hour >= 5 && hour < 11 ? 'Xayrli tong' : hour >= 11 && hour < 18 ? 'Xayrli kun' : 'Xayrli kech');

/** Mini App bosh sahifasi (docs/design, 04). Sessiya taqvimi F8 da qo'shiladi. */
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

  const fresh = data?.quizCount === 0 && !data.active && data.mistakes === 0;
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
        <span className="block text-sm text-ink-3">{row.total} savol{row.reviewCount > 0 && `, ${row.reviewCount} tasining javobi noaniq`}</span>
      </span>
      {row.percentage !== null && <span className={cn('shrink-0 font-mono font-bold', row.percentage >= GOOD ? 'text-green' : 'text-red')}>{row.percentage}%</span>}
    </Link>
  );
}
