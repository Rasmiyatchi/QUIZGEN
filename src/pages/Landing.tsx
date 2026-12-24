import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Pencil, Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { useAppConfig } from '../lib/app-config';
import { periodNote, som, usePlans } from '../lib/plans';
import Logo from '../components/Logo';
import { AnswerOption, type AnswerState } from '../components/ui/AnswerOption';
import { Button } from '../components/ui/Button';
import { Marked } from '../components/ui/Marked';
import { Ticket } from '../components/ui/Ticket';

const WRAP = 'mx-auto w-full max-w-[1240px] px-[clamp(16px,3vw,40px)]';
const H2 = 'text-[clamp(32px,4.4vw,56px)] leading-[1.06] font-extrabold tracking-[-0.025em] text-balance';
/** Matn ichidagi to'g'ri javob belgisi (sarlavhadagi marker emas) */
const KEY = 'bg-marker/60 px-0.5 font-bold text-ink';

export default function Landing() {
  return (
    <div className="bg-paper text-[17px] leading-[1.55] text-ink">
      <div className="bg-grid-paper pt-safe">
        <div className={WRAP}>
          <div className="border-l-[1.5px] border-red-line/45 pl-[clamp(14px,3vw,40px)]">
            <Header />
            <Hero />
          </div>
        </div>
      </div>
      <Modes />
      <Formats />
      <Sharing />
      <Plans />
      <Faq />
      <section className="bg-marker py-[clamp(48px,6vw,88px)] text-on-marker">
        <div className={cn(WRAP, 'flex flex-wrap items-center justify-between gap-x-12 gap-y-7')}>
          <h2 className="flex-[1_1_280px] text-[clamp(36px,6vw,80px)] leading-[1.02] font-extrabold tracking-[-0.03em] text-balance">Fayl telefoningizda turibdi</h2>
          <Button to="/create" variant="dark" size="lg" className="min-h-16 rounded-2xl px-8.5 text-[19px]">Fayl yuklash</Button>
        </div>
      </section>
      <footer className="bg-block text-on-block-2">
        <div className={cn(WRAP, 'flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-8 text-[15px]')}>
          <span>© {new Date().getFullYear()} QUIZGEN</span>
          <nav aria-label="Huquqiy" className="flex flex-wrap gap-x-6.5">
            {[['/oferta', 'Oferta'], ['/privacy', 'Maxfiylik'], ['/refund', 'Pulni qaytarish'], ['/contacts', 'Aloqa']].map(([to, label]) => (
              <Link key={to} to={to} className="flex min-h-11 min-w-11 items-center text-on-block hover:underline">{label}</Link>
            ))}
          </nav>
        </div>
        <div className="pb-safe" />
      </footer>
    </div>
  );
}

function Header() {
  const link = 'flex min-h-11 items-center hover:text-link';
  return (
    <header className="flex min-h-21 items-center justify-between gap-5">
      <Link to="/" aria-label="QUIZGEN, bosh sahifa" className="flex min-h-11 items-center rounded-xl"><Logo /></Link>
      <nav aria-label="Asosiy" className="hidden items-center gap-5 text-base font-semibold md:flex lg:gap-7.5">
        <a href="#rejimlar" className={link}>Qanday ishlaydi</a>
        <Link to="/library" className={link}>Kutubxona</Link>
        <Link to="/pricing" className={link}>Tariflar</Link>
        <a href="#savollar" className={link}>Savollar</a>
      </nav>
      <Button to="/login" variant="outline" size="sm" className="rounded-xl border-ink px-5">Kirish</Button>
    </header>
  );
}

