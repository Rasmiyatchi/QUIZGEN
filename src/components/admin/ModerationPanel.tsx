import { useEffect, useState } from 'react';
import { useApi } from '../../lib/api';
import { dayText } from '../../lib/format';
import { REASONS } from '../library/shared';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Filters, Status } from './shared';

interface Report { report_id: string; quiz_id: string; reporter_id: string; reason: string; report_status: string; reported_at: string; quiz_title: string | null; quiz_status: string | null; author_id: string | null; author_name: string | null; reporters: number; unlisted: number }

/** "copyright: izoh" → "Mualliflik huquqi buzilgan: izoh" */
const reasonText = (reason: string) => {
  const [id] = reason.split(':');
  const label = REASONS.find(([r]) => r === id)?.[1];
  return label ? label + reason.slice(id.length) : reason;
};
const DONE = { dismiss: 'Shikoyat asossiz deb belgilandi.', hide: 'Test yashirildi.', delete: "Test o'chirildi." };

/** Admin: testlarga tushgan shikoyatlar. Qaror shu testdagi hamma ochiq shikoyatga tegishli. */
export default function ModerationPanel({ version, onChanged, onUser }: { version: number; onChanged: () => void; onUser: (id: string) => void }) {
  const api = useApi();
  const toast = useToast();
  const [list, setList] = useState<Report[] | null>(null);
  const [show, setShow] = useState<'pending' | 'all'>('pending');
  const [removing, setRemoving] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('GET', '/api/admin/reports').then((d) => setList(d.reports)).catch((e) => toast.error(e.message)); }, [version]);

  const resolve = async (r: Report, action: keyof typeof DONE) => {
    setBusy(true);
    try { await api('POST', `/api/admin/reports/${r.report_id}/resolve`, { action }); toast.success(DONE[action]); setRemoving(null); onChanged(); } catch (e: any) { toast.error(e.message); }
    setBusy(false);
  };
  const open = list?.filter((r) => r.report_status === 'pending') ?? [];
  // Qaror testga tegishli, shuning uchun bitta testning ochiq shikoyatlari bitta qatorda
  const groups = new Map<string, Report[]>();
  for (const r of open) groups.set(r.quiz_id, [...(groups.get(r.quiz_id) ?? []), r]);
  const rows = show === 'pending' ? [...groups.values()] : (list ?? []).map((r) => [r]);
  return (
    <div className="space-y-4">
      <Filters label="Shikoyatlar" value={show} onChange={setShow} options={[['pending', "Ko'rilmagan", groups.size], ['all', 'Hammasi']]} />
      {!list ? <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p> : !rows.length ? <p className="rounded-card border border-line bg-paper p-6 text-center text-ink-3">Shikoyat yo'q.</p> : (
        <ul className="divide-y divide-line rounded-card border border-line bg-paper">
          {rows.map(([r, ...more]) => (
            <li key={r.report_id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 p-4">
              <div className="min-w-0 flex-[1_1_320px]">
                <a href={`/quiz/${r.quiz_id}`} target="_blank" rel="noreferrer" className="font-bold break-words text-link">{r.quiz_title || "O'chirilgan test"}</a>
                {[...new Set([r, ...more].map((x) => reasonText(x.reason)))].map((text) => <p key={text} className="break-words text-ink">{text}</p>)}
                <p className="text-sm text-ink-3">{dayText(r.reported_at)}, {r.reporters} kishi shikoyat qilgan. Muallif: {r.author_id ? <button type="button" onClick={() => onUser(r.author_id!)} className="-my-2.5 min-h-11 font-bold text-link">{r.author_name || r.author_id}</button> : "noma'lum"}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {r.quiz_status === 'hidden_by_admin' && <Status of={['Yashirilgan', 'bad']} />}
                  {r.report_status === 'pending' && Boolean(r.unlisted) && <Status of={["Kutubxonadan o'zi yashirindi", 'wait']} />}
                  {r.report_status !== 'pending' && <Status of={["Ko'rib chiqilgan", 'plain']} />}
                </div>
              </div>
              {r.report_status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => resolve(r, 'dismiss')}>Asossiz</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => resolve(r, 'hide')}>Yashirish</Button>
                  <Button size="sm" variant="quiet" className="text-red" disabled={busy} onClick={() => setRemoving(r)}>O'chirish</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <Dialog title="Test o'chirilsinmi?" onClose={busy ? undefined : () => setRemoving(null)} actions={<><Button size="sm" variant="outline" disabled={busy} onClick={() => setRemoving(null)}>Bekor qilish</Button><Button size="sm" loading={busy} className="bg-red-solid text-on-pen hover:bg-red-solid/90" onClick={() => resolve(removing, 'delete')}>O'chirish</Button></>}>
          <p>"{removing.quiz_title}" hamma uchun yopiladi. Yechganlarning natijasi saqlanadi. Shubhangiz bo'lsa, "Yashirish" yetadi.</p>
        </Dialog>
      )}
    </div>
  );
}
