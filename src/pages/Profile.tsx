import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError, useApi } from '../lib/api';
import { useAppConfig } from '../lib/app-config';
import { dayText } from '../lib/format';
import { som } from '../lib/plans';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';
import { PLAN_NAMES } from '../components/Navbar';
import InviteFriends from '../components/InviteFriends';
import PageLoading from '../components/PageLoading';
import { ReminderDialog, reminderText, useReminder } from '../components/Reminder';
import { SealGrid } from '../components/Seals';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { percentText } from '../../shared/percent';
import { STREAK_MIN } from '../../shared/progress';

interface Stats { total_attempts: number; total_quizzes_created: number; avg_percentage: number; best_score: number; any_right?: boolean; streak_days: number; xp: number; rank_title: string; next_level_xp: number }
interface Order { id: string; plan: string; amount: number; payment_method?: string; stars_amount?: number | null; status: string; created_at: string }

const ORDER_STATUS: Record<string, [string, string]> = {
  completed: ["to'langan", 'text-green'],
  pending_review: ['chek tekshirilyapti', 'text-ink'],
  cancelled: ['bekor qilingan', 'text-ink-3'],
  refunded: ['pul qaytarilgan', 'text-ink-3'],
};
const LEGAL = [['/oferta', 'Oferta'], ['/privacy', 'Maxfiylik'], ['/refund', 'Pulni qaytarish'], ['/contacts', 'Aloqa']];

