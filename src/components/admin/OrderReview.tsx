import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useApi } from '../../lib/api';
import { timeText } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import { fullName, methodText, ORDER_STATUS, Person, PLAN_NAMES, priceText, Status, type AdminOrder } from './shared';

interface SameProof { id: string; user_id: string; first_name: string | null; status: string; created_at: string }
type Action = 'approve' | 'reject' | 'refund' | 'reopen';

const REASONS = ["Pul kartaga tushmagan", "Summa mos kelmadi", "Chek rasmi o'qilmaydi", "Bu chek avval ishlatilgan"];

/** Bitta buyurtma: chek rasmi, tasdiqlash yoki sabab bilan rad etish, to'langanini qaytarish. */
export default function OrderReview({ id, onClose, onDone, onUser }: { id: string; onClose: () => void; onDone: () => void; onUser: (id: string) => void }) {
  const api = useApi();
  const { authFetch } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<{ order: AdminOrder; sameProof: SameProof[] } | null>(null);
  const [error, setError] = useState('');
  const [image, setImage] = useState('');
  const [zoom, setZoom] = useState(false);
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState<'reject' | 'refund' | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);

  // authFetch har token yangilanishida o'zgaradi, buyurtma esa bir marta yuklanadi
  useEffect(() => {
    let alive = true;
    api('GET', `/api/admin/orders/${id}`).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id]);

  // Chek himoyalangan: <img src> token yubormaydi, shuning uchun authFetch + blob
  const proof = data?.order.proof_image;
  useEffect(() => {
    if (!proof) return;
    let url = '';
    let alive = true;
    authFetch(proof)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
      .then((blob) => { if (alive) setImage(url = URL.createObjectURL(blob)); })
      .catch(() => { if (alive) setImage('error'); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [proof]);

  const act = async (action: Action) => {
    setBusy(action);
    setError('');
    try {
      const d = await api('POST', `/api/admin/orders/${id}/${action}`, action === 'reject' ? { reason: reason.trim() || undefined } : {});
      toast.success(d.message);
      onDone();
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };

  const o = data?.order;
  const open = o && (o.status === 'pending_review' || o.status === 'pending');
  const refundable = o?.status === 'completed' && (o.payment_method === 'manual' || o.payment_method === 'stars');
  return (
    <Dialog
      title={o?.status === 'pending_review' ? 'Chekni tekshirish' : 'Buyurtma'}
      onClose={busy ? undefined : onClose}
      className="w-[min(560px,calc(100vw-24px))]"
      actions={o && (asking === 'reject' ? <>
        <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => setAsking(null)}>Orqaga</Button>
        <Button size="sm" className="bg-red-solid text-on-pen hover:bg-red-solid/90" loading={busy === 'reject'} onClick={() => act('reject')}>Rad etish</Button>
      </> : asking === 'refund' ? <>
        <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => setAsking(null)}>Orqaga</Button>
        <Button size="sm" className="bg-red-solid text-on-pen hover:bg-red-solid/90" loading={busy === 'refund'} onClick={() => act('refund')}>{o.payment_method === 'stars' ? "Stars'ni qaytarish" : 'Pulni qaytardim'}</Button>
      </> : <>
        {o.status === 'pending_review' && <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => setAsking('reject')}>Rad etish</Button>}
        {open && <Button size="sm" variant={o.status === 'pending' ? 'outline' : 'primary'} loading={busy === 'approve'} onClick={() => act('approve')}>{o.status === 'pending' ? 'Pul tushgan, tasdiqlash' : 'Tasdiqlash'}</Button>}
        {o.status === 'cancelled' && o.proof_image && <Button size="sm" variant="outline" loading={busy === 'reopen'} onClick={() => act('reopen')}>Ko'rikka qaytarish</Button>}
        {refundable && <Button size="sm" variant="outline" onClick={() => setAsking('refund')}>Pulni qaytarish</Button>}
        {!open && <Button size="sm" onClick={onClose}>Yopish</Button>}
      </>)}
    >
      {!o ? <p role={error ? 'alert' : undefined} className={cn(error && 'font-semibold text-red')}>{error || 'Yuklanmoqda…'}</p> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-[26px] leading-tight font-bold text-ink">{priceText(o)}</p>
            <Status of={ORDER_STATUS[o.status]} />
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
            <dt className="text-ink-3">Kim</dt>
            <dd><button type="button" onClick={() => onUser(o.user_id)} className="-my-2 min-h-11 text-left underline decoration-line underline-offset-4 hover:decoration-ink"><Person name={fullName(o)} username={o.username} id={o.user_id} /></button></dd>
            <dt className="text-ink-3">Tarif</dt><dd className="font-semibold text-ink">{PLAN_NAMES[o.plan] ?? o.plan}, {methodText(o)}{o.promo_code && `, promokod ${o.promo_code}`}</dd>
            <dt className="text-ink-3">Ochilgan</dt><dd>{timeText(o.created_at)}</dd>
            <dt className="text-ink-3">Raqami</dt><dd className="font-mono text-sm break-all">{o.id}</dd>
            {o.reviewed_at && <><dt className="text-ink-3">Tekshirdi</dt><dd>{o.reviewer_name || o.reviewed_by}, {timeText(o.reviewed_at)}{o.admin_note && <span className="block">{o.admin_note}</span>}</dd></>}
          </dl>

          {data!.sameProof.length > 0 && (
            <div className="flex gap-2.5 rounded-xl border border-red-line/50 bg-red-soft p-3 text-[15px] text-red">
              <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div><b>Aynan shu rasm boshqa buyurtmada ham bor.</b>{data!.sameProof.map((s) => <span key={s.id} className="block">{s.first_name || s.user_id}, {timeText(s.created_at)}: {(ORDER_STATUS[s.status]?.[0] ?? s.status).toLowerCase()}</span>)}</div>
            </div>
          )}

          {asking === 'reject' ? (
            <div>
              <label className="block font-semibold text-ink">Rad etish sababi. Xaridorga botda yuboriladi
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Sababni tanlang yoki yozing" className={cn(field, 'mt-1.5')} />
              </label>
              <div className="mt-2.5 flex flex-wrap gap-1.5">{REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={cn('min-h-11 rounded-xl border px-3 text-[15px] font-semibold', reason === r ? 'border-pen bg-pen-soft text-ink' : 'border-line hover:border-ink')}>{r}</button>)}</div>
            </div>
          ) : asking === 'refund' ? (
            <p className="text-ink">{o.payment_method === 'stars'
              ? `${o.stars_amount} Stars xaridorga qaytadi, tarifi yopiladi. Buni ortga qaytarib bo'lmaydi.`
              : "Avval pulni o'z bank ilovangizdan xaridorga o'tkazing. Bu tugma pul o'tkazmaydi: buyurtma \"qaytarilgan\" bo'ladi, tarif yopiladi va xaridorga xabar boradi."}</p>
          ) : (
            <>
              {o.payment_method === 'manual' || o.proof_image ? (
                <div className="flex min-h-[160px] items-center justify-center rounded-xl border border-line bg-desk p-3">
                  {image && image !== 'error'
                    ? <button type="button" aria-pressed={zoom} title={zoom ? 'Kichraytirish' : 'Kattalashtirish'} onClick={() => setZoom(!zoom)} className={cn(zoom ? 'w-full cursor-zoom-out' : 'cursor-zoom-in')}><img src={image} alt="To'lov cheki" className={cn('mx-auto rounded-lg', zoom ? 'w-full' : 'max-h-[34vh] w-auto')} /></button>
                    : <p className="text-ink-3">{image === 'error' ? "Chek rasmini ochib bo'lmadi." : o.proof_image ? 'Chek yuklanmoqda…' : 'Chek hali yuborilmagan.'}</p>}
                </div>
              ) : null}
              {open && <p className="text-[15px]">{o.status === 'pending' ? "Chek yo'q. Pul tushganini bank ilovangizda ko'rgan bo'lsangizgina tasdiqlang." : `Bank ilovangizda ${priceText(o)} tushganini ko'ring. Chek rasmining o'zi pul tushganini bildirmaydi.`}</p>}
            </>
          )}
          <p role="alert" className="font-semibold text-red">{error}</p>
        </div>
      )}
    </Dialog>
  );
}
