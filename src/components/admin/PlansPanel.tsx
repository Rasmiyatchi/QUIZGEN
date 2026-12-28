import { useEffect, useState } from 'react';
import { cn } from '../../lib/utils';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { field } from '../ui/field';
import AiUsagePanel from './AiUsagePanel';
import { Status } from './shared';

type AuthFetch = (url: string, init?: RequestInit) => Promise<Response>;

interface PlanRow {
  id: 'free' | 'start' | 'pro' | 'master';
  name: string;
  subtitle: string;
  priceSom: number;
  durationDays: number;
  isActive: boolean;
  features: string[];
  entitlements: Record<string, any>;
}

interface Props {
  authFetch: AuthFetch;
  notify: (kind: 'success' | 'error', text: string) => void;
}

const LIMITS = [['ai_daily_limit', "AI so'rov, kuniga"], ['ai_explain_daily', 'AI izoh, kuniga'], ['max_questions', 'Bitta testda savol'], ['max_quizzes', "Testlar soni, fayl bo'yicha"], ['library_saves', 'Saqlangan testlar'], ['room_analysis_people', 'Xona tahlili, kishigacha']] as const;
const SWITCHES = [['editor', 'Tahrirlash'], ['flashcards', 'Kartochkalar'], ['wrong_only', 'Faqat xatolarni ishlash']] as const;
const FORMATS = ['txt', 'docx', 'xlsx', 'json'] as const;

