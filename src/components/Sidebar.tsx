import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import Logo from './Logo';
import { PLAN_NAMES } from './Navbar';

const TABS: [string, string][] = [['/', 'Daftarim'], ['/library', 'Kutubxona'], ['/rooms', 'Guruhlar'], ['/pricing', 'Tariflar']];

/** Kabinetning chap tomoni: daftar xatcho'plari. Kichik ekranda o'rnini yuqori va pastki menyu bosadi. */
export default function Sidebar() {
  const { user, subscription } = useAuth();
  const { pathname } = useLocation();
  const admin = user?.role === 'admin' || user?.role === 'superadmin';
  return (
    <aside className="w-[217px] shrink-0 max-lg:hidden">
      <div className="sticky top-0 flex min-h-app flex-col gap-6.5 py-6.5 pl-4.5">
        <Link to="/" className="flex min-h-11 items-center pl-3"><Logo /></Link>
        <nav aria-label="Bo'limlar" className="flex flex-col gap-1.5">
          {[...TABS, ...(admin ? [['/admin', 'Admin']] : [])].map(([to, label]) => {
            const active = pathname === to;
            return (
              <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={cn('flex min-h-13 items-center rounded-l-btn px-4', active ? 'bg-paper font-extrabold' : 'mr-2.5 bg-pen/10 font-semibold hover:bg-pen/15')}>{label}</Link>
            );
          })}
        </nav>
        <div className="mt-auto flex pr-2 pl-1.5">
          <Link to="/profile" className="flex min-h-13 min-w-0 flex-1 items-center gap-2.5 rounded-btn px-1.5 hover:bg-pen/10">
            {user?.photoURL
              ? <img src={user.photoURL} alt="" className="size-10 shrink-0 rounded-full object-cover" />
              : <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-block font-bold text-on-block">{(user?.displayName?.[0] || 'Q').toUpperCase()}</span>}
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-bold">{user?.displayName || 'Profil'}</span>
              <span className="block truncate text-[14.5px] text-ink-2">{(subscription?.is_active && PLAN_NAMES[subscription.plan]) || 'Bepul tarif'}</span>
            </span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