function Hero() {
  const config = useAppConfig();
  const bot = config?.hasTelegramBot ? config.telegramBotUsername : '';
  return (
    <section className="pt-[clamp(28px,4vw,56px)] pb-[clamp(48px,6vw,88px)]">
      <h1 className="text-[clamp(42px,9vw,116px)] leading-none font-extrabold tracking-[-0.035em] text-balance">
        Imtihonni avval <Marked>uyda</Marked> topshiring
      </h1>

      <div className="mt-[clamp(22px,2.6vw,36px)] flex flex-wrap items-end justify-between gap-x-14 gap-y-6">
        <p className="max-w-[580px] flex-[1_1_280px] text-[clamp(17px,1.5vw,20px)] leading-normal text-ink-2">
          O'qituvchi bergan test faylini yuklang. QUIZGEN undan vaqtli imtihon, kartochkalar va shaxsiy xatolar ro'yxatini tuzadi. HEMIS fayllari uchun bepul.
        </p>
        <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3">
          <Button to="/create" size="lg" className="rounded-2xl px-7.5">
            <Upload className="size-5.5" strokeWidth={2.4} aria-hidden="true" />
            Fayl yuklash
          </Button>
          {/* Nomi kelguncha joyi band turadi: matn sakramaydi */}
          {(config === undefined || bot) && (
            <span className={cn('text-[15.5px] leading-tight text-ink-3', !bot && 'invisible')}>
              yoki Telegramda<br />
              <a href={`https://t.me/${bot}`} target="_blank" rel="noopener" className="-my-2 inline-block py-3 font-bold text-link underline">@{bot || 'bot'}</a> ga yuboring
            </span>
          )}
        </div>
      </div>

      <div className="mt-[clamp(36px,4.4vw,64px)] flex flex-wrap items-start justify-between gap-x-6 gap-y-7 min-[1000px]:gap-x-0">
        <FileSheet />
        <div className="hidden w-[150px] shrink-0 flex-col items-center gap-2 pt-32 min-[1000px]:flex">
          <svg width="124" height="70" viewBox="0 0 124 70" fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="stroke-pen">
            <path d="M5 52C24 20 62 8 112 30" /><path d="M95 12c6 6 11 12 17 18-9 1-16 4-23 9" />
          </svg>
          <span className="text-center font-mono text-sm leading-snug font-bold text-link">soniyalarda,<br />AI'siz</span>
        </div>
        <TryTicket />
      </div>
    </section>
  );
}

function FileSheet() {
  const sep = <div className="text-ink-3">====</div>;
  return (
    <figure className="min-w-0 max-w-[450px] flex-[1_1_270px]">
      <figcaption className="mb-3 text-[15px] font-semibold text-ink-3">Siz yuborgan fayl</figcaption>
      <div className="-rotate-[1.2deg] rounded border border-line bg-paper shadow-[0_18px_40px_-18px_rgb(20_33_61/0.28)]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5.5 py-3 text-sm font-semibold text-ink-3">
          <span className="min-w-0 truncate">Fiziologiya_yakuniy.docx</span><span className="shrink-0 font-mono font-medium">1-bet</span>
        </div>
        <div className="px-5.5 pt-5 pb-6 font-mono text-sm leading-[1.85] text-ink-2">
          <div>Yurak qisqarishini qaysi tugun boshlaydi?</div>
          {sep}
          <div><span className={KEY}>#Sinus-bo'lmacha tuguni</span></div>
          {sep}
          <div>Atrioventrikulyar tugun</div>
          {sep}
          <div>Gis tutami</div>
          {sep}
          <div>Purkinye tolalari</div>
          <div className="text-ink-3">++++</div>
          <div>Eritrotsitlarning asosiy vazifasi nima?</div>
          {sep}
        </div>
      </div>
    </figure>
  );
}

const SAMPLE = ['Atrioventrikulyar tugun', "Sinus-bo'lmacha tuguni", 'Purkinye tolalari', 'Gis tutami'];
const SAMPLE_CORRECT = 1;

