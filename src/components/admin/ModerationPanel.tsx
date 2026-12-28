import { useEffect, useState } from 'react';
import { useApi } from '../../lib/api';
import { dayText } from '../../lib/format';
import { NOTE_REASONS } from '../../../shared/notes';
import { REASONS } from '../library/shared';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Filters, Status } from './shared';

interface Report { report_id: string; quiz_id: string; reporter_id: string; reason: string; report_status: string; reported_at: string; quiz_title: string | null; quiz_status: string | null; author_id: string | null; author_name: string | null; reporters: number; unlisted: number }

/** Savol ostidagi izohga tushgan shikoyat (GET /api/admin/note-reports) */
interface NoteReport { noteId: string; text: string; question: string; quizId: string; quizTitle: string | null; authorId: string; authorName: string | null; reasons: string[]; people: number; hidden: boolean; at: string }

/** "copyright: izoh" → "Mualliflik huquqi buzilgan: izoh" */
const reasonText = (reason: string) => {
  const [id] = reason.split(':');
  const label = REASONS.find(([r]) => r === id)?.[1];
  return label ? label + reason.slice(id.length) : reason;
};
const noteReason = (id: string) => NOTE_REASONS.find(([r]) => r === id)?.[1] ?? id;
const DONE = { dismiss: 'Shikoyat asossiz deb belgilandi.', hide: 'Test yashirildi.', delete: "Test o'chirildi." };

/** Admin: testlarga va savol izohlariga tushgan shikoyatlar. Qaror shu testdagi hamma ochiq shikoyatga tegishli. */
export default function ModerationPanel({ version, onChanged, onUser }: { version: number; onChanged: () => void; onUser: (id: string) => void }) {
  const api = useApi();
  const toast = useToast();
  const [list, setList] = useState<Report[] | null>(null);
  const [show, setShow] = useState<'pending' | 'all'>('pending');
  const [removing, setRemoving] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<NoteReport[]>([]);
  useEffect(() => {
    api('GET', '/api/admin/reports').then((d) => setList(d.reports)).catch((e) => toast.error(e.message));
    api('GET', '/api/admin/note-reports').then((d) => setNotes(d.notes)).catch((e) => toast.error(e.message));
  }, [version]);

  const resolveNote = async (n: NoteReport, action: 'dismiss' | 'delete') => {
    setBusy(true);
    try { await api('POST', `/api/admin/note-reports/${n.noteId}/resolve`, { action }); toast.success(action === 'delete' ? "Izoh o'chirildi." : DONE.dismiss); onChanged(); } catch (e: any) { toast.error(e.message); }
    setBusy(false);
  };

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
      <Filters label="Shikoyatlar" value={show} onChange={setShow} options={[['pending', "Ko'rilmagan", groups.size + notes.length], ['all', 'Hammasi']]} />
      {show === 'pending' && notes.length > 0 && (
        <ul aria-label="Izohlarga shikoyatlar" className="divide-y divide-line rounded-card border border-line bg-paper">
          {notes.map((n) => (
            <li key={n.noteId} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 p-4">
              <div className="min-w-0 flex-[1_1_320px]">
                <p className="font-bold break-words text-ink">Izoh: «{n.text}»</p>
                <p className="line-clamp-2 break-words text-ink-2">{n.question}</p>
                <p className="text-ink">{n.reasons.map(noteReason).join(', ')}</p>
                <p className="text-sm text-ink-3">{dayText(n.at)}, {n.people} kishi shikoyat qilgan. Test: <a href={`/quiz/${n.quizId}`} target="_blank" rel="noreferrer" className="font-bold break-words text-link">{n.quizTitle || "o'chirilgan"}</a>. Izoh muallifi: <button type="button" onClick={() => onUser(n.authorId)} className="-my-2.5 min-h-11 font-bold text-link">{n.authorName || n.authorId}</button></p>
                {n.hidden && <div className="mt-1"><Status of={["O'zi yashirindi", 'wait']} /></div>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => resolveNote(n, 'dismiss')}>Asossiz</Button>
                <Button size="sm" variant="quiet" className="text-red" disabled={busy} onClick={() => resolveNote(n, 'delete')}>Izohni o'chirish</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!list ? <p className="p-6 text-center text-ink-3">Yuklanmoqda…</p> : !rows.length ? (show === 'pending' && notes.length > 0 ? null : <p className="rounded-card border border-line bg-paper p-6 text-center text-ink-3">Shikoyat yo'q.</p>) : (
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