export default function Profile() {
  const { user, subscription, logout } = useAuth();
  const api = useApi();
  const [stats, setStats] = useState<Stats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const { reminder, save } = useReminder();
  const hasAbout = useAppConfig()?.hasAbout;
  const [timing, setTiming] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, o] = await Promise.all([api('GET', '/api/users/me/stats'), api('GET', '/api/subscriptions/orders')]);
      setStats(s.stats);
      // Ochib, to'lanmay qolgan buyurtmalar ko'rsatilmaydi
      setOrders((o.orders as Order[]).filter((x) => ORDER_STATUS[x.status]));
    } catch (e) { setError(e as ApiError); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  if (!user) return null;
  const paid = Boolean(subscription?.is_active);
  const facts: [string, string][] = stats ? [
    ['Yechilgan', `${stats.total_attempts} marta`],
    ["O'rtacha natija", `${percentText(stats.avg_percentage, stats.any_right)}%`],
    ['Eng yaxshi natija', `${percentText(stats.best_score, stats.any_right)}%`],
    ['Testlaringiz', `${stats.total_quizzes_created} ta`],
    ['Ketma-ket', `${stats.streak_days} kun`],
    [stats.rank_title, `${stats.xp} / ${stats.next_level_xp} XP`],
  ] : [];

  return (
    <div className="min-h-page bg-page">
      <div className="mx-auto max-w-[1240px] px-[clamp(16px,3vw,40px)] pt-7 pb-14 md:pt-10">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
          {user.photoURL
            ? <img src={user.photoURL} alt="" className="size-18 rounded-full object-cover" />
            : <span aria-hidden="true" className="flex size-18 items-center justify-center rounded-full bg-block text-3xl font-extrabold text-on-block">{(user.displayName?.[0] || 'Q').toUpperCase()}</span>}
          <div className="min-w-0 flex-[1_1_220px]">
            <h1 className="text-[clamp(28px,3.4vw,44px)] leading-[1.1] font-extrabold tracking-[-0.025em] break-words">{user.displayName || 'Profil'}</h1>
            <p className="text-ink-3">{user.username ? `@${user.username}` : `Telegram ID: ${user.uid}`}</p>
          </div>
          {/* Mini App'da hisob Telegram'niki: undan chiqib bo'lmaydi */}
          {!isTma() && <Button variant="outline" size="sm" onClick={logout}><LogOut className="size-5" aria-hidden="true" />Chiqish</Button>}
        </div>

        <section aria-label="Tarif" className="mt-8 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 rounded-[22px] bg-block px-[clamp(20px,3vw,38px)] py-7 text-on-block">
          <div className="flex-[1_1_320px]">
            <h2 className="text-[28px] leading-tight font-extrabold tracking-[-0.02em]">{paid ? PLAN_NAMES[subscription.plan] || subscription.plan : 'Bepul tarif'}</h2>
            <p className="mt-1.5 text-[17px] text-on-block-2">
              {paid ? `Yana ${subscription.days_left} kun ishlaydi.` : 'HEMIS fayldan test va imtihon rejimi muddatsiz.'} Bugun {subscription.ai_tests_remaining} ta AI test qoldi.
            </p>
          </div>
          <Link to="/pricing" className="flex min-h-13 items-center rounded-[14px] bg-marker px-6 text-[17px] font-bold text-on-marker hover:bg-marker/90 focus-visible:outline-on-block">{paid ? 'Muddatni uzaytirish' : "Tariflarni ko'rish"}</Link>
        </section>

        {error && <EmptyState className="mt-9" title={error.offline ? 'Internet uzildi. Natijalar yuklanmadi.' : error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />}
        {!stats && !error && <PageLoading />}
        {stats && (
          <section aria-labelledby="natijalarim" className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-x-5">
              <h2 id="natijalarim" className="text-2xl font-extrabold tracking-[-0.015em]">Natijalarim</h2>
              <Link to="/history" className="flex min-h-11 items-center font-bold text-link hover:underline">Hamma urinishlar</Link>
            </div>
            <dl className="mt-3 grid grid-cols-2 border-t-[1.5px] border-ink sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label} className="border-b border-line py-4 pr-4">
                  <dt className="text-ink-3">{label}</dt>
                  <dd className="mt-0.5 font-mono text-[22px] font-bold [word-spacing:-0.25em]">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[15px] text-ink-3">Kamida {STREAK_MIN} ta savol yechilgan kun ketma-ket kunlarga qo'shiladi. Haftada bitta o'tkazib yuborilgan kun dam olish kuni hisoblanadi.</p>
          </section>
        )}
        <InviteFriends className="mt-10" />
        <SealGrid className="mt-10" />
        {reminder && (
          <section aria-labelledby="eslatma" className="mt-10 border-b border-line pb-4">
            <h2 id="eslatma" className="text-2xl font-extrabold tracking-[-0.015em]">Kunlik eslatma</h2>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t-[1.5px] border-ink pt-4">
              <p className="flex-[1_1_300px] text-ink-2">
                {reminder.enabled
                  ? <>Bot har kuni <b className="font-mono text-ink">{reminder.time}</b> da {reminderText(reminder.plan)}</>
                  : `O'chiq. Yoqsangiz, bot har kuni tanlagan vaqtingizda ${reminderText(reminder.plan)}`}
              </p>
              <Button variant="outline" size="sm" onClick={() => setTiming(true)}>{reminder.enabled ? "O'zgartirish" : 'Yoqish'}</Button>
            </div>
            {timing && <ReminderDialog reminder={reminder} save={save} onClose={() => setTiming(false)} />}
          </section>
        )}
        {orders.length > 0 && (
          <section aria-labelledby="tolovlarim" className="mt-10">
            <h2 id="tolovlarim" className="text-2xl font-extrabold tracking-[-0.015em]">To'lovlarim</h2>
            <ul className="mt-3 border-t-[1.5px] border-ink">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 border-b border-line py-3.5">
                  <span className="flex-[1_1_220px]"><b>{PLAN_NAMES[o.plan] || o.plan}</b>, {o.payment_method === 'stars' ? `${o.stars_amount} Stars` : som(o.amount)}</span>
                  <span className={cn('font-semibold', ORDER_STATUS[o.status][1])}>{ORDER_STATUS[o.status][0]}</span>
                  <span className="w-full text-[15px] text-ink-3">{dayText(o.created_at)}, buyurtma raqami <span className="font-mono break-all select-all">{o.id}</span></span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <nav aria-label="Hujjatlar" className="mt-10 flex flex-wrap gap-x-6 text-ink-2">
          {isTma() && (user.role === 'admin' || user.role === 'superadmin') && <Link to="/admin" className="flex min-h-11 min-w-11 items-center font-bold text-red hover:underline">Admin</Link>}
          {[...LEGAL, ...(hasAbout ? [['/about', 'Loyiha haqida']] : [])].map(([to, label]) => <Link key={to} to={to} className="flex min-h-11 min-w-11 items-center hover:underline">{label}</Link>)}
        </nav>
      </div>
    </div>
  );
}
