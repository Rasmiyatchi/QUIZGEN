import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ExternalLink, Loader2, Send } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAppConfig } from '../lib/app-config';
import { resolveNext } from '../lib/return-to';
import Logo from '../components/Logo';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Marked } from '../components/ui/Marked';
import { Ticket } from '../components/ui/Ticket';

/** /login — parolsiz: kirishni odam botda o'zi tasdiqlaydi. Kirgach, kelgan joyiga qaytadi. */
export default function Login() {
  const toast = useToast();
  const { user, loginWithTelegramWidget, loginWithTelegramUser } = useAuth();
  const config = useAppConfig();
  // Mehmon qayerdan kelgan bo'lsa, kirgach o'sha yerga qaytadi
  const [next] = useState(() => resolveNext(window.location.search, window.location.hash));
  const [phase, setPhase] = useState<'idle' | 'starting' | 'waiting'>('idle');
  const [botUrl, setBotUrl] = useState('');
  const [problem, setProblem] = useState('');
  /** Vidjet yuklanmasa (Telegram to'silgan tarmoq), bo'sh joy qolmaydi */
  const [widgetReady, setWidgetReady] = useState(false);
  const widget = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  // Server javob bermasa ham tugma ochiq turadi: bosilganda aniq xato chiqadi
  const botReady = !config || config.hasTelegramBot;
  const botName = config?.hasTelegramBot ? config.telegramBotUsername : '';

  // Vidjet natijasi: Telegram foydalanuvchini /login#tg?id=…&hash=… manziliga qaytaradi.
  // '#' dan keyingi qism serverga (va uning loglariga) yuborilmaydi; imzoni server tekshiradi.
  useEffect(() => {
    if (user) return;
    const consume = () => {
      if (!window.location.hash.startsWith('#tg?')) return;
      const data = Object.fromEntries(new URLSearchParams(window.location.hash.slice(4)));
      window.history.replaceState(null, '', window.location.pathname);
      loginWithTelegramWidget(data).catch((e) => toast.error(`Kirib bo'lmadi: ${e.message}`));
    };
    consume();
    window.addEventListener('hashchange', consume);
    return () => window.removeEventListener('hashchange', consume);
  }, [user]);

  // Telegram Login Widget. data-onauth ishlatilmaydi: u eval talab qiladi va CSP uni to'sadi.
  useEffect(() => {
    if (user || !botName || !widget.current) return;
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.onload = () => setWidgetReady(true);
    for (const [k, v] of Object.entries({ login: botName, size: 'large', radius: '14', 'auth-url': `${window.location.origin}/login#tg` })) script.setAttribute(k === 'login' ? 'data-telegram-login' : `data-${k}`, v);
    script.setAttribute('data-request-access', 'write');
    widget.current.replaceChildren(script);
  }, [botName, user]);

  const stop = () => { window.clearInterval(timer.current); timer.current = undefined; };
  useEffect(() => stop, []);
  const fail = (text: string) => { stop(); setPhase('idle'); setBotUrl(''); setProblem(text); };

  const start = async () => {
    stop();
    setProblem('');
    setPhase('starting');
    try {
      const res = await fetch('/api/auth/telegram-code', { method: 'POST' }).catch(() => { throw new Error('Internet uzildi. Ulanishni tekshiring.'); });
      const code = await res.json().catch(() => ({}));
      if (!res.ok || !code.token || !code.botUrl) throw new Error(code.error || "Kirish havolasini olib bo'lmadi.");
      setBotUrl(code.botUrl);
      setPhase('waiting');

      let finishing = false;
      const id = window.setInterval(async () => {
        if (finishing) return;
        try {
          // Kutish paytida faqat holat so'raladi; secret shu brauzerda turadi va bir marta, tasdiqdan keyin yuboriladi
          const { status } = await (await fetch(`/api/auth/check-login-code?token=${code.token}`)).json();
          if (timer.current !== id || finishing) return;
          if (status === 'rejected') return fail("Kirish Telegram'da rad etildi.");
          if (status === 'expired' || status === 'invalid') return fail("Vaqt o'tib ketdi, havola eskirdi.");
          if (status !== 'authorized') return;
          finishing = true;
          const done = await fetch('/api/auth/check-login-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: code.token, secret: code.secret }),
          });
          const data = await done.json();
          if (data.authorized && data.user) { stop(); loginWithTelegramUser(data); } else fail(data.error || "Kirib bo'lmadi.");
        } catch {
          finishing = false; // tarmoq uzildi, keyingi safar yana so'raymiz
        }
      }, 1500);
      timer.current = id;
    } catch (e: any) {
      fail(e.message);
    }
  };

  if (user) return <Navigate to={next} replace />;

  return (
    <div className="flex min-h-app flex-col bg-paper bg-grid-paper pt-safe pb-safe">
      <header className="mx-auto flex min-h-21 w-full max-w-[1240px] items-center justify-between gap-4 px-[clamp(16px,3vw,40px)]">
        <Link to="/" aria-label="QUIZGEN, bosh sahifa" className="flex min-h-11 items-center rounded-xl"><Logo /></Link>
        {import.meta.env.DEV && <DemoLogin />}
      </header>
      <div className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:items-center sm:pt-0">
        <Ticket title="Kirish" aside="Telegram" className="w-full max-w-[520px]">
          <h1 className="text-[clamp(28px,5vw,38px)] leading-[1.1] font-extrabold tracking-[-0.025em] text-balance">Parol kerak emas, <Marked>Telegram</Marked> yetadi</h1>
          <ol className="mt-5 flex flex-col gap-2 text-[17px] text-ink-2">
            {["Bot ochiladi, «Boshlash»ni bosing.", "«Ha, bu men»ni bosib tasdiqlang.", "Shu sahifaga qayting, u o'zi davom etadi."].map((text, i) => (
              <li key={text} className="flex gap-3"><span aria-hidden="true" className="w-4 shrink-0 font-mono font-bold text-ink">{i + 1}</span>{text}</li>
            ))}
          </ol>
          <div aria-live="polite" className="mt-6.5 flex flex-col gap-3">
            {problem && <p role="alert" className="font-semibold text-red">{problem}</p>}
            {!botReady && <p role="alert" className="font-semibold">Telegram orqali kirish hozircha yoqilmagan. Keyinroq qayta kirib ko'ring.</p>}
            {phase === 'waiting' ? (
              <>
                <Button size="lg" href={botUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-5" aria-hidden="true" />Botni ochish</Button>
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                  <span className="flex items-center gap-2 text-ink-2"><Loader2 className="size-5 animate-spin text-link" aria-hidden="true" />Tasdiqlashingizni kutyapmiz</span>
                  <button type="button" onClick={() => { stop(); setPhase('idle'); }} className="min-h-11 font-bold text-link">Bekor qilish</button>
                </div>
              </>
            ) : (
              <Button size="lg" loading={phase === 'starting'} disabled={!botReady} onClick={start}>{phase === 'idle' && <Send className="size-5" aria-hidden="true" />}{problem ? 'Qayta urinish' : 'Telegram orqali kirish'}</Button>
            )}
          </div>
          {botName && phase !== 'waiting' && (
            <div hidden={!widgetReady} className="mt-6 border-t border-line pt-5">
              <p className="text-ink-3">Brauzerda Telegram'ga kirgan bo'lsangiz:</p>
              <div ref={widget} className="mt-2.5 min-h-10" />
            </div>
          )}
        </Ticket>
      </div>
    </div>
  );
}

/** Faqat ishlab chiqish muhitida (S3): build'ga kirmaydi */
function DemoLogin() {
  const { loginDemo } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <>
      <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>Sinov hisobi</Button>
      {open && (
        <Dialog title="Sinov hisobi bilan kirish" onClose={() => setOpen(false)} actions={<Button size="sm" onClick={() => loginDemo(name.trim() || 'Talaba (Sinov)')}>Kirish</Button>}>
          <label className="block font-semibold text-ink">Ism
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Talaba (Sinov)" className="mt-1.5 w-full rounded-xl border-2 border-line bg-paper px-4 py-2.5" />
          </label>
        </Dialog>
      )}
    </>
  );
}
