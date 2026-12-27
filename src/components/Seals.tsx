import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { useApi } from '../lib/api';
import { dayText } from '../lib/format';
import { shareText } from '../lib/share';
import { cn } from '../lib/utils';
import { SEALS, sealTitle, type SealId } from '../../shared/seals';
import { useToast } from './Toast';

/** Muhr rasmi 7×7 katakka chizilgan: daftarga qo'yilgan belgi */
const ART: Record<SealId, string> = {
  first_file: '.####.. .#..##. .#...#. .#.#.#. .#...#. .#.#.#. .#####.',
  first_exam: '....... ......# .....## #...##. ##.##.. .###... ..#....',
  clean: '...#... ..###.. ####### .#####. ..###.. .##.##. .#...#.',
  day: '#..#..# .#...#. ..###.. #.###.# ..###.. .#...#. #..#..#',
  week: '.#####. .....#. ....#.. ...#... ..#.... ..#.... ..#....',
  month: '##..### ..#.#.# ..#.#.# .##.#.# ..#.#.# ..#.#.# ##..###',
  cells_100: '......# .....## ....### ...#### ..##### .###### #######',
  cells_1000: '####### #.....# #.###.# #.###.# #.###.# #.....# #######',
  closed_100: '##...## ###.### .#####. ..###.. .#####. ###.### ##...##',
  page: '##...## #.#.#.# #..#..# #..#..# #..#..# #..#..# .##.##.',
  room: '...#... ..###.. .#####. ####### .#...#. .#.#.#. .#.#.#.',
  goal: '.#..... .####.. .###### .####.. .#..... .#..... ###....',
};
const drawing = (id: SealId) => ART[id].split(' ').flatMap((row, y) => [...row].map((c, x) => (c === '#' ? `M${x * 6 + 0.5} ${y * 6 + 0.5}h5v5h-5z` : ''))).join('');

export function SealMark({ id, earned = true, className }: { id: SealId; earned?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('flex size-15 shrink-0 items-center justify-center rounded-xl border-2', earned ? '-rotate-3 border-link bg-pen-soft' : 'border-dashed border-line bg-paper', className)}>
      <svg viewBox="0 0 42 42" className="size-[70%]"><path d={drawing(id)} className={earned ? 'fill-link' : 'fill-line'} /></svg>
    </span>
  );
}

/** Natija ekranida: shu urinishda olingan muhrlar */
export function NewSeals({ ids, className }: { ids: SealId[]; className?: string }) {
  if (!ids.length) return null;
  return (
    <section aria-label="Yangi muhr" className={cn('flex flex-col gap-3 rounded-[18px] border border-line bg-paper px-4 py-3.5', className)}>
      {ids.map((id) => (
        <p key={id} className="flex items-center gap-3.5">
          <SealMark id={id} />
          <span className="min-w-0 leading-snug"><span className="block text-[15px] text-ink-3">Yangi muhr</span><b className="text-[17px]">{sealTitle(id)}</b></span>
        </p>
      ))}
    </section>
  );
}

/** Profildagi hamma muhrlar: olinmagani nima uchun berilishi bilan */
export function SealGrid({ className }: { className?: string }) {
  const api = useApi();
  const toast = useToast();
  const [earned, setEarned] = useState<Map<SealId, string> | null>(null);
  useEffect(() => {
    let alive = true;
    api('GET', '/api/me/seals').then((d) => { if (alive) setEarned(new Map(d.seals.map((s: { id: SealId; at: string }) => [s.id, s.at]))); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  if (!earned) return null;
  const share = (title: string) => shareText({ text: `QUIZGEN daftarimda «${title}» muhri bor.`, url: window.location.origin }, toast);
  return (
    <section aria-labelledby="muhrlar" className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-5">
        <h2 id="muhrlar" className="text-2xl font-extrabold tracking-[-0.015em]">Muhrlar</h2>
        <span className="font-mono font-bold">{earned.size} / {SEALS.length}</span>
      </div>
      <ul className="mt-3 grid border-t-[1.5px] border-ink sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-3">
        {SEALS.map(({ id, title, how }) => {
          const at = earned.get(id);
          return (
            <li key={id} className="flex items-center gap-4 border-b border-line py-3.5">
              <SealMark id={id} earned={at !== undefined} />
              <div className="min-w-0 flex-1 leading-snug">
                <h3 className={cn('font-bold', at === undefined && 'text-ink-2')}>{title}</h3>
                <p className="text-[15px] text-ink-3">{at === undefined ? how : dayText(at)}</p>
              </div>
              {at !== undefined && <button type="button" onClick={() => share(title)} aria-label={`«${title}» muhrini ulashish`} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-link hover:bg-pen-soft"><Send className="size-5" aria-hidden="true" /></button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
