import { useState } from 'react';
import { useApi } from '../../lib/api';
import { cn } from '../../lib/utils';
import { Button, buttonClass } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { PLAN_NAMES } from './shared';

interface Result { successCount: number; failureCount: number; results: { id?: string; identifier?: string; success: boolean; message?: string }[] }

/** CSV yoki matndan: har qatorda birinchi ustun ID yoki @username. Sarlavha qatori tashlab ketiladi. */
const idsOf = (text: string) => text.split(/\r?\n/).flatMap((line) => (line.includes(';') || line.includes('\t') ? [line.split(/[;\t]/)[0]] : line.split(',')))
  .map((v) => v.trim().replace(/^"|"$/g, '')).filter((v) => v && !/^(id|user_?id|username|telegram_?id)$/i.test(v));

/** Guruh yoki ro'yxatga bir yo'la obuna berish */
export default function BulkGrant({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const api = useApi();
  const [text, setText] = useState('');
  const [plan, setPlan] = useState('start');
  const [days, setDays] = useState('30');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const ids = idsOf(text);

  const grant = async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await api('POST', '/api/admin/subscriptions/bulk', { users: ids, plan, durationDays: Number(days), reason: reason.trim() || undefined }));
      onDone();
    } catch (e: any) { setError(e.data?.details?.[0]?.message || e.message); }
    setBusy(false);
  };

  if (result) {
    const failed = result.results.filter((r) => !r.success);
    return (
      <Dialog title={`${result.successCount} kishiga obuna berildi`} onClose={onClose} actions={<Button size="sm" onClick={onClose}>Yopish</Button>}>
        {failed.length > 0 && <><p>{failed.length} tasi berilmadi:</p><ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-[15px]">{failed.map((r, i) => <li key={i}><b className="font-mono text-ink">{r.identifier ?? r.id}</b>: {r.message}</li>)}</ul></>}
      </Dialog>
    );
  }
  return (
    <Dialog
      title="Ro'yxatga obuna berish"
      onClose={busy ? undefined : onClose}
      className="w-[min(520px,calc(100vw-24px))]"
      actions={<><Button size="sm" variant="outline" disabled={busy} onClick={onClose}>Bekor qilish</Button><Button size="sm" loading={busy} disabled={!ids.length || !(Number(days) >= 1)} onClick={grant}>{ids.length ? `${ids.length} kishiga berish` : 'Berish'}</Button></>}
    >
      <div className="space-y-4">
        <label className="block font-semibold text-ink">Telegram ID yoki @username, har qatorga bittadan
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={'123456789\n@ali_talaba'} className={cn(field, 'mt-1.5 font-mono text-[15px]')} />
        </label>
        <label className={buttonClass('outline', 'sm', 'cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-pen')}>CSV fayldan olish
          <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setText(idsOf(await f.text()).join('\n')); }} />
        </label>
        <GrantFields plan={plan} days={days} reason={reason} onPlan={setPlan} onDays={setDays} onReason={setReason} />
        <p role="alert" className="font-semibold text-red">{error}</p>
      </div>
    </Dialog>
  );
}

interface GrantProps { plan: string; days: string; reason: string; onPlan: (v: string) => void; onDays: (v: string) => void; onReason: (v: string) => void }
export function GrantFields({ plan, days, reason, onPlan, onDays, onReason }: GrantProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="block font-semibold text-ink">Tarif
          <select value={plan} onChange={(e) => onPlan(e.target.value)} className={cn(field, 'mt-1.5')}>{['start', 'pro', 'master'].map((p) => <option key={p} value={p}>{PLAN_NAMES[p]}</option>)}</select>
        </label>
        <label className="block font-semibold text-ink">Necha kun
          <input type="number" min={1} max={3650} inputMode="numeric" value={days} onChange={(e) => onDays(e.target.value)} className={cn(field, 'mt-1.5')} />
        </label>
      </div>
      <label className="block font-semibold text-ink">Sabab <span className="font-normal text-ink-3">(jurnal uchun)</span>
        <input value={reason} maxLength={300} onChange={(e) => onReason(e.target.value)} className={cn(field, 'mt-1.5')} />
      </label>
    </>
  );
}
