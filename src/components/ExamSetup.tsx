import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { useBackButton, useMainButton, useSecondaryButton } from '../tma/hooks';
import { isTma } from '../tma/sdk';
import BackLink from './BackLink';
import Notebook from './Notebook';
import { useToast } from './Toast';
import { Button } from './ui/Button';
import { field } from './ui/field';
import { Ticket } from './ui/Ticket';
import { COUNT_CHOICES, examSize, MAX_MINUTES, minutesFor, type ExamSetup as Setup, type PickOrder } from '../../shared/exam';

/** GET /api/attempts/setup */
export interface SetupInfo {
  title: string;
  total: number;
  /** Testdagi vaqt. 0: chegara yo'q */
  minutes: number;
  unseen: number;
  mistakes: number;
  /** "Xato qilganlarim" tarifda ochiqmi */
  weakOpen: boolean;
  /** Shu test katta faylning bir qismi bo'lsa, butun fayl */
  file: { ids: string[]; title: string; total: number } | null;
}
export interface SetupSource { ids: string[]; info: SetupInfo }
export const setupUrl = (ids: string[]) => `/api/attempts/setup?ids=${ids.join(',')}`;

/** Oxirgi tanlov shu qurilmada turadi. Oraliq saqlanmaydi: u har testda boshqa */
const KEY = 'quizgen_exam_setup';
interface Choice { count: string; minutes: string; pick: PickOrder }
function lastChoice(): Choice {
  let saved: Partial<Choice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* saqlanmagan yoki buzilgan */ }
  const digits = (v: unknown) => (typeof v === 'string' && /^\d{0,4}$/.test(v) ? v : '');
  return { count: digits(saved.count), minutes: digits(saved.minutes), pick: saved.pick === 'unseen' || saved.pick === 'weak' ? saved.pick : 'random' };
}

const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, 4);
export const chipClass = (on: boolean) => cn('flex min-h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] px-4.5 text-left leading-tight font-bold disabled:opacity-50', on ? 'border-pen bg-pen-soft text-link' : 'border-line bg-paper text-ink hover:border-ink');

/** Savol soni: tayyor tugmalar va o'zi yozadigan joy. Bo'sh qiymat: hammasi */
export function CountPicker({ value, total, onChange }: { value: string; total: number; onChange: (v: string) => void }) {
  const all = !Number(value) || Number(value) >= total;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {COUNT_CHOICES.filter((n) => n < total).map((n) => <button key={n} type="button" aria-pressed={!all && Number(value) === n} onClick={() => onChange(String(n))} className={cn(chipClass(!all && Number(value) === n), 'min-w-14 font-mono')}>{n}</button>)}
      <button type="button" aria-pressed={all} onClick={() => onChange('')} className={chipClass(all)}>Hammasi</button>
      <label className="flex items-center gap-2.5 font-semibold text-ink-2">yoki
        <input inputMode="numeric" value={value} onChange={(e) => onChange(onlyDigits(e.target.value))} placeholder={String(total)} aria-label="Savollar soni" className={cn(field, 'min-h-12 w-24 text-center font-mono font-bold')} />
      </label>
    </div>
  );
}

interface ExamSetupProps {
  /** Ochilgandagi manba: bitta test yoki birga tanlanganlari */
  source: SetupSource;
  /** Shu test chiqqan butun fayl va uning bir qismi. Bo'lmasa, tanlov ko'rsatilmaydi */
  file?: { part: string[]; whole: string[] };
  /** Yechilayotgan urinish ustiga ochilgan: unga qaytish va o'chadigan javoblar soni */
  back?: { onBack: () => void; done: number };
  onStart: (ids: string[], mode: 'exam' | 'study', setup?: Setup) => Promise<void>;
}

