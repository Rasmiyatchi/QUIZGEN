/** Komponentlar ko'rgazmasi. Faqat `npm run dev`da: http://localhost:3000/ui (?theme=light yoki ?theme=dark bitta mavzu). */
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Upload } from 'lucide-react';
import Logo from '../components/Logo';
import { useToast } from '../components/Toast';
import { AnswerOption, type AnswerState } from '../components/ui/AnswerOption';
import { Button } from '../components/ui/Button';
import { DayGrid } from '../components/ui/DayGrid';
import { EmptyState } from '../components/ui/EmptyState';
import { IndexCard } from '../components/ui/IndexCard';
import { Marked } from '../components/ui/Marked';
import { QuestionMap, type MapCell } from '../components/ui/QuestionMap';
import { ScoreCircle } from '../components/ui/ScoreCircle';
import { Ticket } from '../components/ui/Ticket';
import { TicketStub } from '../components/ui/TicketStub';

const OPTIONS = ["Sinus-bo'lmacha tuguni", 'Atrioventrikulyar tugun', 'Gis tutami', 'Purkinye tolalari'];
const EXAM: MapCell[] = [
  { state: 'answered' }, { state: 'answered' }, { state: 'answered', flagged: true }, { state: 'empty' },
  { state: 'empty', flagged: true }, { state: 'empty' }, { state: 'empty' }, { state: 'empty' },
];
const STUDY: MapCell[] = [
  { state: 'correct' }, { state: 'wrong' }, { state: 'correct', flagged: true }, { state: 'wrong', flagged: true }, { state: 'empty' }, { state: 'empty' },
];
const SWATCHES = [
  ['bg-desk', 'desk'], ['bg-paper', 'paper'], ['bg-line', 'line'], ['bg-ink', 'ink'], ['bg-ink-2', 'ink-2'], ['bg-ink-3', 'ink-3'],
  ['bg-pen', 'pen'], ['bg-pen-soft', 'pen-soft'], ['bg-marker', 'marker'], ['bg-marker-soft', 'marker-soft'], ['bg-block', 'block'],
  ['bg-red', 'red'], ['bg-red-line', 'red-line'], ['bg-red-soft', 'red-soft'],
  ['bg-green', 'green'], ['bg-green-line', 'green-line'], ['bg-green-solid', 'green-solid'], ['bg-green-soft', 'green-soft'],
];

