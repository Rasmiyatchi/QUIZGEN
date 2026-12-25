import { Link, useLocation } from 'react-router-dom';
import { Flame, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../lib/i18n';
import { loginPath } from '../lib/return-to';
import { cn } from '../lib/utils';
import { isTma } from '../tma/sdk';
import Logo from './Logo';
import { Button } from './ui/Button';

/** Bosh sahifa va kirish sahifasining mehmon uchun o'z sarlavhasi bor */
const OWN_HEADER = /^\/(login)?$/;
/** O'z sarlavhasi bor sahifalar: diqqat chalg'imasligi uchun menyular ko'rinmaydi */
export const FOCUS_PAGES = /^\/(review|quiz|mistakes|flashcards)(\/|$)/;
export const PLAN_NAMES: Record<string, string> = { start: 'Talaba Start', pro: 'Sessiya Pro', master: 'Grand Master' };

function NavLink({ to, className, children }: { to: string; className?: string; children: string }) {
  const active = useLocation().pathname === to;
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn('flex min-h-11 min-w-11 items-center justify-center font-semibold text-ink', active && 'shadow-[inset_0_-3px_0_var(--color-marker)]', className)}
    >
      {children}
    </Link>
  );
}

export default function Navbar() {
  const { user, loading, subscription, logout } = useAuth();
  const { t } = useI18n();
  const location = useLocation();

  // Mini App'da sarlavhani Telegram o'zi chizadi
  if (isTma() || FOCUS_PAGES.test(location.pathname)) return null;
  if (!user && OWN_HEADER.test(location.pathname)) return null;

  // Kirgan-kirmagani aniqlanguncha ham joyi band turadi: sahifa keyin pastga siljib ketmaydi
  const plan = subscription?.is_active ? PLAN_NAMES[subscription.plan] : undefined;
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  return (
    <header className={cn('sticky top-0 z-40 border-b border-line bg-paper pt-safe', user && location.pathname === '/' && 'lg:hidden')}>
      <div className="mx-auto flex min-h-16 max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-8">
        <Link to="/" className="flex min-h-11 min-w-11 shrink-0 items-center rounded-xl">
          <span className={user ? 'max-lg:hidden' : 'max-[420px]:hidden'}><Logo /></span>
          <span className={user ? 'lg:hidden' : 'min-[421px]:hidden'}><Logo compact /></span>
        </Link>

        <nav aria-label="Asosiy" className={cn('flex items-center gap-4 lg:gap-6', user && 'max-md:hidden')}>
          <NavLink to="/library">{t('nav.library')}</NavLink>
          <NavLink to="/pricing">{t('nav.pricing')}</NavLink>
          {user && <NavLink to="/history">{t('nav.history')}</NavLink>}
        </nav>

        {!user ? !loading && (
          <Button to={loginPath(location.pathname + location.search)} variant="outline" size="sm">{t('landing.login')}</Button>
        ) : (
          <div className="flex items-center gap-1 sm:gap-2">
            {(user.streak_days ?? 0) > 0 && (
              <span title="Ketma-ket kunlar" className="hidden items-center gap-1.5 px-2 font-mono font-bold lg:flex">
                <Flame className="size-4 fill-marker" aria-hidden="true" />
                {user.streak_days} kun
              </span>
            )}
            {plan
              ? <Link to="/pricing" className="flex min-h-11 items-center whitespace-nowrap rounded-xl bg-marker-soft px-3 text-sm font-bold text-ink">{plan}</Link>
              : <NavLink to="/pricing" className="px-2 md:hidden">{t('nav.pricing')}</NavLink>}
            {isAdmin && (
              <Link to="/admin" title="Admin" aria-label="Admin" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold text-red hover:bg-red-soft">
                <ShieldCheck className="size-4" aria-hidden="true" />
                <span className="max-lg:hidden">Admin</span>
              </Link>
            )}
            <span className="max-md:hidden"><Button to="/create" size="sm">{t('nav.create')}</Button></span>
            <Link to="/profile" title={user.displayName || t('nav.profile')} aria-label={t('nav.profile')} className="flex size-11 shrink-0 items-center justify-center rounded-full">
              {user.photoURL
                ? <img src={user.photoURL} alt="" className="size-10 rounded-full object-cover" />
                : <span className="flex size-10 items-center justify-center rounded-full bg-block font-bold text-on-block">{(user.displayName?.[0] || 'Q').toUpperCase()}</span>}
            </Link>
            <button type="button" onClick={logout} title={t('nav.logout')} aria-label={t('nav.logout')} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-3 hover:bg-red-soft hover:text-red max-lg:hidden">
              <LogOut className="size-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
