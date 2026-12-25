import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../lib/api';
import { timeText } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { Panel, Status } from './shared';

interface Broadcast { id: string; segment: string; message: string; status: string; sent_count: number; failed_count: number; total_count: number; created_at: string }
const SEGMENTS: Record<string, string> = { all: 'Hamma foydalanuvchi', pro: 'Pro va Master tarifidagilar', free: 'Bepul tarifdagilar' };
const STATUS: Record<string, [string, 'wait' | 'good' | 'bad']> = { sending: ['Yuborilmoqda', 'wait'], completed: ['Tugadi', 'good'], interrupted: ["To'xtagan", 'bad'] };

/** Admin: botdan ommaviy xabar. Fonda ketadi, tugaguncha tarix o'zi yangilanib turadi. */
export default function BroadcastPanel({ version }: { version: number }) {
  const api = useApi();
  const toast = useToast();
  const request = useRef(api);
  request.current = api;
  const [message, setMessage] = useState('');
  const [segment, setSegment] = useState('all');
  const [list, setList] = useState<Broadcast[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => request.current('GET', '/api/admin/broadcasts').then((d) => setList(d.broadcasts)).catch(() => {});
  useEffect(() => { load(); }, [version]);
  const sending = list?.some((b) => b.status === 'sending');
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [sending]);

  const send = async () => {
    setBusy(true);
    try {
      const d = await api('POST', '/api/admin/broadcasts', { message: message.trim(), segment });
      toast.success(`Yuborish boshlandi: ${d.broadcast.total_count} kishi.`);
      setMessage('');
      load();
    } catch (e: any) { toast.error(e.data?.details?.[0]?.message || e.message); }
    setAsking(false);
    setBusy(false);
  };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel id="xabar" title="Yangi xabar" note="Bot orqali boradi. Botni o'chirganlar va bloklanganlarga yuborilmaydi.">
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); setAsking(true); }}>
          <label className="block font-semibold text-ink">Kimga<select value={segment} onChange={(e) => setSegment(e.target.value)} className={cn(field, 'mt-1.5')}>{Object.entries(SEGMENTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label className="block font-semibold text-ink">Matn<textarea rows={6} value={message} onChange={(e) => setMessage(e.target.value)} className={cn(field, 'mt-1.5')} /></label>
          <div className="flex items-center justify-between gap-3"><span className="text-sm text-ink-3">{message.length} ta belgi</span><Button type="submit" size="sm" disabled={!message.trim()}>Yuborish</Button></div>
        </form>
      </Panel>
      <Panel id="tarix" title="Yuborilganlari">
        {!list?.length ? <p className="mt-3 text-ink-3">{list ? "Hali xabar yuborilmagan." : 'Yuklanmoqda…'}</p> : (
          <ul className="mt-2 divide-y divide-line">
            {list.map((b) => (
              <li key={b.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-ink-3">{timeText(b.created_at)}, {(SEGMENTS[b.segment] ?? b.segment).toLowerCase()}</span><Status of={STATUS[b.status]} /></div>
                <p className="mt-1 line-clamp-3 break-words whitespace-pre-line text-ink">{b.message}</p>
                <p className="text-sm text-ink-2">Yetdi: {b.sent_count} / {b.total_count}{b.failed_count > 0 && `, yetmadi: ${b.failed_count}`}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {asking && (
        <Dialog title="Xabar yuborilsinmi?" onClose={busy ? undefined : () => setAsking(false)} actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>Bekor qilish</Button><Button size="sm" loading={busy} onClick={send}>Yuborish</Button></>}>
          <p><b className="text-ink">{SEGMENTS[segment]}</b> oladi. Yuborilgan xabarni qaytarib bo'lmaydi.</p>
          <p className="mt-3 max-h-48 overflow-y-auto rounded-xl border border-line bg-desk p-3 break-words whitespace-pre-line text-ink">{message.trim()}</p>
        </Dialog>
      )}
    </div>
  );
}