/** Namuna savol: bosib ko'riladi, serverga hech narsa yuborilmaydi. */
function TryTicket() {
  const [picked, setPicked] = useState<number | null>(null);
  const state = (i: number): AnswerState => (picked === null ? 'idle' : i === SAMPLE_CORRECT ? 'correct' : i === picked ? 'wrong' : 'idle');
  const feedback = picked === null ? "Fayldagi # belgisi to'g'ri javobni bildiradi."
    : picked === SAMPLE_CORRECT ? "To'g'ri. Keyingi savolga o'tsa bo'ladi."
    : "Xato. Bu savol «Xatolarim» ro'yxatiga tushadi.";
  return (
    <div className="min-w-0 max-w-[540px] flex-[1_1_290px]">
      <p className="mb-3 text-[15px] font-semibold text-ink-3">Siz oladigan imtihon: javobni bosib ko'ring</p>
      <Ticket title="Fiziologiya, yakuniy" aside="chipta 07">
        <div className="-mx-1.5 -my-1.5 sm:-mx-2 sm:-my-2">
          <p className="text-[21px] leading-[1.32] font-bold text-balance">Yurak qisqarishini qaysi tugun boshlaydi?</p>
          <div className="mt-4 flex flex-col gap-2.25">
            {SAMPLE.map((text, i) => (
              <AnswerOption
                key={text}
                letter={"ABCD"[i]}
                state={state(i)}
                disabled={picked !== null}
                onSelect={() => setPicked(i)}
                className="min-h-13 rounded-[13px] border-[1.5px] px-3.5 py-1.5 text-[16.5px]"
              >
                {text}
              </AnswerOption>
            ))}
          </div>
          <div aria-live="polite" className="mt-4 flex min-h-12 items-center justify-between gap-3.5 text-[15px] leading-snug text-ink-2">
            <span>{feedback}</span>
            {picked !== null && <Button variant="quiet" size="sm" className="-mr-3 shrink-0 px-3 text-[15px]" onClick={() => setPicked(null)}>Qaytadan</Button>}
          </div>
        </div>
      </Ticket>
    </div>
  );
}

function Modes() {
  const row = 'rounded-[10px] border-[1.5px] px-3 py-2 text-sm';
  return (
    <section id="rejimlar" className="border-y border-line bg-desk py-[clamp(52px,6.4vw,96px)]">
      <div className={WRAP}>
        <h2 className={H2}>Bitta savol, to'rt xil mashq</h2>
        <div className="mt-[clamp(26px,3vw,44px)] grid grid-cols-1 gap-px overflow-hidden rounded-[22px] border border-line bg-line min-[600px]:grid-cols-2 min-[1100px]:grid-cols-4">
          <Mode title="Imtihon" aside="24:10" text="Vaqt ketadi, to'g'ri javob esa faqat oxirida ochiladi. Xuddi auditoriyadagidek.">
            <span className={cn(row, 'border-line')}>Atrioventrikulyar tugun</span>
            <span className={cn(row, 'border-pen bg-pen-soft font-semibold')}>Sinus-bo'lmacha tuguni</span>
            <span className={cn(row, 'border-line')}>Gis tutami</span>
          </Mode>
          <Mode title="O'rganish" text="Har bir javobdan keyin darhol natija ko'rinadi. Shoshmasdan, birinchi o'qish uchun.">
            <span className={cn(row, 'border-line')}>Atrioventrikulyar tugun</span>
            <span className={cn(row, 'flex items-center justify-between border-green-line bg-green-soft font-semibold')}>Sinus-bo'lmacha tuguni<Check className="size-4.5 text-green" strokeWidth={3} /></span>
            <span className={cn(row, 'border-line')}>Gis tutami</span>
          </Mode>
          <Mode title="Xatolarim" text="Faqat adashgan savollaringiz qaytadi. Bilganingizga vaqt ketmaydi.">
            <span className={cn(row, 'border-red-line bg-red-soft font-semibold line-through decoration-red-line decoration-2')}>Gis tutami</span>
            <span className={cn(row, 'border-dashed border-pen/50 font-semibold text-link')}>Keyingi safar yana so'raymiz</span>
            <span className={cn(row, 'border-dashed border-line text-ink-3')}>To'g'ri topsangiz, o'chadi</span>
          </Mode>
          <Mode title="Kartochkalar" text="Old tomonda savol, orqasida javob. Avtobusda, navbatda yodlash uchun.">
            <span className="relative block h-[138px]">
              <span className="absolute inset-[12px_0_0_14px] rounded-[14px] bg-pen/25" />
              <span className="absolute inset-[0_14px_12px_0] flex items-center justify-center rounded-[14px] bg-block px-4 text-center text-[17px] leading-snug font-bold text-balance text-on-block">Yurak qisqarishini qaysi tugun boshlaydi?</span>
            </span>
          </Mode>
        </div>
      </div>
    </section>
  );
}

