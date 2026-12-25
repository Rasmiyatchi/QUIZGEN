import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth, type SessionProblem } from '../contexts/AuthContext';
import PageLoading from '../components/PageLoading';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Layer, repaintButtons } from './buttons';
import { useBackButton, useReturn } from './hooks';
import { applyTelegramTheme, closeApp, isTma, openUrl } from './sdk';

/** Mini App qobig'i: mavzu, "orqaga" tugmasi, tashqi havolalar va sessiya. Oddiy brauzerda bolalarini o'zini qaytaradi. */
export function TMAProvider({ children }: { children: ReactNode }) {
  return isTma() ? <Shell>{children}</Shell> : <>{children}</>;
}

function Shell({ children }: { children: ReactNode }) {
  const { user, loading, problem, refreshSubscription } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const blocked = !loading && (problem || !user);

  useEffect(() => applyTelegramTheme(repaintButtons), []);
  useBackButton(pathname === '/' || blocked ? null : () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/', { replace: true })), Layer.Shell);
  // To'lov brauzerda o'tadi: qaytganda obuna holati yangilanadi
  useReturn(() => { if (user) refreshSubscription(); });

  // Tashqi havola ilovaning o'zida ochilsa, orqaga yo'l qolmaydi
  useEffect(() => {
    const open = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || e.defaultPrevented || a.hasAttribute('download') || !/^https?:$/.test(a.protocol)) return;
      if (a.origin === window.location.origin && a.target !== '_blank') return;
      e.preventDefault();
      openUrl(a.href);
    };
    document.addEventListener('click', open);
    return () => document.removeEventListener('click', open);
  }, []);

  if (loading) return <PageLoading />;
  return blocked ? <SessionScreen problem={problem ?? 'expired'} /> : <>{children}</>;
}

const TEXT: Record<SessionProblem, string> = {
  expired: 'Ilova uzoq ochiq turibdi. Yopib, qayta oching.',
  banned: 'Hisobingiz bloklangan.',
  offline: "Internet uzildi. Ulanishni tekshirib, qayta urinib ko'ring.",
};

/** Kirish sahifasi o'rnida: Mini App'da odam allaqachon Telegram orqali kirgan */
function SessionScreen({ problem }: { problem: SessionProblem }) {
  const { retry } = useAuth();
  return (
    <main className="flex min-h-app items-center bg-grid-paper px-4 pt-safe pb-safe">
      <EmptyState className="mx-auto w-full max-w-[480px]" title={TEXT[problem]} action={problem === 'offline' ? <Button onClick={retry}>Qayta urinish</Button> : <Button onClick={closeApp}>Yopish</Button>} />
    </main>
  );
}
