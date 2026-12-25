import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, X, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

export interface AdminOrder {
  id: string;
  user_id: string;
  first_name?: string;
  username?: string;
  plan: string;
  amount: number;
  payment_method?: string;
  stars_amount?: number | null;
  status: string;
  proof_image?: string | null;
  created_at: string;
}

interface Props {
  order: AdminOrder;
  onClose: () => void;
  onDone: (message: string) => void;
}

/** Karta orqali to'lovni tekshirish: chek rasmi, tasdiqlash yoki sabab bilan rad etish. */
export default function OrderReview({ order, onClose, onDone }: Props) {
  const { authFetch } = useAuth();
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState('');

  // Chek himoyalangan: <img src> token yubormaydi, shuning uchun authFetch + blob
  useEffect(() => {
    if (!order.proof_image) return;
    let url = '';
    let cancelled = false;
    authFetch(order.proof_image)
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setImageUrl(url);
      })
      .catch(() => { if (!cancelled) setImageError("Chek rasmini ochib bo'lmadi."); });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // authFetch har token yangilanishida o'zgaradi; rasm bir marta yuklanadi
  }, [order.proof_image]);

  const decide = async (action: 'approve' | 'reject') => {
    setBusy(action);
    setError('');
    try {
      const res = await authFetch(`/api/admin/orders/${order.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(action === 'reject' ? { reason: reason.trim() || undefined } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Amal bajarilmadi.');
      onDone(data.message);
    } catch (err: any) {
      setError(err.message);
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid grid-cols-1 place-items-center overflow-y-auto bg-block/60 p-4" role="dialog" aria-modal="true" aria-label="To'lov chekini tekshirish">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 rounded-card bg-paper border border-line space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-extrabold text-ink">To'lovni tekshirish</h3>
            <p className="text-xs text-ink-3 mt-1">
              {order.first_name || order.user_id}{order.username ? ` (@${order.username})` : ''} · <span className="">{order.plan}</span> · {(order.amount || 0).toLocaleString()} so'm
            </p>
            <p className="font-mono text-xs text-ink-3 mt-1 break-all">{order.id}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Yopish" className="w-11 h-11 flex items-center justify-center rounded-xl text-ink-3 hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="min-h-40 rounded-btn border border-line bg-paper flex items-center justify-center">
          {imageUrl ? (
            <img src={imageUrl} alt="To'lov cheki" className="max-h-[50vh] w-auto rounded-btn" />
          ) : (
            <p className="text-xs text-ink-3 p-6">
              {imageError || (order.proof_image ? 'Chek yuklanmoqda...' : 'Chek yuklanmagan.')}
            </p>
          )}
        </div>

        <label className="block text-xs font-bold text-ink-2">
          Rad etish sababi (talabaga yuboriladi)
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            placeholder="Masalan: chekdagi summa mos kelmadi"
            className="mt-1 w-full bg-paper border border-line rounded-btn px-3 py-2.5 text-sm text-ink"
          />
        </label>

        {error && <p className="text-xs text-red">{error}</p>}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => decide('reject')}
            disabled={busy !== null}
            className="min-h-11 rounded-xl border border-red-line/40 text-red text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />} Rad etish
          </button>
          <button
            type="button"
            onClick={() => decide('approve')}
            disabled={busy !== null}
            className="min-h-11 rounded-xl bg-green-solid text-on-pen text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Tasdiqlash
          </button>
        </div>
      </div>
    </div>
  );
}