function Mode({ title, aside, text, children }: { title: string; aside?: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3.5 bg-paper px-6 pt-6.5 pb-7">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[21px] font-extrabold">{title}</h3>
        {aside && <span aria-hidden="true" className="font-mono text-[15px] font-bold">{aside}</span>}
      </div>
      <div aria-hidden="true" className="flex flex-col gap-1.75">{children}</div>
      <p className="text-base leading-normal text-ink-2">{text}</p>
    </div>
  );
}

function Formats() {
  const rows: [string, ReactNode][] = [
    ['HEMIS belgilari', <>++++ savol ==== <span className={KEY}>#javob</span></>],
    ['Raqam va harflar', <>1. savol A) B) C) <span className={KEY}>Javob: A</span></>],
    ['Wordda qalin harf', <>A) variant <span className={KEY}>B) to'g'ri variant</span></>],
  ];
  return (
    <section className="py-[clamp(52px,6.4vw,96px)]">
      <div className={cn(WRAP, 'flex flex-wrap gap-x-18 gap-y-9')}>
        <div className="max-w-[460px] flex-[1_1_280px]">
          <h2 className={H2}>Faylni qayta terish shart emas</h2>
          <p className="mt-5 text-ink-2">O'qituvchilar testni turlicha belgilaydi. Eng ko'p uchraydigan uch xil yozuvni o'zimiz taniymiz, lotin va kirill harflarida.</p>
        </div>
        <div className="flex min-w-0 flex-[1_1_290px] flex-col min-[900px]:flex-[1_1_440px]">
          {rows.map(([name, code], i) => (
            <div key={name} className={cn('flex flex-wrap items-center gap-x-7 gap-y-1.5 py-4.5', i ? 'border-t border-line' : 'border-t-[1.5px] border-ink')}>
              <b className="flex-[1_1_190px] text-lg">{name}</b>
              <code className="flex-[2_1_260px] font-mono text-[15px] text-ink-2">{code}</code>
            </div>
          ))}
          <div className="mt-2.5 flex items-start gap-3.5 rounded-2xl bg-marker-soft px-5 py-4.5 text-[16.5px] leading-normal">
            <Pencil className="mt-0.5 size-5.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
            <span><b>To'g'ri javob belgilanmagan bo'lsa, taxmin qilmaymiz.</b> Bunday savollarni alohida ko'rsatamiz, siz bir bosishda tuzatasiz.</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Guruh xonasi F8'da ochiladi: hozircha faqat bor narsa yozilgan (havola va test reytingi). */
function Sharing() {
  const rows: [string, number][] = [['Madina', 94], ['Aziza', 88], ['Jasur', 81]];
  return (
    <section className="bg-block bg-grid-paper py-[clamp(56px,7vw,104px)] text-on-block [--qg-grid:rgb(255_255_255/0.05)]">
      <div className={cn(WRAP, 'flex flex-wrap items-center gap-x-18 gap-y-10')}>
        <div className="flex-[1.3_1_290px]">
          <h2 className="text-[clamp(34px,4.7vw,62px)] leading-[1.04] font-extrabold tracking-[-0.03em] text-balance">Bir kishi yuklaydi, butun guruh tayyorlanadi</h2>
          <p className="mt-5.5 max-w-[480px] text-lg text-on-block-2">Guruhda fayl baribir bitta. Havolani Telegram guruhiga tashlang: hamma bir xil testni yechadi, natijalar test reytingida turadi.</p>
        </div>
        <figure className="min-w-0 flex-[1_1_280px]">
          <div className="flex flex-col gap-3.75 rounded-[22px] bg-paper px-6.5 pt-6 pb-6.5 text-ink">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><b className="text-[19px]">Fiziologiya, yakuniy</b><span className="text-[15px] text-ink-3">test reytingi</span></div>
            {rows.map(([name, percent], i) => (
              <div key={name} className="grid grid-cols-[24px_74px_minmax(0,1fr)_50px] items-center gap-3 text-base">
                <span className="font-mono font-bold">{i + 1}</span>
                <b>{name}</b>
                <span aria-hidden="true" className="flex h-3.5 rounded bg-desk"><span className={cn('rounded', i ? 'bg-pen' : 'bg-marker')} style={{ width: `${percent}%` }} /></span>
                <span className="text-right font-mono font-bold">{percent}%</span>
              </div>
            ))}
          </div>
          <figcaption className="mt-3 text-sm text-on-block-2">Namuna. Ismlar va natijalar o'ylab topilgan.</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Plans() {
  const plans = usePlans();
  if (!plans.length) return null;
  return (
    <section className="py-[clamp(56px,6.8vw,100px)]">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <h2 className={cn(H2, 'max-w-[700px] flex-[1_1_290px]')}>Necha kun kerak bo'lsa, shuncha katak</h2>
          <p className="max-w-[420px] flex-[1_1_280px] text-ink-2">Faylni testga aylantirish va yechish bepul. Pullik tariflar kartochkalar, xatolar mashqi va AI uchun.</p>
        </div>
        <ul className="mt-[clamp(26px,3vw,44px)]">
          {plans.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-10 gap-y-4 border-t-[1.5px] border-ink py-6">
              <div className="max-w-[230px] flex-[1_1_190px]">
                <h3 className="text-[22px] font-extrabold">{p.name}</h3>
                <p className="text-base text-ink-3">{p.durationDays} kun, {periodNote(p.durationDays)}</p>
              </div>
              <div aria-hidden="true" className="flex flex-[3_1_280px] flex-wrap gap-1">
                {Array.from({ length: p.durationDays }, (_, i) => (
                  <span key={i} className={cn('size-4.25 rounded', i === p.durationDays - 1 ? 'bg-marker ring-[1.5px] ring-on-marker ring-inset' : 'bg-pen')} />
                ))}
              </div>
              <div className="flex-[0_1_190px]">
                <div className="font-mono text-[23px] font-bold whitespace-nowrap [word-spacing:-0.28em]">{som(p.price)}</div>
                <div className="text-[15px] text-ink-3">kuniga {som(p.price / p.durationDays)}</div>
              </div>
            </li>
          ))}
        </ul>
        <Link to="/pricing" className="mt-3.5 inline-flex min-h-12 items-center font-bold text-link underline">Tariflarni solishtirish</Link>
      </div>
    </section>
  );
}