/** Admin: tariflar (narx, muddat, ruxsatlar) va AI o'chirgich. Stars narxi: PaymentsPanel. Odamning shaxsiy AI limiti: UserCard. */
export default function PlansPanel({ authFetch, notify }: Props) {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [explain, setExplain] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [resetting, setResetting] = useState<PlanRow | null>(null);

  const load = async () => {
    const [p, a] = await Promise.all([authFetch('/api/admin/plans'), authFetch('/api/admin/settings/ai')]);
    if (!p.ok || !a.ok) throw new Error();
    setPlans((await p.json()).plans);
    const ai = await a.json();
    setAiEnabled(ai.enabled);
    setExplain(Boolean(ai.explain));
  };
  useEffect(() => {
    load().catch(() => notify('error', "Tariflarni yuklab bo'lmadi"));
  }, []);

  const patch = (id: string, changes: Partial<PlanRow>) => setPlans((list) => list.map((p) => (p.id === id ? { ...p, ...changes, entitlements: { ...p.entitlements, ...changes.entitlements } } : p)));
  const post = (url: string, method: string, body?: unknown) => authFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

  const save = async (p: PlanRow) => {
    setSaving(p.id);
    try {
      const { name, subtitle, entitlements } = p;
      const features = p.features.map((f) => f.trim()).filter(Boolean);
      const res = await post(`/api/admin/plans/${p.id}`, 'PUT', { name, subtitle, features, entitlements, ...(p.id !== 'free' && { priceSom: p.priceSom, durationDays: p.durationDays, isActive: p.isActive }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details?.[0]?.message || data.error || 'Xatolik');
      patch(p.id, data.plan);
      notify('success', `${name} saqlandi`);
    } catch (e: any) {
      notify('error', e.message);
    }
    setSaving(null);
  };

  const reset = async (p: PlanRow) => {
    setSaving(p.id);
    const res = await post(`/api/admin/plans/${p.id}/reset`, 'POST').catch(() => null);
    if (res?.ok) {
      patch(p.id, (await res.json()).plan);
      notify('success', "Boshlang'ich qiymatlar tiklandi");
    } else notify('error', "Tiklab bo'lmadi");
    setSaving(null);
    setResetting(null);
  };

  const toggleAi = async () => {
    setSaving('ai');
    const res = await post('/api/admin/settings/ai', 'POST', { enabled: !aiEnabled }).catch(() => null);
    if (res?.ok) {
      setAiEnabled(!aiEnabled);
      notify('success', aiEnabled ? "AI o'chirildi" : 'AI yoqildi');
    } else notify('error', "Sozlamani o'zgartirib bo'lmadi");
    setSaving(null);
  };

  const toggleExplain = async () => {
    setSaving('explain');
    const res = await post('/api/admin/settings/ai-explain', 'POST', { enabled: !explain }).catch(() => null);
    if (res?.ok) {
      setExplain(!explain);
      notify('success', explain ? "AI izoh o'chirildi" : 'AI izoh yoqildi');
    } else notify('error', "Sozlamani o'zgartirib bo'lmadi");
    setSaving(null);
  };

  const card = 'rounded-card border border-line bg-paper p-5';
  const label = 'block text-[15px] font-semibold text-ink';
  const input = cn(field, 'mt-1 px-3 py-2');
  const check = 'flex min-h-11 cursor-pointer items-center gap-2 text-[15px] font-semibold text-ink-2';

  return (
    <div className="space-y-5">
      <div className={cn(card, 'flex flex-wrap items-center justify-between gap-4')}>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-ink">AI bilan savol tuzish {aiEnabled !== null && <Status of={aiEnabled ? ['Yoqilgan', 'good'] : ["O'chirilgan", 'bad']} />}</h2>
          <p className="text-[15px] text-ink-2">O'chirilsa, sayt va botda AI test tuzish to'xtaydi. Fayl yuklash va qo'lda yaratish ishlayveradi.</p>
        </div>
        {aiEnabled !== null && <Button size="sm" variant="outline" loading={saving === 'ai'} onClick={toggleAi}>{aiEnabled ? "AI ni o'chirish" : 'AI ni yoqish'}</Button>}
      </div>

      <div className={cn(card, 'flex flex-wrap items-center justify-between gap-4')}>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-ink">Savolga AI izoh {aiEnabled !== null && <Status of={!explain ? ["O'chirilgan", 'plain'] : aiEnabled ? ['Yoqilgan', 'good'] : ["AI o'chiq, ishlamaydi", 'wait']} />}</h2>
          <p className="text-[15px] text-ink-2">Talaba izohi yo'q savolda, faqat bosilganda yoziladi. Bir xil savolga bir marta pul ketadi, keyin hammaga tayyori ko'rinadi. Xarajati umumiy kunlik AI budjetidan.</p>
        </div>
        {aiEnabled !== null && <Button size="sm" variant="outline" loading={saving === 'explain'} onClick={toggleExplain}>{explain ? "AI izohni o'chirish" : 'AI izohni yoqish'}</Button>}
      </div>

      <AiUsagePanel authFetch={authFetch} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {plans.map((p) => (
          <form key={p.id} aria-label={p.name} className={cn(card, 'space-y-3')} onSubmit={(e) => { e.preventDefault(); save(p); }}>
            <div className="grid grid-cols-2 gap-3">
              <label className={label}>Nomi<input className={input} required minLength={2} maxLength={60} value={p.name} onChange={(e) => patch(p.id, { name: e.target.value })} /></label>
              <label className={label}>Izohi<input className={input} maxLength={120} value={p.subtitle ?? ''} onChange={(e) => patch(p.id, { subtitle: e.target.value })} /></label>
              {p.id !== 'free' && <>
                <label className={label}>Narxi, so'm<input type="number" required min={1000} className={input} value={p.priceSom || ''} onChange={(e) => patch(p.id, { priceSom: Number(e.target.value) })} /></label>
                <label className={label}>Muddati, kun<input type="number" required min={1} max={3650} className={input} value={p.durationDays || ''} onChange={(e) => patch(p.id, { durationDays: Number(e.target.value) })} /></label>
              </>}
              {LIMITS.map(([key, name]) => (
                <label key={key} className={label}>{name}<input type="number" required min={key.startsWith('max') ? 1 : 0} className={input} value={p.entitlements[key] ?? ''} onChange={(e) => patch(p.id, { entitlements: { [key]: e.target.value === '' ? '' : Number(e.target.value) } })} /></label>
              ))}
            </div>
            <div className="flex flex-wrap gap-x-5">
              {SWITCHES.map(([key, name]) => <label key={key} className={check}><input type="checkbox" className="size-5 accent-pen" checked={Boolean(p.entitlements[key])} onChange={(e) => patch(p.id, { entitlements: { [key]: e.target.checked } })} />{name}</label>)}
            </div>
            <div className="flex flex-wrap items-center gap-x-5">
              <span className="text-[15px] font-semibold text-ink">Yuklab olish:</span>
              {FORMATS.map((f) => {
                const now: string[] = p.entitlements.export_formats || [];
                return <label key={f} className={check}><input type="checkbox" className="size-5 accent-pen" checked={now.includes(f)} onChange={(e) => patch(p.id, { entitlements: { export_formats: e.target.checked ? [...now, f] : now.filter((x) => x !== f) } })} />.{f}</label>;
              })}
            </div>
            {Boolean(p.entitlements.priority) && <p className="text-[15px] text-ink-3">Ustuvor tezlik: ishlatilmaydi. Hamma tarif bir xil tezlikda ishlaydi, uni ro'yxatda va'da qilmang.</p>}
            <label className={label}>Tariflar sahifasidagi ro'yxat, har qatorda bitta<textarea rows={4} className={cn(input, 'text-[15px]')} value={p.features.join('\n')} onChange={(e) => patch(p.id, { features: e.target.value.split('\n') })} /></label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {p.id !== 'free' ? <label className={check}><input type="checkbox" className="size-5 accent-pen" checked={p.isActive} onChange={(e) => patch(p.id, { isActive: e.target.checked })} />Sotuvda</label> : <span className="text-[15px] text-ink-3">Bepul tarif doim ochiq</span>}
              <div className="flex gap-2"><Button size="sm" variant="quiet" onClick={() => setResetting(p)}>Boshlang'ich holat</Button><Button type="submit" size="sm" loading={saving === p.id && !resetting}>Saqlash</Button></div>
            </div>
          </form>
        ))}
      </div>

      {resetting && (
        <Dialog title={`${resetting.name}: boshlang'ich holat`} onClose={saving ? undefined : () => setResetting(null)} actions={<><Button size="sm" variant="outline" disabled={Boolean(saving)} onClick={() => setResetting(null)}>Bekor qilish</Button><Button size="sm" loading={Boolean(saving)} onClick={() => reset(resetting)}>Tiklash</Button></>}>
          <p>Siz o'zgartirgan nom, narx, muddat va limitlar o'rniga dastur bilan kelgan qiymatlar qo'yiladi. Stars narxi o'zgarmaydi.</p>
        </Dialog>
      )}
    </div>
  );
}
