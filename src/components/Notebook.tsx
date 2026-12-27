import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { CELL, drillPath, type CellState } from '../../shared/progress';
import { Button } from './ui/Button';

const STATES = Object.keys(CELL) as CellState[];
const LABEL: Record<CellState, string> = { empty: "Hali ko'rilmagan", wrong: 'Oxirgi javob xato', half: "Bir marta to'g'ri", full: "To'lgan" };

/** Katak qadami, px. Kattasi barmoqqa qulay, kichigida 1200 savol telefon ekraniga sig'adi */
const MAX_PITCH = 28;
const MIN_PITCH = 9.5;

/** Bir qatorda 5 ga karrali katak: qator oralig'i yaxlit chiqadi. Balandlik sig'maguncha qatorlar uzayadi */
function layout(total: number, width: number, maxHeight: number) {
  const most = Math.max(1, Math.floor(width / MIN_PITCH / 5)) * 5;
  const pitchOf = (cols: number) => Math.min(MAX_PITCH, width / cols);
  let cols = Math.min(10, most);
  while (cols < most && Math.ceil(total / cols) * pitchOf(cols) > maxHeight) cols += 5;
  return { cols, rows: Math.ceil(total / cols), pitch: pitchOf(cols) };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
type Shape = (x: number, y: number, s: number) => string;
const square: Shape = (x, y, s) => `M${r1(x)} ${r1(y)}h${r1(s)}v${r1(s)}h${r1(-s)}z`;
const corner: Shape = (x, y, s) => `M${r1(x)} ${r1(y)}v${r1(s)}h${r1(s)}z`;
const cross: Shape = (x, y, s) => `M${r1(x + s * 0.25)} ${r1(y + s * 0.25)}l${r1(s * 0.5)} ${r1(s * 0.5)}m0 ${r1(-s * 0.5)}l${r1(-s * 0.5)} ${r1(s * 0.5)}`;
const dot: Shape = (x, y, s) => square(x + s * 0.33, y + s * 0.33, s * 0.34);

/** Har holat bitta <path>: 1200 katak ham bir necha elementga sig'adi. draw — shu holatdagi hamma katak uchun chizma */
function Marks({ draw }: { draw: (state: CellState | 'fresh', shape: Shape) => string }) {
  return (
    <>
      <path d={draw('empty', square)} className="fill-paper stroke-ink-3/45" />
      <path d={draw('wrong', square)} className="fill-red-soft stroke-red-line" />
      <path d={draw('wrong', cross)} className="fill-none stroke-red-line" strokeWidth={1.4} />
      <path d={draw('half', square)} className="fill-paper stroke-pen" />
      <path d={draw('half', corner)} className="fill-pen" />
      <path d={draw('full', square)} className="fill-pen stroke-pen" />
      <path d={draw('fresh', square)} className="fill-marker stroke-ink" />
      <path d={draw('fresh', dot)} className="fill-on-marker" />
    </>
  );
}

/** Bitta katak: izoh va vazifalar yonidagi belgi */
export function CellIcon({ state, className }: { state: CellState | 'fresh'; className?: string }) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" className={cn('size-4.5 shrink-0', className)}>
      <Marks draw={(s, shape) => (s === state ? shape(1.5, 1.5, 15) : '')} />
    </svg>
  );
}

interface Sheet { ids: string[]; total: number; cells: string; fresh: number[] }
interface Cell { n: number; question: string; state: CellState; right: number; wrong: number }

interface NotebookProps {
  /** Bitta test: bo'lingan bo'lsa, butun fayl varag'i chiqadi. Bir nechta: shu testlar birga */
  ids: string[];
  /** Shu urinishda to'lgan kataklar ajratib ko'rsatiladi */
  attemptId?: string;
  title?: ReactNode;
  /** Hech narsa ko'rilmagan bo'lsa, varaq ko'rsatilmaydi */
  hideEmpty?: boolean;
  maxHeight?: number;
  className?: string;
}

