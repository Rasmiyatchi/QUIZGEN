import React, { Suspense, useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import PageLoading from './components/PageLoading';
import { initTMA } from './lib/telegram-tma';
import { applyTelegramTheme, useTelegramBackButton } from './lib/tma-hooks';
import { lazyPage } from './lib/lazy-page';
import { loginPath } from './lib/return-to';
import { startParamToPath } from '../shared/start-param';

// Har sahifa o'z faylida: mehmon bosh sahifani ochganda admin panel yuklanmaydi
const Landing = lazyPage(() => import('./pages/Landing'));
const Home = lazyPage(() => import('./pages/Home'));
const Login = lazyPage(() => import('./pages/Login'));
const Quiz = lazyPage(() => import('./pages/Quiz'));
const Review = lazyPage(() => import('./pages/Review'));
const Result = lazyPage(() => import('./pages/Result'));
const History = lazyPage(() => import('./pages/History'));
const Editor = lazyPage(() => import('./pages/Editor'));
const Flashcards = lazyPage(() => import('./pages/Flashcards'));
const Pricing = lazyPage(() => import('./pages/Pricing'));
const Admin = lazyPage(() => import('./pages/Admin'));
const Library = lazyPage(() => import('./pages/Library'));
const PublicQuiz = lazyPage(() => import('./pages/PublicQuiz'));
const CreateQuiz = lazyPage(() => import('./pages/CreateQuiz'));
const Profile = lazyPage(() => import('./pages/Profile'));
const NotFound = lazyPage(() => import('./pages/NotFound'));
const Terms = lazyPage(() => import('./pages/legal/Terms'));
const Privacy = lazyPage(() => import('./pages/legal/Privacy'));
const Refund = lazyPage(() => import('./pages/legal/Refund'));
const Contacts = lazyPage(() => import('./pages/legal/Contacts'));
// Komponentlar ko'rgazmasi: build paytida bu shart `false` bo'ladi va fayl productionga umuman kirmaydi
const UiPage = import.meta.env.DEV ? lazyPage(() => import('./dev/UiPage')) : null;

/** Mini App havolasi: t.me/<bot>?startapp=q_<slug> | quiz_<id> | review_<id> (faqat bir marta, bosh sahifada). */
function StartParamRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    try {
      const param: string | undefined = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param;
      const done = sessionStorage.getItem('startParamHandled');
      const path = startParamToPath(param);
      if (path && !done && location.pathname === '/') {
        sessionStorage.setItem('startParamHandled', '1');
        navigate(path, { replace: true });
      }
    } catch {
      /* sessionStorage mavjud emas — e'tiborsiz */
    }
  }, []);
  return null;
}

/** Telegram Mini App: BackButton (bosh sahifadan boshqa joyda ko'rinadi) va themeParams. */
function TmaChrome() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => applyTelegramTheme(), []);
  useTelegramBackButton(location.pathname !== '/' && location.pathname !== '/login', () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  });
  return null;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoading />;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  return <>{children}</>;
}

/** Bosh sahifa: mehmonga landing, kirgan odamga kabinet. */
function HomeRoute() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoading />;
  return user ? <Home /> : <Landing />;
}

/** Yangi sahifa tepasidan ochiladi. "Orqaga" bosilganda brauzer eski joyini o'zi tiklaydi. */
function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Pages() {
  // Bo'lim almashsa, "Yuklanmoqda" darhol chiqadi: sekin internetda bosilgani bilinmay qolmasin
  const section = useLocation().pathname.split('/')[1];
  return (
    <Suspense key={section} fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<HomeRoute />} />
        <Route path="/create" element={<ProtectedRoute><CreateQuiz /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
        <Route path="/review/:quizId" element={<ProtectedRoute><Review /></ProtectedRoute>} />
        <Route path="/quiz/:quizId" element={<ProtectedRoute><Quiz key="quiz" /></ProtectedRoute>} />
        <Route path="/mistakes" element={<ProtectedRoute><Quiz key="mistakes" /></ProtectedRoute>} />
        <Route path="/editor/:quizId" element={<ProtectedRoute><Editor /></ProtectedRoute>} />
        <Route path="/flashcards/:quizId" element={<ProtectedRoute><Flashcards /></ProtectedRoute>} />
        <Route path="/result/:resultId" element={<ProtectedRoute><Result /></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute><History /></ProtectedRoute>} />
        <Route path="/library" element={<Library />} />
        <Route path="/q/:slug" element={<PublicQuiz />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/admin" element={<ProtectedRoute><Admin /></ProtectedRoute>} />
        {/* Ochiq huquqiy sahifalar */}
        <Route path="/oferta" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/refund" element={<Refund />} />
        <Route path="/contacts" element={<Contacts />} />
        {UiPage && <Route path="/ui" element={<UiPage />} />}
        {/* 404 sahifa */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  useEffect(() => {
    initTMA();
  }, []);

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <StartParamRedirect />
            <TmaChrome />
            <ScrollToTop />
            <div className="flex min-h-app flex-col overflow-x-clip">
              <Navbar />
              <main className="w-full flex-1">
                <Pages />
              </main>
              <BottomNav />
            </div>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
