import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { percentText } from '../../shared/percent';

/** Xonadagi o'rin: GET /api/rooms/:id (me) va GET /api/attempts/:id (room) */
export interface Place {
  place: number;
  people: number;
  percentage: number;
  underOne?: true;
  /** Bir pog'ona oldindagi odam va farq, foizda */
  ahead: { name: string; by: number } | null;
}

export function placeNote({ people, ahead }: Place): string {
  if (!ahead) return people > 1 ? 'Hozircha birinchisiz' : 'Hozircha yagona natija sizniki';
  return ahead.by > 0 ? `${ahead.name}dan ${ahead.by}% orqadasiz` : `${ahead.name} bilan natija teng, u oldinroq yechgan`;
}

/** Natija ekranidagi "Guruhda 2-o'rin" (docs/design, 06) */
export function RoomPlace({ room, percent }: { room: Place & { id: string }; /** Shu urinish natijasi */ percent: number }) {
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
