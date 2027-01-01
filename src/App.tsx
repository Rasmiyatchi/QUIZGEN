import React, { Suspense, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import PageLoading from './components/PageLoading';
import { lazyPage } from './lib/lazy-page';
import { loginPath } from './lib/return-to';
import { isTma } from './tma/sdk';
import { TMAProvider } from './tma/TMAProvider';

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
const Room = lazyPage(() => import('./pages/Room'));
const Rooms = lazyPage(() => import('./pages/Rooms'));
const Pricing = lazyPage(() => import('./pages/Pricing'));
const Admin = lazyPage(() => import('./pages/Admin'));
const Library = lazyPage(() => import('./pages/Library'));
const LibrarySection = lazyPage(() => import('./pages/LibrarySection'));
const PublicQuiz = lazyPage(() => import('./pages/PublicQuiz'));
const CreateQuiz = lazyPage(() => import('./pages/CreateQuiz'));
const Profile = lazyPage(() => import('./pages/Profile'));
const NotFound = lazyPage(() => import('./pages/NotFound'));
const Terms = lazyPage(() => import('./pages/legal/Terms'));
const Privacy = lazyPage(() => import('./pages/legal/Privacy'));
const Refund = lazyPage(() => import('./pages/legal/Refund'));
const Contacts = lazyPage(() => import('./pages/legal/Contacts'));
const About = lazyPage(() => import('./pages/legal/About'));
/** Mini App'ning bosh sahifasi */
const AppHome = lazyPage(() => import('./tma/AppHome'));
// Komponentlar ko'rgazmasi: build paytida bu shart `false` bo'ladi va fayl productionga umuman kirmaydi
const UiPage = import.meta.env.DEV ? lazyPage(() => import('./dev/UiPage')) : null;

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoading />;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  return <>{children}</>;
}

/** Bosh sahifa: mehmonga landing, kirgan odamga kabinet. Mini App'ning o'z bosh sahifasi bor. */
function HomeRoute() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoading />;
  if (!user) return <Landing />;
  return isTma() ? <AppHome /> : <Home />;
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

/** Bot tugmalari va t.me havolalari ochadigan /create?review=<id> tekshirish sahifasiga olib boradi */
function CreateRoute() {
  const review = new URLSearchParams(useLocation().search).get('review');
  return review ? <Navigate to={`/review/${encodeURIComponent(review)}`} replace /> : <CreateQuiz />;
}

function Pages() {
  // Bo'lim almashsa, "Yuklanmoqda" darhol chiqadi: sekin internetda bosilgani bilinmay qolmasin
  const section = useLocation().pathname.split('/')[1];
  return (
    <Suspense key={section} fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={isTma() ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/" element={<HomeRoute />} />
        <Route path="/create" element={<ProtectedRoute><CreateRoute /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
        <Route path="/review/:quizId" element={<ProtectedRoute><Review /></ProtectedRoute>} />
        <Route path="/quiz/:quizId" element={<ProtectedRoute><Quiz key="quiz" /></ProtectedRoute>} />
        <Route path="/mistakes" element={<ProtectedRoute><Quiz key="mistakes" /></ProtectedRoute>} />
        <Route path="/editor/:quizId" element={<ProtectedRoute><Editor /></ProtectedRoute>} />
        <Route path="/flashcards/:quizId" element={<ProtectedRoute><Flashcards /></ProtectedRoute>} />
        <Route path="/result/:resultId" element={<ProtectedRoute><Result /></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute><History /></ProtectedRoute>} />
        <Route path="/rooms" element={<ProtectedRoute><Rooms /></ProtectedRoute>} />
        <Route path="/room/:roomId" element={<ProtectedRoute><Room /></ProtectedRoute>} />
        <Route path="/library" element={<Library />} />
        <Route path="/library/:otm/:fan" element={<LibrarySection />} />
        <Route path="/library/:otm" element={<Navigate to="/library" replace />} />
        {/* Taklif havolasi (startapp=ref_…): kim taklif qilganini server kirish paytida yozib oladi */}
        <Route path="/ref/:code" element={<Navigate to="/" replace />} />
        <Route path="/q/:slug" element={<PublicQuiz />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/admin" element={<ProtectedRoute><Admin /></ProtectedRoute>} />
        {/* Ochiq huquqiy sahifalar */}
        <Route path="/oferta" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/refund" element={<Refund />} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/about" element={<About />} />
        {UiPage && <Route path="/ui" element={<UiPage />} />}
        {/* 404 sahifa */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <ScrollToTop />
            <TMAProvider>
              <div className="flex min-h-app flex-col overflow-x-clip tma:pt-safe">
                <Navbar />
                <main className="w-full flex-1">
                  <Pages />
                </main>
                <BottomNav />
              </div>
            </TMAProvider>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