function Block({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return (
    <section className="space-y-4" data-ui={name}>
      <div>
        <h2 className="text-[22px] font-extrabold tracking-tight">{name}</h2>
        {note && <p className="text-ink-3">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Gallery({ theme }: { theme: 'light' | 'dark' }) {
  const toast = useToast();
  const [picked, setPicked] = useState<number | null>(1);
  const [current, setCurrent] = useState(3);
  const [days, setDays] = useState(18);
  const [saved, setSaved] = useState(true);
  return (
    <div data-theme={theme} className="min-w-0 flex-1 bg-desk bg-grid-paper px-4 py-8 text-ink sm:px-8">
      <div className="mx-auto max-w-[760px] space-y-12">
        <header className="space-y-3">
          <Logo />
          <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-balance sm:text-5xl">Komponentlar: <Marked>{theme === 'dark' ? "qorong'i" : "yorug'"}</Marked></h1>
          <p className="text-ink-2">Onest: matn 16px, sarlavha 800. Gʻ, oʻ, sh, ch va кириллица. <span className="font-mono font-bold">412 savol, 88%, 24:59</span></p>
        </header>

        <Block name="Ranglar">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {SWATCHES.map(([cls, name]) => (
              <div key={name}><div className={`h-12 rounded-xl border border-line ${cls}`} /><span className="text-sm text-ink-3">{name}</span></div>
            ))}
          </div>
        </Block>

        <Block name="Button" note="Bitta ekranda bitta primary. Eng kichigi 44px.">
          {(['primary', 'outline', 'dark', 'quiet'] as const).map((v) => (
            <div key={v} className="flex flex-wrap items-center gap-3">
              <Button variant={v} size="lg"><Upload className="size-5" aria-hidden="true" />{v}</Button>
              <Button variant={v}>o'rta</Button>
              <Button variant={v} size="sm">kichik</Button>
              <Button variant={v} loading>Yuklanmoqda</Button>
              <Button variant={v} disabled>o'chiq</Button>
            </div>
          ))}
        </Block>

        <Block name="Ticket va AnswerOption" note="Variantni bosib ko'ring">
          <Ticket title="Fiziologiya, yakuniy" aside="chipta 07">
            <p className="text-2xl leading-tight font-bold tracking-tight text-balance">Yurak qisqarishini qaysi tugun boshlaydi?</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {OPTIONS.map((o, i) => <AnswerOption key={o} letter={"ABCD"[i]} state={picked === i ? 'selected' : 'idle'} onSelect={() => setPicked(i)}>{o}</AnswerOption>)}
            </div>
          </Ticket>
          <Ticket tone="soft" title="Juda uzun nomli test: Odam anatomiyasi va fiziologiyasi asoslari, 2-kurs, yakuniy nazorat" aside="12">
            <div className="space-y-3">
              {(['idle', 'selected', 'correct', 'wrong'] as AnswerState[]).map((s, i) => <AnswerOption key={s} letter={"ABCD"[i]} state={s}>{{ idle: 'Oddiy', selected: 'Tanlangan', correct: "To'g'ri", wrong: 'Xato' }[s]}</AnswerOption>)}
              <AnswerOption letter="E" onSelect={() => {}} disabled>Uzun variant: qorincha miokardining diastola oxiridagi cho'zilish darajasi oshganda keyingi qisqarish kuchi ham ortadi</AnswerOption>
            </div>
          </Ticket>
        </Block>

        <Block name="TicketStub"><TicketStub number="07" title="Fiziologiya, yakuniy" note="to'xtagan joyingiz: 237-savol" done={236} total={412} to="/ui" /></Block>

        <Block name="QuestionMap" note="Tab bilan kiring, strelkalar bilan yuring, Enter bilan tanlang">
          <div className="grid gap-8 sm:grid-cols-2">
            <div className="space-y-3"><p className="font-mono font-bold">Imtihon: 3 / 8</p><QuestionMap cells={EXAM} current={current} onSelect={setCurrent} /></div>
            <div className="space-y-3"><p className="font-mono font-bold">O'rganish: 4 / 6</p><QuestionMap cells={STUDY} current={4} onSelect={() => {}} /></div>
          </div>
        </Block>

        <Block name="DayGrid"><DayGrid days={days} planDays={days <= 7 ? 7 : days <= 30 ? 30 : 90} onChange={setDays} /></Block>

        <Block name="ScoreCircle"><div className="flex flex-wrap gap-6"><ScoreCircle value="88%" label="Natija: 88 foiz" /><ScoreCircle value="100" label="Natija: 100 ball" /></div></Block>

        <Block name="IndexCard">
          <div className="grid gap-4.5 sm:grid-cols-2">
            <IndexCard
              title="Fiziologiya, yakuniy"
              aside="412 savol"
              note="Tibbiyot, 318 marta yechilgan"
              actions={<><Button to="/ui" size="sm" className="flex-1">Yechish</Button><Button variant="outline" size="sm" aria-pressed={saved} className={saved ? 'border-marker bg-marker-soft' : ''} onClick={() => setSaved(!saved)}>{saved ? 'Saqlangan' : 'Saqlash'}</Button></>}
            />
            <IndexCard title="Anatomiya: suyak va bo'g'imlar, mushaklar va paylar" aside="180 savol" note="Tibbiyot, 264 marta yechilgan" actions={<><Button to="/ui" size="sm" className="flex-1">Yechish</Button><Button variant="outline" size="sm">Saqlash</Button></>} />
          </div>
        </Block>

        <Block name="EmptyState">
          <EmptyState title="Bunday test hali yo'q." action={<Button>Fayl yuklash</Button>}>Faylingiz bo'lsa, yuklang, guruhdoshlaringizga ham asqotadi.</EmptyState>
          <EmptyState title="Takrorlanadigan xato qolmadi." action={<Button variant="outline">Yangi test yechish</Button>} />
        </Block>

        <Block name="Bildirishnoma">
          <div className="flex flex-wrap gap-3">
            <Button size="sm" variant="outline" onClick={() => toast.success('Test saqlandi')}>Muvaffaqiyat</Button>
            <Button size="sm" variant="outline" onClick={() => toast.error('Internet uzildi. Javoblaringiz saqlangan, ulanishi bilan yuboramiz.')}>Xato</Button>
            <Button size="sm" variant="outline" onClick={() => toast.info('Havola nusxalandi')}>Xabar</Button>
          </div>
        </Block>
      </div>
    </div>
  );
}

export default function UiPage() {
  const [params] = useSearchParams();
  const only = params.get('theme');
  return (
    <div className="flex flex-col xl:flex-row">
      {only !== 'dark' && <Gallery theme="light" />}
      {only !== 'light' && <Gallery theme="dark" />}
    </div>
  );
}