const FAQ: [string, string][] = [
  ['Test yaratish pullikmi?', "Yo'q. HEMIS formatidagi Word, PDF va matn fayllarini testga aylantirish, imtihon topshirish va natijani ko'rish bepul."],
  ["Bot va sayt bir-biriga bog'langanmi?", "Ha. Ikkalasiga ham bitta Telegram akkaunt bilan kirasiz. Botga yuborgan faylingiz saytda ham ko'rinadi, natijalar va obuna umumiy."],
  ["Qanday to'layman?", "Tarif tanlaganingizda ishlab turgan to'lov usullari chiqadi. Obuna to'lov tasdiqlanishi bilan ochiladi."],
  ["Pulni qaytarib olsa bo'ladimi?", "Texnik nosozlik tufayli xizmat ishlamasa, to'lovdan keyin 7 kun ichida ariza bering, pulingiz qaytariladi."],
];

function Faq() {
  return (
    <section id="savollar" className="border-t border-line bg-desk py-[clamp(52px,6.4vw,92px)]">
      <div className={cn(WRAP, 'flex flex-wrap gap-x-18 gap-y-7')}>
        <h2 className={cn(H2, 'max-w-[360px] flex-[1_1_280px]')}>Ko'p so'raladi</h2>
        <div className="min-w-0 flex-[2_1_290px] border-b border-line min-[900px]:flex-[2_1_480px]">
          {FAQ.map(([q, a], i) => (
            <details key={q} open={i === 0} className={cn('group py-1.5', i ? 'border-t border-line' : 'border-t-[1.5px] border-ink')}>
              <summary className="flex min-h-14 list-none items-center justify-between gap-5 rounded-lg text-[19px] leading-snug font-bold [&::-webkit-details-marker]:hidden">
                {q}
                <span aria-hidden="true" className="font-mono text-[26px] leading-none text-link"><span className="group-open:hidden">+</span><span className="hidden group-open:inline">–</span></span>
              </summary>
              <p className="max-w-[620px] pb-4.5 text-ink-2">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
