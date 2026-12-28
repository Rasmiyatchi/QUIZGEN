import { Link } from 'react-router-dom';
import { ChevronRight, Clock } from 'lucide-react';
import { percentText } from '../../shared/percent';
import { momentText } from '../../shared/tashkent';

/** Xonadagi o'rin: GET /api/rooms/:id (me) va GET /api/attempts/:id (room) */
export interface Place {
  place: number;
  people: number;
  percentage: number;
  underOne?: true;
  /** Bir pog'ona oldindagi odam va farq, foizda */
  ahead: { name: string; by: number } | null;
}

/** late — imtihon xona muddatidan keyin tugagan, reytingga kirmagan */
export type AttemptRoom = { id: string } & (Place | { late: number });

export function placeNote({ people, ahead }: Place): string {
  if (!ahead) return people > 1 ? 'Hozircha birinchisiz' : 'Hozircha yagona natija sizniki';
  return ahead.by > 0 ? `${ahead.name}dan ${ahead.by}% orqadasiz` : `${ahead.name} bilan natija teng, u oldinroq yechgan`;
}

/** Natija ekranidagi "Guruhda 2-o'rin" (docs/design, 06) */
export function RoomPlace({ room, percent }: { room: AttemptRoom; /** Shu urinish natijasi */ percent: number }) {
  if ('late' in room) {
    return (
      <Link to={`/room/${room.id}`} className="flex items-center gap-3.5 rounded-[18px] border border-line bg-paper px-4 py-3.5 hover:border-ink/40 print:hidden">
        <Clock className="size-6 shrink-0 text-ink-2" aria-hidden="true" />
        <span className="min-w-0 flex-1 leading-snug"><b className="block text-[17px]">Xona yopilgan</b><span className="block text-ink-2">Muddat {momentText(room.late)} da tugagan. Bu natija reytingga kirmadi.</span></span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <Link to={`/room/${room.id}`} className="flex items-center gap-3.5 rounded-[18px] bg-block px-4 py-3.5 text-on-block hover:bg-block/90 print:hidden">
      <span aria-hidden="true" className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-marker px-2 font-mono text-xl font-bold text-on-marker">{room.place}</span>
      <span className="min-w-0 flex-1 leading-snug">
        <b className="block text-[17px]">Guruhda {room.place}-o'rin</b>
        <span className="block break-words text-on-block-2">{placeNote(room)}.{room.percentage !== percent && ` Reytingda birinchi natijangiz: ${percentText(room.percentage, room.underOne)}%.`}</span>
      </span>
      <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
    </Link>
  );
}
