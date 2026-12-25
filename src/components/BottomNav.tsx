import { Link, useLocation } from 'react-router-dom';
import { BookOpen, ChartNoAxesColumn, Home, Plus, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';
import { useViewport } from '../tma/hooks';
import { isTma } from '../tma/sdk';
import { FOCUS_PAGES } from './Navbar';

/** Mini App: pastda Telegram tugmasi turadigan sahifalar. Ikkita panel ustma-ust chiqmaydi, orqaga BackButton bor. */
const MAIN_BUTTON_PAGES = /^\/(result|pricing|create|room)(\/|$)/;

/** Telefonda va Mini App'da pastki menyu. O'rtadagi sariq tugma: yangi test. */
export default function BottomNav() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { t } = useI18n();
  // Klaviatura ochilganda menyu uning ustiga chiqib, yozuv maydonini to'sardi
  const { keyboard } = useViewport();
  if (!user || pathname === '/login' || FOCUS_PAGES.test(pathname)) return null;

  if (isTma() && MAIN_BUTTON_PAGES.test(pathname)) return <div aria-hidden="true" className="h-[calc(24px+var(--safe-bottom))]" />;

  const item = (to: string, label: string, Icon: typeof Home) => {
    const active = pathname === to;
    return (
      <Link
        to={to}
        aria-current={active ? 'page' : undefined}
        className={cn('flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl text-xs', active ? 'font-bold text-link' : 'font-semibold text-ink-3')}
      >
        <Icon className="size-5.5" strokeWidth={2.2} aria-hidden="true" />
        {label}
      </Link>
    );
  };

  return (
    <>
      {/* Menyu ostida qolib ketmasligi uchun sahifa oxiridagi joy */}
      <div aria-hidden="true" className="h-24 md:hidden tma:block tma:h-[calc(96px+var(--safe-bottom))]" />
      <nav aria-label="Asosiy menyu" className={cn('fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper pb-safe md:hidden tma:block', keyboard && 'tma:hidden')}>
        <div className="mx-auto grid max-w-[640px] grid-cols-5 items-center px-2 py-1.5">
          {item('/', t('nav.homeShort'), Home)}
          {item('/library', t('nav.library'), BookOpen)}
          <Link
            to="/create"
            aria-label={t('create.title')}
            aria-current={pathname === '/create' ? 'page' : undefined}
            className="-mt-6 flex size-13.5 items-center justify-center justify-self-center rounded-2xl bg-marker text-on-marker ring-5 ring-paper"
          >
            <Plus className="size-6" strokeWidth={2.6} aria-hidden="true" />
          </Link>
          {item('/rooms', t('nav.rooms'), ChartNoAxesColumn)}
          {item('/profile', t('nav.profile'), User)}
        </div>
      </nav>
    </>
  );
}
