import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { useMainButton } from '../tma/hooks';
import BackLink from '../components/BackLink';
import PageLoading from '../components/PageLoading';
import { placeNote, type Place } from '../components/RoomPlace';
import { useToast } from '../components/Toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Ticket } from '../components/ui/Ticket';
import { examSize } from '../../shared/exam';
import { percentText } from '../../shared/percent';

/** GET /api/rooms/:id */
interface Room {
  id: string;
  quizId: string;
  title: string;
  /** Har kimga tushadigan savollar */
  total: number;
  /** Testdagi hamma savol. Faqat xonada kamroq savol tanlangan bo'lsa keladi */
  outOf?: number;
  /** Savol soni yoki vaqti xona uchun alohida tanlangan */
  own: boolean;
  minutes: number;
  /** false: test yopilgan yoki o'chirilgan */
  open: boolean;
  people: number;
  top: { place: number; name: string; percentage: number; underOne?: true; isMe: boolean }[];
  me: Place | null;
  hardest: number | null;
  /** Xonaga kirmagan odamning avvalgi birinchi natijasi */
  earlier: number | null;
  earlierUnderOne?: true;
}

/** /room/:id — guruh xonasi: bot xabaridagi "Xonaga kirish" shu yerga olib keladi */
export default function Room() {
  const { roomId = '' } = useParams();
  const api = useApi();
  const toast = useToast();
  const navigate = useNavigate();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setRoom((await api('GET', `/api/rooms/${encodeURIComponent(roomId)}`)).room); } catch (e) { setError(e as ApiError); }
  }, [api, roomId]);
  useEffect(() => { setRoom(null); load(); }, [load]);

  /** Kirish: oldin yechgan odamning natijasi darhol yoziladi, yechmagani imtihonga o'tadi */
  const exam = room && `/quiz/${room.quizId}?mode=exam${room.own ? `&room=${room.id}` : ''}`;
  const enter = async () => {
    if (!room) return;
    setBusy(true);
    try {
      const joined = (await api('POST', `/api/rooms/${room.id}/join`)).room as Room;
      if (!joined.me) return navigate(exam!);
      setRoom(joined);
    } catch (e: any) { toast.error(e.message); }
    setBusy(false);
  };
  const again = () => navigate(exam!);
  const action = !room?.open ? null
    : room.me ? { text: 'Yana yechish', onClick: again }
    : { text: room.earlier === null ? 'Imtihonni boshlash' : "Natijamni qo'shish", onClick: enter };
  const native = useMainButton(action && { ...action, loading: busy });

  if (error) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        {error.status === 404
          ? <EmptyState title="Bunday xona topilmadi." action={<Button to="/rooms">Guruhlarim</Button>}>Havola to'liq nusxalanmagan bo'lishi mumkin. Guruhdagi tugmani bosib ko'ring.</EmptyState>
          : <EmptyState title={error.message} action={<Button onClick={load}>Qayta urinish</Button>} />}
      </div>
    );
  }
  if (!room) return <PageLoading />;

  const { me } = room;
  const hidden = room.people - room.top.length;
  return (
    <div className="min-h-page bg-page bg-grid-paper">
      <div className="mx-auto max-w-[1120px] px-[clamp(16px,3vw,40px)] pt-5 pb-14 md:pt-8">
        <BackLink to="/rooms" className="mb-3">Guruhlar</BackLink>
        <div className="flex flex-wrap items-start gap-x-12 gap-y-7">
          <Ticket title="Guruh xonasi" aside={`${room.total} savol`} className="w-full lg:w-auto lg:flex-[1.25_1_480px]">
            <h1 className="text-[clamp(28px,3.6vw,44px)] leading-[1.1] font-extrabold tracking-[-0.025em] text-balance break-words">{room.title}</h1>
            {me && (
              <p className="mt-4 flex items-center gap-3.5">
                <span aria-hidden="true" className="flex h-13 min-w-13 shrink-0 items-center justify-center rounded-xl bg-marker px-2 font-mono text-2xl font-bold text-on-marker">{me.place}</span>
                <span className="min-w-0 leading-snug"><b className="block text-lg">Siz {me.place}-o'rindasiz, {percentText(me.percentage, me.underOne)}%</b><span className="break-words text-ink-2">{placeNote(me)}</span></span>
              </p>
            )}
            <p className="mt-4 text-ink-2">
              {!room.open ? 'Bu test yopilgan yoki o\'chirilgan. Reyting saqlanib turadi, lekin yangi natija qo\'shilmaydi.'
                : me ? 'Reytingga birinchi imtihoningiz kirgan. Yana yechsangiz, xatolaringiz kamayadi, reyting esa o\'zgarmaydi.'
                : room.earlier !== null ? `Bu testni oldin yechgansiz, birinchi natijangiz ${percentText(room.earlier, room.earlierUnderOne)}%. Xonaga kirsangiz, reytingga shu yoziladi.`
                : 'Reytingga birinchi imtihoningiz kiradi.'}
              {room.open && !me && ' Ismingiz va natijangiz guruhda ko\'rinadi.'}
            </p>
            {room.outOf ? <p className="mt-1 text-ink-2">{examSize(room.outOf, room.total, room.minutes)}. Savollar soni hammada bir xil, o'zi esa har kimda har xil tushadi.</p>
              : room.open && room.minutes > 0 && !me && <p className="mt-1 text-ink-2">Imtihon vaqti {room.minutes} daqiqa.</p>}
            {action && !native && <Button size="lg" variant={me ? 'outline' : 'primary'} loading={busy} onClick={action.onClick} className="mt-7">{action.text}</Button>}
          </Ticket>

          <section aria-labelledby="reyting" className="w-full min-w-0 rounded-[22px] border border-line bg-paper px-5 pt-6 pb-3 sm:px-7 lg:w-auto lg:flex-[1_1_360px]">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id="reyting" className="text-[22px] font-extrabold">Reyting</h2>
              {room.people > 0 && <span className="text-ink-2">{room.people} kishi yechdi</span>}
            </div>
            {!room.people ? <p className="border-t border-line py-4 text-ink-2">Hali hech kim yechmadi.</p> : (
              <ol>
                {room.top.map((p) => (
                  <li key={p.place} className={cn('flex items-center gap-3.5 border-t border-line py-3', p.isMe && '-mx-3 rounded-xl border-transparent bg-marker-soft px-3')}>
                    <span className="w-6 shrink-0 text-right font-mono font-bold text-ink-3">{p.place}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}{p.isMe && ' (siz)'}</span>
                    <span className="font-mono font-bold">{percentText(p.percentage, p.underOne)}%</span>
                  </li>
                ))}
              </ol>
            )}
            {(hidden > 0 || room.hardest) && (
              <p className="border-t border-line py-3.5 text-ink-2">
                {[hidden > 0 && `Yana ${hidden} kishi.`, room.hardest && `Eng ko'p xato: ${room.hardest}-savol.`].filter(Boolean).join(' ')}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