/** Boshlash oynasi: nechta savol, qaysilari, qancha vaqt. Hammasi o'z holida qolsa, test avvalgidek to'liq boshlanadi. */
export default function ExamSetup({ source: first, file, back, onStart }: ExamSetupProps) {
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const [source, setSource] = useState(first);
  const [{ count, minutes, pick }, setChoice] = useState(lastChoice);
  const [range, setRange] = useState({ from: '', to: '' });
  const [busy, setBusy] = useState<'exam' | 'study' | 'source' | null>(null);
  const set = (next: Partial<Choice>) => setChoice((c) => ({ ...c, ...next }));

  const { ids, info } = source;
  const { total } = info;
  const from = Number(range.from) || 1;
  const to = Number(range.to) || total;
  const badRange = from > to || to > total;
  const size = badRange ? total : to - from + 1;
  const ranged = !badRange && size < total;
  const n = Math.min(Number(count) || size, size);
  const all = n === size;
  // Bepul tarifda "Xato qilganlarim" yopiq: saqlanib qolgan tanlov ham ishlatilmaydi
  const order: PickOrder = pick === 'weak' && !(info.weakOpen && info.mistakes) ? 'random' : pick;
  const auto = minutesFor(info.minutes, total, n);
  const limit = minutes === '' ? auto : Math.min(Number(minutes), MAX_MINUTES);
  const partial = !all || ranged || (info.minutes > 0 && (!limit || limit > info.minutes));

  const setup = (): Setup | undefined => {
    const chosen: Setup = {
      ...(!all && { count: n, ...(order !== 'random' && { pick: order }) }),
      ...((minutes !== '' || (auto > 0 && n < total)) && { minutes: limit }),
      ...(ranged && { from, to }),
    };
    return Object.keys(chosen).length ? chosen : undefined;
  };
  const start = async (mode: 'exam' | 'study') => {
    if (busy || badRange) return;
    try { localStorage.setItem(KEY, JSON.stringify({ count, minutes, pick } satisfies Choice)); } catch { /* maxfiy rejim */ }
    setBusy(mode);
    await onStart(ids, mode, setup());
    setBusy(null);
  };
  const change = async (next: string[]) => {
    if (busy || next.join() === ids.join()) return;
    setBusy('source');
    try {
      setSource({ ids: next, info: await api('GET', setupUrl(next)) });
      setRange({ from: '', to: '' });
    } catch (e: any) { toast.error(e.message); }
    setBusy(null);
  };

  const off = badRange || busy === 'source';
  const native = useMainButton({ text: 'Imtihonni boshlash', disabled: off, loading: busy === 'exam', onClick: () => start('exam') });
  const second = useSecondaryButton({ text: "O'rganish", disabled: off || busy !== null, onClick: () => start('study') });
  useBackButton(back?.onBack ?? null);

  const heading = 'text-lg font-extrabold';
  const small = cn(field, 'min-h-12 w-24 text-center font-mono font-bold');
  const picks: [PickOrder, string][] = [['random', 'Tasodifiy'], ['unseen', 'Hali tushmaganlari'], ['weak', 'Xato qilganlarim']];
  const pickNote = { random: 'Savollar har safar qaytadan tanlanadi.', unseen: `Hali tushmagani ${info.unseen} ta. Yetmasa, qolgani oldin tushganlaridan olinadi.`, weak: `Yopilmagan xatolaringiz ${info.mistakes} ta. Yetmasa, qolgani tasodifiy olinadi.` }[order];

  return (
    <div className="min-h-app bg-desk bg-grid-paper pt-safe pb-safe tma:pt-0">
      <div className="mx-auto max-w-[760px] px-4 pt-3 pb-10 sm:px-6 md:pt-8">
        {back ? !isTma() && <button type="button" onClick={back.onBack} className="mb-3 min-h-11 font-bold text-link">Testga qaytish</button> : <BackLink to="/" className="mb-3">Daftarim</BackLink>}
        <Ticket title="Imtihon sozlamasi" aside={`${total} savol`}>
          <h1 className="text-[clamp(24px,3vw,34px)] leading-[1.15] font-extrabold tracking-[-0.02em] text-balance break-words">{info.title}</h1>

          {file && (
            <div role="group" aria-label="Savollar manbasi" className="mt-5 flex w-fit max-w-full flex-wrap gap-1 rounded-btn bg-pen-soft p-1">
              {([['Shu qism', file.part], ['Butun fayl', file.whole]] as const).map(([label, list]) => {
                const on = ids.length > 1 === list.length > 1;
                return <button key={label} type="button" aria-pressed={on} disabled={busy !== null} onClick={() => change(list)} className={cn('min-h-11 rounded-[11px] px-5 font-bold', on ? 'bg-block text-on-block' : 'text-ink-2 hover:text-ink')}>{label}</button>;
              })}
            </div>
          )}

          <section aria-labelledby="nechta" className="mt-6">
            <h2 id="nechta" className={cn(heading, 'mb-3')}>Nechta savol tushsin?</h2>
            <CountPicker value={count} total={size} onChange={(v) => set({ count: v })} />
          </section>

          {!all && (
            <section aria-labelledby="qaysi" className="mt-6">
              <h2 id="qaysi" className={cn(heading, 'mb-3')}>Qaysi savollar?</h2>
              <div className="flex flex-wrap gap-2.5">
                {picks.map(([value, label]) => {
                  const locked = value === 'weak' && !info.weakOpen;
                  return (
                    <button key={value} type="button" aria-pressed={order === value} disabled={value === 'weak' && !locked && !info.mistakes} onClick={() => (locked ? navigate('/pricing') : set({ pick: value }))} className={chipClass(order === value)}>
                      {locked && <Lock className="size-4.5 shrink-0" aria-hidden="true" />}{label}{locked && <span className="font-semibold text-ink-3">pullik tarifda</span>}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2.5 text-ink-2">{pickNote}</p>
            </section>
          )}

          <div className="mt-6 flex flex-wrap gap-x-10 gap-y-5">
            <label className={heading}>
              <span className="mb-3 block">Vaqt</span>
              <span className="flex items-center gap-2.5 text-base font-semibold text-ink-2">
                <input inputMode="numeric" value={minutes} onChange={(e) => set({ minutes: onlyDigits(e.target.value).slice(0, 3) })} placeholder={auto ? String(auto) : '—'} aria-label="Vaqt, daqiqa" className={small} />daqiqa
              </span>
            </label>
            <div role="group" aria-labelledby="oraliq">
              <h2 id="oraliq" className={cn(heading, 'mb-3')}>Savollar oralig'i</h2>
              <div className="flex items-center gap-2.5">
                <input inputMode="numeric" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: onlyDigits(e.target.value) }))} placeholder="1" aria-label="Oraliq boshi" aria-invalid={badRange} className={small} />
                <span aria-hidden="true">–</span>
                <input inputMode="numeric" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: onlyDigits(e.target.value) }))} placeholder={String(total)} aria-label="Oraliq oxiri" aria-invalid={badRange} className={small} />
              </div>
            </div>
          </div>

          <div className="mt-6 border-t-2 border-dashed border-ink/25 pt-5">
            {badRange ? <p role="alert" className="font-semibold text-red">Oraliq 1 dan {total} gacha bo'lsin.</p> : (
              <p aria-live="polite" className="text-ink-2">
                <b className="text-ink">{ranged ? `${from}–${to} oralig'idan ${n} savol${limit ? `, ${limit} daqiqa` : ''}` : examSize(total, n, limit)}.</b>
                {!limit && " Vaqt chegarasi yo'q."}{!all && ' Savol va variantlar aralash tushadi.'}{partial && ids.length === 1 && " Test reytingiga faqat to'liq imtihon kiradi."}
              </p>
            )}
            {back && back.done > 0 && <p className="mt-2 font-semibold">Boshlasangiz, hozirgi urinishdagi {back.done} ta javob o'chadi.</p>}
            {(!native || !second) && (
              <div className="mt-5 flex flex-wrap gap-3">
                {!native && <Button size="lg" disabled={off} loading={busy === 'exam'} onClick={() => start('exam')}>Imtihonni boshlash</Button>}
                {!second && <Button size="lg" variant="outline" disabled={off} loading={busy === 'study'} onClick={() => start('study')}>O'rganish</Button>}
              </div>
            )}
          </div>
        </Ticket>
        <Notebook ids={ids} hideEmpty className="mt-6 rounded-[22px] border border-line bg-paper p-5 sm:p-7" />
      </div>
    </div>
  );
}
