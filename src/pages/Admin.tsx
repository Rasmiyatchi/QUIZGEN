import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Download, RefreshCw } from 'lucide-react';
import AboutPanel from '../components/admin/AboutPanel';
import AuditPanel from '../components/admin/AuditPanel';
import BroadcastPanel from '../components/admin/BroadcastPanel';
import GatePanel from '../components/admin/GatePanel';
import ModerationPanel from '../components/admin/ModerationPanel';
import OrderReview from '../components/admin/OrderReview';
import OrdersPanel from '../components/admin/OrdersPanel';
import PaymentsPanel from '../components/admin/PaymentsPanel';
import PlacesPanel from '../components/admin/PlacesPanel';
import PlansPanel from '../components/admin/PlansPanel';
import PromosPanel from '../components/admin/PromosPanel';
import ReferralsPanel from '../components/admin/ReferralsPanel';
import RevenuePanel from '../components/admin/RevenuePanel';
import SubscriptionsPanel from '../components/admin/SubscriptionsPanel';
import UsagePanel from '../components/admin/UsagePanel';
import UserCard from '../components/admin/UserCard';
import UsersPanel from '../components/admin/UsersPanel';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';

/** GET /api/admin/stats */
interface Stats {
  totalUsers: number; newUsersToday: number; newUsers7d: number; newUsers30d: number;
  totalQuizzes: number; totalAttempts: number;
  aiUsageToday: number; aiUsage7d: number;
  pendingOrders: number; openReports: number;
  activeSubscriptions: Record<'free' | 'start' | 'pro' | 'master', number>;
}

const TABS = [
  ['dashboard', 'Umumiy'], ['orders', 'Buyurtmalar'], ['users', 'Foydalanuvchilar'], ['subscriptions', 'Obunalar'], ['payments', "To'lov"],
  ['plans', 'Tariflar va AI'], ['promos', 'Promokodlar'], ['referrals', 'Takliflar'], ['places', 'OTM va fanlar'], ['moderation', 'Shikoyatlar'], ['broadcast', 'Xabarnoma'], ['gate', 'Majburiy obuna'], ['about', 'Loyiha haqida'], ['audit', 'Jurnal'],
] as const;
type Tab = (typeof TABS)[number][0];

