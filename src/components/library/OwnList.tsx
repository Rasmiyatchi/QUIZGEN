import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BookOpen, Copy, Files, FolderPlus, Layers, ListChecks, Pencil, Send, Trash2 } from 'lucide-react';
import { ApiError, useApi } from '../../lib/api';
import { FOLDER_COLORS } from '../../lib/folder-colors';
import { cn } from '../../lib/utils';
import { useBackButton, useMainButton } from '../../tma/hooks';
import PageLoading from '../PageLoading';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { field } from '../ui/field';
import { IndexCard } from '../ui/IndexCard';
import { Menu } from '../ui/Menu';
import { about, cardGrid, plain, quizUrl, ShareDialog, useFork, type LibraryQuiz } from './shared';
import { MAX_TOGETHER } from '../../../shared/exam';
import { temporaryShort } from '../../../shared/temporary';

interface Folder { id: string; name: string; color?: string }
const WHO: Record<string, string> = { public: 'kutubxonada', unlisted: 'faqat havola bilan ochiladi', private: "faqat siz ko'rasiz" };

/** "Mening testlarim" va "Saqlangan testlar": to'liq ro'yxat bir marta yuklanadi, qidiruv shu yerda. */
export default function OwnList({ tab, q }: { tab: 'mine' | 'saved'; q: string }) {
  const api = useApi();
  const toast = useToast();
  const fork = useFork();
  const [list, setList] = useState<LibraryQuiz[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [share, setShare] = useState<LibraryQuiz | null>(null);
  const [remove, setRemove] = useState<LibraryQuiz | null>(null);
  const [dialog, setDialog] = useState<'new-folder' | 'drop-folder' | null>(null);
  const [busy, setBusy] = useState(false);
  /** Birga yechish uchun tanlanayotgan testlar, tanlangan tartibda. null: oddiy ro'yxat */
  const [picked, setPicked] = useState<string[] | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api('GET', `/api/library/${tab}`);
      setList(d.quizzes || d.saved || []);
      setFolders(d.folders || []);
    } catch (e) { setError(e as ApiError); }
  }, [api, tab]);
  useEffect(() => { load(); }, [load]);

  /** So'rovni yuboradi, xato bo'lsa bildiradi. true — bajarildi */
  const run = async (method: string, url: string, body?: unknown): Promise<any> => {
    setBusy(true);
    try { return (await api(method, url, body)) || true; } catch (e: any) { toast.error(e.message); return null; } finally { setBusy(false); }
  };
  const patch = (id: string, change: Partial<LibraryQuiz>) => setList((l) => l && l.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const drop = (id: string) => setList((l) => l && l.filter((x) => x.id !== id));

  const publish = async (quiz: LibraryQuiz) => {
    const visibility = quiz.visibility === 'public' ? 'unlisted' : 'public';
    if (!(await run('PATCH', `/api/quizzes/${quiz.id}/settings`, { visibility }))) return;
    patch(quiz.id, { visibility });
    toast.success(visibility === 'public' ? "Test kutubxonaga qo'shildi." : 'Test kutubxonadan olindi, havolasi ishlaydi.');
  };
  const erase = async (quiz: LibraryQuiz, file = false) => {
    const d = await run('DELETE', `/api/quizzes/${quiz.id}${file ? '?file=1' : ''}`);
    if (!d) return;
    setRemove(null);
    const gone = new Set<string>(d.removed || [quiz.id]);
    setList((l) => l && l.filter((x) => !gone.has(x.id)));
    toast.success([file ? "Fayl o'chirildi." : "Test o'chirildi.", d.kept?.length && `Joy bo'shadi, saqlab qolindi: ${d.kept.join(', ')}.`].filter(Boolean).join(' '));
    // Saqlanib qolgan testda "vaqtincha" belgisi yo'qoladi
    if (d.kept?.length) load();
  };
  const unsave = async (quiz: LibraryQuiz) => {
    if (await run('DELETE', `/api/library/saved/${quiz.id}`)) { drop(quiz.id); toast.info('Saqlanganlardan olindi.'); }
  };
  const move = async (quiz: LibraryQuiz, folderId: string) => {
    if (await run('POST', `/api/library/saved/${quiz.id}`, { folderId })) patch(quiz.id, { folder_id: folderId || null });
  };
  const dropFolder = async () => {
    if (!(await run('DELETE', `/api/library/folders/${folder}`))) return;
    setFolders((f) => f.filter((x) => x.id !== folder));
    setList((l) => l && l.map((x) => (x.folder_id === folder ? { ...x, folder_id: null } : x)));
    setFolder('');
    setDialog(null);
  };

  const together = () => navigate(`/quiz/${picked![0]}?with=${picked!.slice(1).join(',')}`);
  const native = useMainButton(picked ? { text: 'Birga yechish', disabled: picked.length < 2, onClick: together } : null);
  useBackButton(picked && (() => setPicked(null)));

  if (error) return <EmptyState title={error.offline ? "Internet uzildi. Ro'yxat yuklanmadi." : error.message} action={<Button variant="outline" onClick={load}>Qayta urinish</Button>} />;
  if (!list) return <PageLoading />;
  if (!list.length) {
    return tab === 'mine'
      ? <EmptyState title="Hali test yo'q." action={<Button to="/create">Fayl yuklash</Button>}>O'qituvchi bergan faylni yuklang.</EmptyState>
      : <EmptyState title="Saqlangan test yo'q." action={<Button to="/library">Kutubxonani ko'rish</Button>}>Kutubxonadagi kartochkada «Saqlash»ni bossangiz, test shu yerda turadi.</EmptyState>;
  }

  const shown = list.filter((x) => (!folder || x.folder_id === folder) && plain(`${x.title} ${x.category || x.subject || ''}`).includes(plain(q.trim())));
  const parts = (quiz: LibraryQuiz) => (quiz.bundle_id ? list.filter((x) => x.bundle_id === quiz.bundle_id).length : 1);
  const chip = (on: boolean) => cn('flex min-h-11 items-center gap-2 rounded-xl border-[1.5px] px-4 font-bold', on ? 'border-block bg-block text-on-block' : 'border-line bg-paper hover:border-ink');

  const card = (quiz: LibraryQuiz) => {
    const mine = tab === 'mine';
    const solvable = (quiz.total_questions || 0) > 0;
    return (
      <IndexCard
        key={quiz.id}
        title={<Link to={mine && !solvable ? `/review/${quiz.id}` : quizUrl(quiz)} className="-my-2.5 block py-2.5 hover:text-link">{quiz.title}</Link>}
        aside={`${quiz.total_questions || 0} savol`}
        note={<>
          <p>{mine ? `${quiz.ticket_no ? `${String(quiz.ticket_no).padStart(2, '0')}-chipta, ` : ''}${WHO[quiz.visibility] || WHO.private}` : about(quiz)}</p>
          {mine && quiz.expires_at && <p className="mt-1 font-semibold text-ink">{temporaryShort(quiz.expires_at)}</p>}
          {mine && Boolean(quiz.review_count) && solvable && <Link to={`/review/${quiz.id}`} className="flex min-h-11 items-center font-semibold text-ink underline underline-offset-3">{quiz.review_count} ta savolni tekshiring</Link>}
          {mine && Boolean(quiz.reported_count) && <Link to={`/review/${quiz.id}`} className="flex min-h-11 items-center font-semibold text-ink underline underline-offset-3">{quiz.reported_count} ta savolda javob xato deyilgan</Link>}
          {!mine && folders.length > 0 && (
            <label className="mt-2 flex items-center gap-2.5">Papka
              <select value={quiz.folder_id || ''} disabled={busy} onChange={(e) => move(quiz, e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border-[1.5px] border-line bg-paper px-3 font-semibold text-ink">
                <option value="">Papkasiz</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          )}
        </>}
        actions={picked ? (
          <label className={cn('flex min-h-11.5 flex-auto items-center gap-3 rounded-xl border-[1.5px] px-4 font-bold', picked.includes(quiz.id) ? 'border-pen bg-pen-soft' : 'border-line', solvable ? 'cursor-pointer' : 'text-ink-3')}>
            <input
              type="checkbox" className="size-5 accent-pen" checked={picked.includes(quiz.id)} aria-label={quiz.title}
              disabled={!solvable || (picked.length >= MAX_TOGETHER && !picked.includes(quiz.id))}
              onChange={(e) => setPicked((l) => l && (e.target.checked ? [...l, quiz.id] : l.filter((x) => x !== quiz.id)))}
            />
            {!solvable ? "Tayyor savoli yo'q" : picked.includes(quiz.id) ? 'Tanlandi' : 'Tanlash'}
          </label>
        ) : <>
          <Button to={solvable ? `/quiz/${quiz.id}` : `/review/${quiz.id}`} size="sm" className="min-h-11.5 flex-auto rounded-xl">{solvable ? 'Yechish' : 'Javoblarni belgilash'}</Button>
          <Menu
            label={`${quiz.title}: yana`}
            items={[
              mine && { label: 'Tahrirlash', icon: Pencil, to: `/editor/${quiz.id}` },
              mine && solvable && parts(quiz) > 1 && { label: 'Butun faylni yechish', icon: Files, to: `/quiz/${quiz.id}?with=file` },
              solvable && { label: 'Kartochkalar', icon: Layers, to: `/flashcards/${quiz.id}` },
              solvable && quiz.visibility !== 'private' && { label: 'Ulashish', icon: Send, onSelect: () => setShare(quiz) },
              mine && solvable && { label: quiz.visibility === 'public' ? 'Kutubxonadan olish' : "Kutubxonaga qo'shish", icon: BookOpen, onSelect: () => publish(quiz) },
              !mine && { label: "O'zimga nusxa olish", icon: Copy, onSelect: () => fork(quiz) },
              mine ? { label: "O'chirish", icon: Trash2, danger: true, onSelect: () => setRemove(quiz) } : { label: 'Saqlanganlardan olish', icon: Trash2, danger: true, onSelect: () => unsave(quiz) },
            ]}
          />
        </>}
      />
    );
  };

  return (
    <>
      {tab === 'saved' && (
        <div className="mb-6 flex flex-wrap gap-2.5">
          {folders.length > 0 && <button type="button" aria-pressed={!folder} onClick={() => setFolder('')} className={chip(!folder)}>Hammasi</button>}
          {folders.map((f) => (
            <button key={f.id} type="button" aria-pressed={folder === f.id} onClick={() => setFolder(f.id)} className={chip(folder === f.id)}>
              <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: f.color || FOLDER_COLORS[0].value }} />{f.name}
            </button>
          ))}
          <button type="button" onClick={() => setDialog('new-folder')} className="flex min-h-11 items-center gap-2 px-2 font-bold text-link"><FolderPlus className="size-5" aria-hidden="true" />Yangi papka</button>
          {folder && <button type="button" onClick={() => setDialog('drop-folder')} className="flex min-h-11 items-center gap-2 px-2 font-bold text-red"><Trash2 className="size-5" aria-hidden="true" />Papkani o'chirish</button>}
        </div>
      )}
      <div className={cn('mb-4.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5', picked && 'sticky top-[calc(var(--nav-h)+var(--safe-top)+8px)] z-20 rounded-card border border-line bg-paper px-5 py-3 tma:top-2')}>
        <h2 aria-live="polite" className="text-[22px] font-extrabold tracking-[-0.01em]">
          {picked ? `Tanlandi: ${picked.length} ta test, ${list.reduce((s, x) => s + (picked.includes(x.id) ? x.total_questions || 0 : 0), 0)} savol` : `${q.trim() || folder ? 'Topildi' : 'Jami'}: ${shown.length} ta test`}
        </h2>
        {picked ? (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" size="sm" onClick={() => setPicked(null)}>Bekor qilish</Button>
            {!native && <Button size="sm" disabled={picked.length < 2} onClick={together}>Birga yechish</Button>}
          </div>
        ) : tab === 'mine' && list.filter((x) => x.total_questions).length > 1 && (
          <button type="button" onClick={() => setPicked([])} className="flex min-h-11 items-center gap-2 font-bold text-link"><ListChecks className="size-5" aria-hidden="true" />Birga yechish</button>
        )}
      </div>
      {shown.length ? <div className={cardGrid}>{shown.map(card)}</div> : <EmptyState title={folder && !q.trim() ? "Bu papka bo'sh." : 'Bunday test topilmadi.'}>{folder && !q.trim() ? "Kartochkadagi «Papka» ro'yxatidan shu papkani tanlang." : "Boshqa so'z bilan qidirib ko'ring."}</EmptyState>}

      {share && <ShareDialog quiz={share} onClose={() => setShare(null)} />}
      {remove && (
        <Dialog
          title="Test o'chirilsinmi?"
          onClose={() => setRemove(null)}
          actions={<>
            <Button variant="outline" size="sm" onClick={() => setRemove(null)}>Bekor qilish</Button>
            {parts(remove) > 1 && <Button variant="outline" size="sm" loading={busy} className="border-red-line text-red" onClick={() => erase(remove, true)}>Butun faylni o'chirish</Button>}
            <Button size="sm" loading={busy} className="bg-red-solid hover:bg-red-solid/90" onClick={() => erase(remove)}>{parts(remove) > 1 ? "Shu qismni o'chirish" : "O'chirish"}</Button>
          </>}
        >
          «{remove.title}» ro'yxatdan va kutubxonadan yo'qoladi, havolasi ochilmaydi. Yechilgan natijalar tarixda qoladi.
          {parts(remove) > 1 && ` Bu fayl ${parts(remove)} qismdan iborat. Limitda u bitta hisoblanadi, joy hamma qismi o'chganda bo'shaydi.`}
        </Dialog>
      )}
      {dialog === 'drop-folder' && (
        <Dialog
          title="Papka o'chirilsinmi?"
          onClose={() => setDialog(null)}
          actions={<><Button variant="outline" size="sm" onClick={() => setDialog(null)}>Bekor qilish</Button><Button size="sm" loading={busy} onClick={dropFolder}>O'chirish</Button></>}
        >
          Ichidagi testlar saqlanganlarda papkasiz qoladi.
        </Dialog>
      )}
      {dialog === 'new-folder' && <NewFolder onClose={() => setDialog(null)} onMade={(f) => { setFolders((l) => [f, ...l]); setDialog(null); }} />}
    </>
  );
}

function NewFolder({ onClose, onMade }: { onClose: () => void; onMade: (f: Folder) => void }) {
  const api = useApi();
  const toast = useToast();
  const [name, setName] = useState('');
  const [color, setColor] = useState(FOLDER_COLORS[0].value);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { onMade((await api('POST', '/api/library/folders', { name: name.trim(), color })).folder); } catch (e: any) { toast.error(e.message); setBusy(false); }
  };
  return (
    <Dialog
      title="Yangi papka"
      onClose={onClose}
      actions={<><Button variant="outline" size="sm" onClick={onClose}>Bekor qilish</Button><Button size="sm" loading={busy} disabled={!name.trim()} onClick={create}>Yaratish</Button></>}
    >
      <label className="block font-semibold text-ink">Nomi
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(); }} maxLength={50} autoFocus placeholder="Masalan: qishki sessiya" className={`${field} mt-1.5`} />
      </label>
      <div role="group" aria-label="Rangi" className="mt-4 flex flex-wrap gap-2">
        {FOLDER_COLORS.map((c) => (
          <button key={c.value} type="button" aria-label={c.name} aria-pressed={color === c.value} onClick={() => setColor(c.value)} className={cn('size-11 rounded-full border-4 border-paper', color === c.value && 'ring-2 ring-ink')} style={{ backgroundColor: c.value }} />
        ))}
      </div>
    </Dialog>
  );
}
