import { useToast } from '../components/Toast';
import { useI18n } from '../lib/i18n';
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Link, Navigate } from 'react-router-dom';
import { 
  Sparkles, Send, CheckCircle2, ShieldCheck, 
  ArrowRight, RefreshCw, Smartphone, KeyRound, ExternalLink, Zap
} from 'lucide-react';
import { cn } from '../lib/utils';
import { resolveNext } from '../lib/return-to';
import Logo from '../components/Logo';
import { Marked } from '../components/ui/Marked';

// S3: Demo faqat dev muhitida ko'rsatiladi (import.meta.env.DEV — Vite)
const IS_DEV = import.meta.env.DEV;

export default function Login() {
  const toast = useToast();
  const { t } = useI18n();
  const { user, loginWithTelegramWidget, loginWithTelegramUser, loginDemo } = useAuth();
  // Mehmon qayerdan kelgan bo'lsa, kirgach o'sha yerga qaytadi
  const [next] = useState(() => resolveNext(window.location.search, window.location.hash));
  const [botUsername, setBotUsername] = useState('');
  const [botReady, setBotReady] = useState(true);
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [botUrl, setBotUrl] = useState('');
  const [loginProblem, setLoginProblem] = useState('');
  const [waitingForAuth, setWaitingForAuth] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [demoName, setDemoName] = useState('');
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const pollTimerRef = useRef<any>(null);

  useEffect(() => {
    fetch('/api/config')
      .then(res => res.json())
      .then(data => {
        setBotReady(Boolean(data.hasTelegramBot));
        if (data.hasTelegramBot && data.telegramBotUsername) setBotUsername(data.telegramBotUsername);
      })
      .catch(() => {});
  }, []);

  // Vidjet natijasi: Telegram foydalanuvchini /login#tg?id=…&hash=… manziliga qaytaradi.
  // '#' dan keyingi qism serverga (va uning loglariga) yuborilmaydi; imzoni server tekshiradi.
  useEffect(() => {
    if (user) return;
    const consume = () => {
      if (!window.location.hash.startsWith('#tg?')) return;
      const widgetData = Object.fromEntries(new URLSearchParams(window.location.hash.slice(4)));
      window.history.replaceState(null, '', window.location.pathname);
      loginWithTelegramWidget(widgetData).catch(err => toast.error(`${t('login.error')}: ${err.message}`));
    };
    consume();
    window.addEventListener('hashchange', consume);
    return () => window.removeEventListener('hashchange', consume);
  }, [user]);

  // Telegram Login Widget yuklash. data-onauth ishlatilmaydi: u eval talab qiladi va CSP uni to'sadi.
  useEffect(() => {
    if (user || !botUsername) return;

    if (widgetContainerRef.current) {
      widgetContainerRef.current.innerHTML = '';
      const script = document.createElement('script');
      script.src = 'https://telegram.org/js/telegram-widget.js?22';
      script.setAttribute('data-telegram-login', botUsername);
      script.setAttribute('data-size', 'large');
      script.setAttribute('data-radius', '16');
      script.setAttribute('data-auth-url', `${window.location.origin}/login#tg`);
      script.setAttribute('data-request-access', 'write');
      script.async = true;
      widgetContainerRef.current.appendChild(script);
    }
  }, [botUsername, user]);

  // Telegram orqali 1-bosishda kirish tokenini olish
  const stopPolling = () => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = null;
    setWaitingForAuth(false);
  };

  const startTelegramDeepLinkAuth = async () => {
    stopPolling();
    setLoginProblem('');
    setBotUrl('');
    setShowTelegramModal(true);
    try {
      const res = await fetch('/api/auth/telegram-code', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.token || !data.botUrl) throw new Error(data.error || "Kirish havolasini olib bo'lmadi.");
      setBotUrl(data.botUrl);
      setWaitingForAuth(true);

      let finishing = false;
      const timer = setInterval(async () => {
        if (finishing) return;
        try {
          // Kutish paytida faqat holat so'raladi; secret shu brauzerda turadi va bir marta, tasdiqdan keyin yuboriladi
          const { status } = await (await fetch(`/api/auth/check-login-code?token=${data.token}`)).json();
          if (pollTimerRef.current !== timer || finishing) return;
          if (status === 'rejected' || status === 'expired' || status === 'invalid') {
            stopPolling();
            setBotUrl('');
            setLoginProblem(status === 'rejected' ? "Kirish Telegram'da rad etildi." : "So'rov muddati tugadi.");
            return;
          }
          if (status !== 'authorized') return;

          finishing = true;
          const loginRes = await fetch('/api/auth/check-login-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: data.token, secret: data.secret })
          });
          const loginData = await loginRes.json();
          stopPolling();
          if (loginData.authorized && loginData.user) loginWithTelegramUser(loginData);
          else {
            setBotUrl('');
            setLoginProblem(loginData.error || "Kirib bo'lmadi. Qaytadan urinib ko'ring.");
          }
        } catch {
          finishing = false; // tarmoq uzildi — keyingi safar yana so'raymiz
        }
      }, 1500);
      pollTimerRef.current = timer;
    } catch (err: any) {
      stopPolling();
      setLoginProblem(err.message);
    }
  };

  useEffect(() => stopPolling, []);

  if (user) return <Navigate to={next} replace />;

  return (
    <div className="flex flex-col min-h-app text-ink relative overflow-hidden">

      {/* Landing Navbar */}
      <header className="h-[76px] flex items-center justify-between px-6 md:px-12 z-30 sticky top-0 bg-paper border-b border-line">
         <Link to="/" className="rounded-xl"><Logo /></Link>

         <div className="flex items-center gap-3">
           {/* S3: Demo tugmasi faqat development muhitida */}
           {import.meta.env.DEV && (
             <button 
               onClick={() => setShowDemoModal(true)}
               className="text-sm font-bold text-ink-3 hover:text-ink px-3 py-1.5 rounded-full transition-colors min-h-11"
             >
               Sinov hisobi
             </button>
           )}
           <button 
             onClick={startTelegramDeepLinkAuth}
             disabled={!botReady}
             className="disabled:opacity-50 text-sm font-bold bg-pen text-on-pen px-5 py-2.5 rounded-full transition-colors flex items-center gap-2 min-h-11"
           >
             <Send className="w-3.5 h-3.5" />
             Kirish
           </button>
         </div>
      </header>

      {/* Hero Section */}
      <section className="pt-12 pb-16 md:pt-20 md:pb-24 px-4 flex flex-col items-center text-center max-w-4xl mx-auto relative z-10">
         
         <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-bold mb-8">
           <Sparkles className="w-4 h-4 text-link" /> Rasmiy Telegram Tizimi & HEMIS Model
         </div>
         
         <h1 className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight text-ink mb-6 leading-[1.1] max-w-3xl">
           HEMIS Testlarini <br />
           <Marked>imtihon</Marked> ko'rinishida yeching
         </h1>
         
         <p className="text-base sm:text-base md:text-lg text-ink-2 mb-10 max-w-xl mx-auto font-medium leading-relaxed">
           O'qituvchi bergan HEMIS faylini yuklang (.docx, .txt, .pdf). Fayl yuklash va test yechish bepul.
         </p>

         {/* Strict Telegram Login Block */}
         <div className="flex flex-col items-center justify-center gap-4 w-full max-w-sm px-4">
           
           {!botReady && (
             <p role="alert" className="text-sm text-ink text-center">
               Telegram orqali kirish hozircha yoqilmagan. Birozdan keyin qayta kirib ko'ring.
             </p>
           )}

           {/* Asosiy Telegram bilan kirish tugmasi */}
           <button 
             onClick={startTelegramDeepLinkAuth}
             disabled={!botReady}
             className="w-full disabled:opacity-50 py-4 px-6 bg-pen text-on-pen rounded-btn font-bold text-sm transition-colors flex items-center justify-center gap-2.5 min-h-11"
           >
             <Send className="w-4 h-4" />
             Telegram Orqali 1 Bosishda Kirish
           </button>

           {/* Rasmiy Telegram Vidjeti (Alternativ) */}
           <div hidden={!botUsername} className="flex flex-col items-center gap-1.5 w-full">
             <div className="text-sm text-ink-3 font-bold flex items-center gap-2">
               <span className="w-8 h-px bg-line"></span>
               yoki vidjet orqali
               <span className="w-8 h-px bg-line"></span>
             </div>
             <div ref={widgetContainerRef} className="flex justify-center min-h-[46px] my-1"></div>
           </div>

           <p className="text-sm text-ink-3 font-semibold flex items-center gap-1.5">
             <ShieldCheck className="w-4 h-4 text-green" />
             Parol kerak emas: kirishni Telegram'da o'zingiz tasdiqlaysiz
           </p>
         </div>

         {/* Mockup Preview Card */}
         <div className="w-full max-w-xl mt-12 bg-paper border rounded-card p-6 border-line relative overflow-hidden text-left">
           <div className="flex items-center justify-between pb-4 border-b border-line mb-4">
             <div className="flex items-center gap-2">
               <span className="w-3 h-3 rounded-full bg-red-line"></span>
               <span className="w-3 h-3 rounded-full bg-marker"></span>
               <span className="w-3 h-3 rounded-full bg-green-solid"></span>
               <span className="text-sm font-bold text-ink-3 ml-2">Falsafa_HEMIS_Test.docx</span>
             </div>
             <span className="text-sm font-bold text-green bg-green-soft px-2.5 py-1 rounded-full border border-green-line/40">
               150 ta savol
             </span>
           </div>

           <p className="text-sm text-ink-3 font-bold mb-2"><span className="font-mono">1 / 150</span></p>
           <h4 className="text-sm font-bold text-ink mb-4">Algoritmning qadam-baqadam bajarilishi uning qaysi xossasi?</h4>

           <div className="space-y-2">
             <div className="p-3 bg-paper border border-line rounded-xl text-sm text-ink-2 flex items-center gap-3">
               <span className="w-6 h-6 rounded-lg bg-desk flex items-center justify-center text-sm font-bold">A</span>
               Ommaviylik
             </div>
             <div className="p-3 bg-green-soft border-2 border-green-line rounded-xl text-sm text-green font-bold flex items-center justify-between">
               <div className="flex items-center gap-3">
                 <span className="w-6 h-6 rounded-lg bg-green-solid text-on-pen flex items-center justify-center text-sm font-bold">B</span>
                 Diskretlik
               </div>
               <CheckCircle2 className="w-4 h-4 text-green" />
             </div>
           </div>
         </div>
      </section>

      {/* Telegram Deep-Link Auth Modal */}
      {showTelegramModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 md:p-8 max-w-sm w-full border-pen/30 text-center relative overflow-hidden">

            <div className="w-16 h-16 rounded-card bg-pen-soft border-2 border-pen/30 text-link flex items-center justify-center mx-auto mb-4">
              <Send className="w-8 h-8" />
            </div>

            <h3 className="text-xl font-extrabold text-ink mb-2">Telegram orqali Kirish</h3>
            <p className="text-sm text-ink-2 mb-6 font-medium leading-relaxed">
              Botni oching, <strong>"Boshlash"</strong> ni, so'ng <strong>"Ha, bu men"</strong> ni bosing. Bu sahifa o'zi davom etadi.
            </p>

            {/* Telegram Botga o'tish tugmasi */}
            {botUrl && (
              <a
                href={botUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full py-4 px-6 bg-pen text-on-pen rounded-btn font-bold text-sm transition-colors flex items-center justify-center gap-2 mb-4 min-h-11"
              >
                <ExternalLink className="w-4 h-4" />
                Telegramda Botni Ochish
              </a>
            )}

            {loginProblem && (
              <div className="mb-6" role="alert">
                <p className="text-base text-ink-2 mb-3">{loginProblem}</p>
                <button type="button" onClick={startTelegramDeepLinkAuth} className="min-h-11 px-5 rounded-xl bg-pen text-on-pen text-sm font-bold">
                  Qayta urinish
                </button>
              </div>
            )}

            {/* Polling Spinner Indicator */}
            {waitingForAuth && (
              <div className="flex items-center justify-center gap-2 text-sm text-ink-3 mb-6">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-link" />
                <span>Telegramdan tasdiqlash kutilmoqda...</span>
              </div>
            )}

            <button
              onClick={() => {
                setShowTelegramModal(false);
                stopPolling();
              }}
              className="text-sm font-bold text-ink-3 hover:text-ink"
            >
              Bekor qilish
            </button>

          </div>
        </div>
      )}

      {/* Demo Tester Modal */}
      {showDemoModal && (
        <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4">
          <div className="bg-paper border rounded-card p-7 md:p-8 max-w-sm w-full border-line text-center">
             <div className="w-14 h-14 rounded-btn bg-pen-soft border border-pen/30 text-link flex items-center justify-center mx-auto mb-4">
               <Zap className="w-7 h-7" />
             </div>
             <h3 className="text-xl font-extrabold text-ink mb-2">Sinov Hisobi Bilan Kirish</h3>
             <p className="text-sm text-ink-3 mb-6 font-medium">
               Dastur imkoniyatlarini tekshirish uchun ismingizni kiriting va darhol tizimga o'ting:
             </p>

             <input 
               type="text" 
               placeholder="Ismingiz (masalan: Alisher)"
               value={demoName}
               onChange={(e) => setDemoName(e.target.value)}
               className="w-full bg-paper border border-line rounded-btn px-4 py-3 text-sm text-ink focus:border-pen mb-4"
             />

             <button
               onClick={() => {
                 loginDemo(demoName.trim() || 'Talaba (Sinov)');
                 setShowDemoModal(false);
               }}
               className="w-full py-4 bg-pen text-on-pen font-bold text-sm rounded-btn mb-3"
             >
               Kirish
             </button>

             <button
               onClick={() => setShowDemoModal(false)}
               className="text-sm font-bold text-ink-3 hover:text-ink"
             >
               Orqaga
             </button>
          </div>
        </div>
      )}

    </div>
  );
}