/** Admin panel. Bo'lim, ochiq buyurtma va foydalanuvchi manzilda turadi: bot havolasi kerakli chekni darhol ochadi. */
export default function Admin() {
  const { user, authFetch } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [stats, setStats] = useState<Stats | null>(null);
  /** null: hali noma'lum. false: hech qaysi to'lov usuli yoqilmagan */
  const [canPay, setCanPay] = useState<boolean | null>(null);
  /** O'zgarsa, ochiq bo'lim qaytadan yuklanadi */
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  const tab: Tab = TABS.find(([id]) => id === params.get('tab'))?.[0] ?? 'dashboard';
  const [orderId, userId] = [params.get('order'), params.get('user')];
  const go = (next: Record<string, string>) => setParams(next);
  /** Oyna ochilganda bo'lim va filtr joyida qoladi */
  const open = (next: { order?: string; user?: string }) => setParams((prev) => {
    const p = new URLSearchParams(prev);
    for (const k of ['order', 'user'] as const) { if (next[k]) p.set(k, next[k]); else p.delete(k); }
    return p;
  });

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    authFetch('/api/admin/stats').then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive && d) setStats(d.stats); }).catch(() => {});
    authFetch('/api/payments/config').then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive && d) setCanPay(d.providers.length > 0); }).catch(() => {});
    return () => { alive = false; };
    // authFetch har token yangilanishida o'zgaradi
  }, [isAdmin, version, tab]);

  const current = useRef<HTMLButtonElement>(null);
  // Belgilar (3) yuklangach qator kengayadi, shuning uchun o'shanda ham suriladi
  const badged = stats !== null;
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab, badged]);

  const downloadCsv = async (name: string) => {
    try {
      const r = await authFetch(`/api/admin/export/${name}.csv`);
      if (!r.ok) throw new Error();
      // Belgi (BOM) bo'lmasa, Excel o'zbekcha va kirill harflarni buzib ochadi
      const url = URL.createObjectURL(new Blob(['\uFEFF', await r.text()], { type: 'text/csv;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `quizgen-${name}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { toast.error("Faylni yuklab bo'lmadi. Qayta urinib ko'ring."); }
  };

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-2xl font-extrabold text-ink">Bu sahifa administratorlar uchun</h1>
        <p className="mt-2 text-ink-2">Administrator bo'lsangiz, o'sha Telegram hisobi bilan kiring.</p>
        <Button to="/" className="mt-6">Bosh sahifa</Button>
      </div>
    );
  }

  const badges: Partial<Record<Tab, number>> = { orders: stats?.pendingOrders, moderation: stats?.openReports };
  return (
    <div className="min-h-app px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Admin panel</h1>
          <Button size="sm" variant="outline" onClick={refresh}><RefreshCw className="size-5" aria-hidden="true" />Yangilash</Button>
        </div>

        <nav aria-label="Admin bo'limlari" className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-btn border border-line bg-paper p-1.5">
          {TABS.map(([id, name]) => (
            <button key={id} ref={tab === id ? current : undefined} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => go({ tab: id })} className={cn('flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[15px] font-bold whitespace-nowrap', tab === id ? 'bg-pen text-on-pen' : 'text-ink-2 hover:bg-pen-soft')}>
              {name}{Boolean(badges[id]) && <span className="rounded-full bg-marker px-2 font-mono text-sm text-on-marker">{badges[id]}</span>}
            </button>
          ))}
        </nav>

        {canPay === false && tab !== 'payments' && (
          <Task text="Hozir hech kim to'lay olmaydi: karta raqami ham, Stars narxi ham kiritilmagan." action="To'lovni sozlash" onClick={() => go({ tab: 'payments' })} />
        )}

        {tab === 'dashboard' && (
          <div className="space-y-5">
            {Boolean(stats?.pendingOrders) && <Task text={`${stats!.pendingOrders} ta chek tasdig'ingizni kutmoqda.`} action="Tekshirish" onClick={() => go({ tab: 'orders' })} />}
            {Boolean(stats?.openReports) && <Task text={`${stats!.openReports} ta shikoyat ko'rilmagan.`} action="Ko'rish" onClick={() => go({ tab: 'moderation' })} />}
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat name="Foydalanuvchilar" value={stats?.totalUsers} note={stats && `bugun +${stats.newUsersToday}, 7 kunda +${stats.newUsers7d}, 30 kunda +${stats.newUsers30d}`} />
              <Stat name="Tarifi borlar" value={stats && stats.activeSubscriptions.start + stats.activeSubscriptions.pro + stats.activeSubscriptions.master} note={stats && `Start ${stats.activeSubscriptions.start}, Pro ${stats.activeSubscriptions.pro}, Master ${stats.activeSubscriptions.master}`} />
              <Stat name="Testlar" value={stats?.totalQuizzes} note={stats && `${stats.totalAttempts} marta yechilgan`} />
              <Stat name="AI so'rovlari, bugun" value={stats?.aiUsageToday} note={stats && `7 kunda ${stats.aiUsage7d}`} />
            </dl>
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <RevenuePanel version={version} />
              <UsagePanel authFetch={authFetch} />
            </div>
            {!isTma() && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 font-bold">Excel uchun (CSV):</span>
                {[['orders', 'Buyurtmalar'], ['users', 'Foydalanuvchilar'], ['quizzes', 'Testlar']].map(([file, name]) => <Button key={file} size="sm" variant="outline" onClick={() => downloadCsv(file)}><Download className="size-5" aria-hidden="true" />{name}</Button>)}
              </div>
            )}
          </div>
        )}
        {tab === 'orders' && <OrdersPanel version={version} status={params.get('status') ?? 'pending_review'} onStatus={(status) => go({ tab: 'orders', status })} onOpen={(order) => open({ order })} />}
        {tab === 'users' && <UsersPanel version={version} onUser={(id) => open({ user: id })} onChanged={refresh} />}
        {tab === 'subscriptions' && <SubscriptionsPanel version={version} onUser={(id) => open({ user: id })} />}
        {tab === 'payments' && <PaymentsPanel key={version} />}
        {tab === 'plans' && <PlansPanel key={version} authFetch={authFetch} notify={(kind, text) => toast[kind](text)} />}
        {tab === 'promos' && <PromosPanel version={version} />}
        {tab === 'referrals' && <ReferralsPanel version={version} onUser={(id) => open({ user: id })} onChanged={refresh} />}
        {tab === 'places' && <PlacesPanel version={version} />}
        {tab === 'moderation' && <ModerationPanel version={version} onChanged={refresh} onUser={(id) => open({ user: id })} />}
        {tab === 'broadcast' && <BroadcastPanel version={version} />}
        {tab === 'gate' && <GatePanel key={version} />}
        {tab === 'about' && <AboutPanel key={version} />}
        {tab === 'audit' && <AuditPanel version={version} onUser={(id) => open({ user: id })} onOrder={(order) => open({ order })} />}
      </div>

      {orderId && <OrderReview key={orderId} id={orderId} onClose={() => open({})} onDone={() => { open({}); refresh(); }} onUser={(id) => open({ user: id })} />}
      {userId && !orderId && <UserCard key={userId} id={userId} onClose={() => open({})} onChanged={refresh} onOrder={(order) => open({ order })} />}
    </div>
  );
}

const Task = ({ text, action, onClick }: { text: string; action: string; onClick: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-marker bg-marker-soft p-4">
    <p className="min-w-0 flex-[1_1_220px] font-bold text-ink">{text}</p>
    <Button size="sm" onClick={onClick}>{action}<ArrowRight className="size-5" aria-hidden="true" /></Button>
  </div>
);

const Stat = ({ name, value, note }: { name: string; value?: number | null; note?: string | null }) => (
  <div className="rounded-card border border-line bg-paper p-4">
    <dt className="text-[15px] font-bold text-ink-3">{name}</dt>
    <dd className="text-2xl font-extrabold text-ink">{value ?? '…'}<span className="block text-sm font-normal text-ink-2">{note}</span></dd>
  </div>
);