/** Katak daftar (v6/F4.2): har savol bitta katak, butun fayl bitta varaq. Holat rangdan tashqari shakli bilan ham ajraladi. */
export default function Notebook({ ids, attemptId, title, hideEmpty, maxHeight = 320, className }: NotebookProps) {
  const api = useApi();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const key = ids.join();
  useEffect(() => {
    let alive = true;
    setSheet(null);
    // Varaq kelmasa ham sahifaning o'zi ishlayveradi
    api('GET', `/api/notebook?ids=${key}${attemptId ? `&attempt=${attemptId}` : ''}`).then((d) => { if (alive) setSheet(d); }).catch(() => {});
    return () => { alive = false; };
  }, [api, key, attemptId]);

  if (!sheet?.total || (hideEmpty && !/[1-3]/.test(sheet.cells))) return null;
  const count = (state: CellState) => sheet.cells.split(String(CELL[state])).length - 1;
  return (
    <section aria-label="Katak daftar" className={cn('min-w-0 print:hidden', className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-[19px] font-extrabold">{title ?? (sheet.ids.length > ids.length ? 'Katak daftar, butun fayl' : 'Katak daftar')}</h2>
        <span className="font-mono font-bold"><span className="sr-only">To'lgan kataklar: </span>{count('full')} / {sheet.total}</span>
      </div>
      <Page key={sheet.cells.length} sheet={sheet} ids={ids} maxHeight={maxHeight} />
      <ul className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px] text-ink-2">
        {STATES.map((s) => <li key={s} className="flex items-center gap-2"><CellIcon state={s} />{LABEL[s]}: <b className="font-mono text-ink">{count(s)}</b></li>)}
        {sheet.fresh.length > 0 && <li className="flex items-center gap-2"><CellIcon state="fresh" />Shu safar to'ldi: <b className="font-mono text-ink">{sheet.fresh.length}</b></li>}
      </ul>
      <p className="mt-2 text-[15px] text-ink-3">Katak ikki xil kunda ketma-ket to'g'ri javob bersangiz to'ladi.</p>
    </section>
  );
}

function Page({ sheet, ids, maxHeight }: { sheet: Sheet; ids: string[]; maxHeight: number }) {
  const { total, cells, fresh } = sheet;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const { cols, rows, pitch } = layout(total, width || 320, maxHeight);
  const gap = pitch < 14 ? 2 : 3;
  // Tanlov almashganda kataklar qayta chizilmaydi
  const marks = useMemo(() => {
    const now = new Set(fresh);
    const groups: Record<CellState | 'fresh', number[]> = { empty: [], wrong: [], half: [], full: [], fresh: [] };
    for (let i = 0; i < total; i++) groups[now.has(i) ? 'fresh' : STATES[Number(cells[i])]].push(i);
    return <Marks draw={(s, shape) => groups[s].map((i) => shape((i % cols) * pitch + gap / 2, Math.floor(i / cols) * pitch + gap / 2, pitch - gap)).join('')} />;
  }, [cells, fresh, total, cols, pitch, gap]);

  const choose = (i: number) => { if (i >= 0 && i < total) setSelected(i); };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const col = Math.floor((e.clientX - b.left) / pitch);
    if (col >= 0 && col < cols) choose(Math.floor((e.clientY - b.top) / pitch) * cols + col);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const i = selected ?? -1;
    const to: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i < 0 ? 0 : i + cols, ArrowUp: i - cols, Home: 0, End: total - 1 };
    if (!(e.key in to)) return;
    e.preventDefault();
    choose(to[e.key]);
  };
  const row = selected === null ? 0 : Math.floor(selected / cols);
  return (
    <>
      <div ref={box}>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Savolni tanlash"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={(selected ?? 0) + 1}
          aria-valuetext={selected === null ? 'Savol tanlanmagan' : `${selected + 1}-savol: ${LABEL[STATES[Number(cells[selected])]]}`}
          onClick={onClick}
          onKeyDown={onKeyDown}
          className="cursor-pointer touch-manipulation"
          style={{ width: cols * pitch, height: rows * pitch }}
        >
          <svg width={cols * pitch} height={rows * pitch} aria-hidden="true" className="block overflow-visible">
            {marks}
            {selected !== null && (
              <>
                <rect x={-1} y={row * pitch - 1} width={Math.min(cols, total - row * cols) * pitch + 2} height={pitch + 2} rx={3} className="fill-none stroke-ink" strokeWidth={1.5} />
                <rect x={(selected % cols) * pitch - 1} y={row * pitch - 1} width={pitch + 2} height={pitch + 2} rx={3} className="fill-none stroke-ink" strokeWidth={3} />
              </>
            )}
          </svg>
        </div>
      </div>
      {selected !== null && <Selected key={ids.join()} n={selected + 1} ids={ids} sheet={sheet} row={{ from: row * cols + 1, to: Math.min(total, (row + 1) * cols) }} onSelect={(n) => choose(n - 1)} />}
    </>
  );
}

/** Tanlangan savol: matni, tarixi va mashq. To'g'ri javob bu yerda chiqmaydi */
function Selected({ n, ids, sheet, row, onSelect }: { n: number; ids: string[]; sheet: Sheet; row: { from: number; to: number }; onSelect: (n: number) => void }) {
  const api = useApi();
  const [cell, setCell] = useState<Cell | null>(null);
  useEffect(() => {
    let alive = true;
    // Strelka bosib turilganda har katak uchun so'rov ketmaydi
    const timer = window.setTimeout(() => {
      api('GET', `/api/notebook/cell?ids=${ids.join()}&n=${n}`).then((d) => { if (alive) setCell(d.cell); }).catch(() => {});
    }, 120);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [api, ids.join(), n]);
  const path = (range: { from: number; to: number }) => drillPath(ids[0], ids.length > 1 ? ids.slice(1) : sheet.ids.length > 1, 'cells', range);
  const shown = cell?.n === n ? cell : null;
  const history = shown && [shown.right && `${shown.right} marta to'g'ri`, shown.wrong && `${shown.wrong} marta xato`].filter(Boolean).join(', ');
  const step = 'flex size-11 items-center justify-center rounded-xl border border-line text-ink hover:border-ink disabled:opacity-40';
  return (
    <div className="mt-4 rounded-btn border border-line bg-paper p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 leading-snug"><b className="text-[17px]">{n}-savol</b><span className="block text-[15px] text-ink-3">{history || LABEL[STATES[Number(sheet.cells[n - 1])]]}</span></p>
        <div className="flex shrink-0 gap-2">
          <button type="button" aria-label="Oldingi savol" disabled={n <= 1} onClick={() => onSelect(n - 1)} className={step}><ChevronLeft className="size-5" aria-hidden="true" /></button>
          <button type="button" aria-label="Keyingi savol" disabled={n >= sheet.total} onClick={() => onSelect(n + 1)} className={step}><ChevronRight className="size-5" aria-hidden="true" /></button>
        </div>
      </div>
      <p aria-live="polite" className="mt-2 line-clamp-4 min-h-[3em] leading-normal break-words whitespace-pre-wrap">{shown?.question}</p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button size="sm" variant="outline" to={path({ from: n, to: n })}>Shu savolni yechish</Button>
        {row.to > row.from && <Button size="sm" variant="outline" to={path(row)}>{row.from}–{row.to} oralig'idan mashq</Button>}
      </div>
    </div>
  );
}
