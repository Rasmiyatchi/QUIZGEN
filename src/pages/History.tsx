import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, useApi } from '../lib/api';
import { timeText } from '../lib/format';
import { cn } from '../lib/utils';
import PageLoading from '../components/PageLoading';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { percentText } from '../../shared/percent';

/** GET /api/attempts */
interface Row {
  id: string;
  quiz_id: string;
  scope: 'quiz' | 'mistakes' | 'bot' | 'bundle';
  mode: 'exam' | 'study' | 'retry_wrong';
  status: 'in_progress' | 'completed' | 'expired';
  score: number;
  total: number;
  percentage: number;
  started_at?: string;
  completed_at?: string;
  quiz_title: string | null;
  /** Tugallanmagan urinishda javob berilgan savollar */
  answered: number | null;
}
interface Stats { total_attempts: number; avg_percentage: number; best_score: number; any_right?: boolean }

const MODES: Record<Row['mode'], string> = { exam: 'imtihon', study: "o'rganish", retry_wrong: 'xatolar' };
const modeOf = (r: Row) => (r.scope === 'bot' ? 'botda' : MODES[r.mode]);
/** Natija rangi: 70 foizdan boshlab "yaxshi" (kabinetdagi bilan bir xil) */
const GOOD = 70;

/** /history — hamma urinishlar, yangisi tepada */
export default function History() {
  const api = useApi();
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, mine] = await Promise.all([api('GET', '/api/attempts'), api('GET', '/api/users/me/stats')]);
      setRows(list.attempts);
      setTotal(list.total);
      setStats(mine.stats);
    } catch (e) { setError(e as ApiError); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const more = async () => {
    setBusy(true);
    try {
      const d = await api('GET', `/api/attempts?offset=${rows!.length}`);
      setRows((l) => [...l!, ...d.attempts.filter((a: Row) => !l!.some((x) => x.id === a.id))]);
      setTotal(d.total);
    } catch (e: any) { toast.error(e.message); }
    setBusy(false);
  };

  const th = 'border-b-[1.5px] border-ink pr-3 pb-2.5 text-[15px] font-semibold text-ink-3';
  const td = 'border-b border-line py-2 pr-3 group-last:border-b-0';
  const open = (r: Row) => (r.status !== 'in_progress' ? `/result/${r.id}` : `${r.scope === 'mistakes' ? '/mistakes' : `/quiz/${r.quiz_id}`}?attemptId=${r.id}`);
  const result = (r: Row) => (r.status === 'in_progress'
    ? <span className="text-ink-3">tugallanmagan</span>
    : <span className={cn('font-mono font-bold', r.percentage >= GOOD ? 'text-green' : 'text-red')}>{percentText(r.percentage, r.score)}%</span>);

  return (
    <div className="min-h-page bg-page">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
        <h1 className="text-[clamp(32px,3.6vw,50px)] leading-[1.08] font-extrabold tracking-[-0.028em]">Tarix</h1>
        {error && <EmptyState className="mt-8" title={error.offline ? 'Internet uzildi. Tarix yuklanmadi.' : error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />}
        {!rows && !error && <PageLoading />}
        {rows?.length === 0 && (
          <EmptyState className="mt-8" title="Hali test yechmagansiz." action={<Button to="/library">Kutubxonani ochish</Button>}>Kutubxonadan tayyor test oling yoki o'z faylingizni yuklang.</EmptyState>
        )}
        {rows && rows.length > 0 && (
          <>
            {stats && stats.total_attempts > 0 && (
              <p className="mt-3 text-lg text-ink-2">{stats.total_attempts} marta yechgansiz. O'rtacha natija {percentText(stats.avg_percentage, stats.any_right)}%, eng yaxshisi {percentText(stats.best_score, stats.any_right)}%.</p>
            )}
            <table className="mt-8 w-full border-separate border-spacing-0 text-left">
              <thead>
                <tr>
                  <th scope="col" className={cn(th, 'w-[19%] max-sm:hidden')}>Vaqti</th>
                  <th scope="col" className={th}>Test</th>
                  <th scope="col" className={cn(th, 'w-[12%] max-md:hidden')}>Rejim</th>
                  <th scope="col" className={cn(th, 'w-[13%] text-right max-sm:hidden')}>To'g'ri</th>
                  <th scope="col" className={cn(th, 'w-[14%] text-right max-sm:pr-0')}>Natija</th>
                  <th scope="col" className={cn(th, 'w-[17%] pr-0 max-sm:hidden')}><span className="sr-only">Amal</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const live = r.status === 'in_progress';
                  const when = timeText(r.completed_at || r.started_at);
                  const score = `${live ? r.answered ?? 0 : r.score}\u00a0/\u00a0${r.total}`;
                  const link = (className: string) => <Link to={open(r)} aria-label={`${r.quiz_title || 'Test'}: ${live ? 'davom etish' : 'natija'}`} className={cn('min-h-11 items-center font-bold text-link underline underline-offset-3', className)}>{live ? 'Davom etish' : "Natijani ko'rish"}</Link>;
                  return (
                    <tr key={r.id} className="group">
                      <td className={cn(td, 'text-ink-2 max-sm:hidden')}>{when}</td>
                      <th scope="row" className={cn(td, 'font-normal')}>
                        <span className="line-clamp-2 py-1.5 text-[17px] leading-snug font-bold break-words">{r.quiz_title || "O'chirilgan test"}</span>
                        <span className="block text-ink-3 md:hidden"><span className="sm:hidden">{when}, </span>{modeOf(r)}<span className="sm:hidden">, {live ? `${score} javob berilgan` : `${score} to'g'ri`}</span></span>
                        <span className="sm:hidden">{link('inline-flex')}</span>
                      </th>
                      <td className={cn(td, 'text-ink-2 max-md:hidden')}>{modeOf(r)}</td>
                      <td className={cn(td, 'text-right font-mono whitespace-nowrap max-sm:hidden')}>{live ? '—' : score}</td>
                      <td className={cn(td, 'text-right max-sm:pr-0 max-sm:align-top max-sm:pt-4')}>{result(r)}</td>
                      <td className={cn(td, 'pr-0 text-right max-sm:hidden')}>{link('inline-flex')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length < total && <Button variant="outline" size="sm" className="mt-6" loading={busy} onClick={more}>Yana ko'rsatish, {total - rows.length} ta qoldi</Button>}
          </>
        )}
      </div>
    </div>
  );
}
