import React, { useEffect, useState } from 'react';
import { Cpu, Save, RotateCcw, Power, UserCog } from 'lucide-react';
import { cn } from '../../lib/utils';
import AiUsagePanel from './AiUsagePanel';

type AuthFetch = (url: string, init?: RequestInit) => Promise<Response>;

interface PlanRow {
  id: 'free' | 'start' | 'pro' | 'master';
  name: string;
  subtitle: string;
  priceSom: number;
  /** null: Stars bilan sotilmaydi */
  starsPrice: number | null;
  durationDays: number;
  isActive: boolean;
  features: string[];
  entitlements: Record<string, any>;
}

interface Props {
  authFetch: AuthFetch;
  notify: (kind: 'success' | 'error', text: string) => void;
}

const BOOL_FEATURES: { key: string; label: string }[] = [
  { key: 'editor', label: 'Editor' },
  { key: 'flashcards', label: 'Flashcards' },
  { key: 'wrong_only', label: 'Faqat xatolar' },
];

/** Admin: tariflar CRUD (narx, muddat, ruxsatlar), AI o'chirgich va foydalanuvchining shaxsiy AI limiti. */
export default function PlansPanel({ authFetch, notify }: Props) {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [limitUserId, setLimitUserId] = useState('');
  const [limitValue, setLimitValue] = useState<string>('');

  const load = async () => {
    const [p, a] = await Promise.all([authFetch('/api/admin/plans'), authFetch('/api/admin/settings/ai')]);
    if (p.ok) setPlans((await p.json()).plans);
    if (a.ok) setAiEnabled((await a.json()).enabled);
  };
  useEffect(() => {
    load().catch(() => notify('error', "Tariflarni yuklab bo'lmadi"));
  }, []);

  const patch = (id: string, changes: Partial<PlanRow> | { entitlements: Record<string, any> }) =>
    setPlans((list) =>
      list.map((p) =>
        p.id === id
          ? ({ ...p, ...changes, entitlements: { ...p.entitlements, ...((changes as any).entitlements || {}) } } as PlanRow)
          : p
      )
    );

  const save = async (p: PlanRow) => {
    setSaving(p.id);
    try {
      const body: any = { name: p.name, entitlements: p.entitlements };
      if (p.id !== 'free') {
        body.priceSom = p.priceSom;
        body.starsPrice = p.starsPrice;
        body.durationDays = p.durationDays;
        body.isActive = p.isActive;
      }
      const res = await authFetch(`/api/admin/plans/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details?.[0]?.message || data.error || 'Xatolik');
      notify('success', `${p.name} saqlandi`);
      await load();
    } catch (e: any) {
      notify('error', e.message);
    } finally {
      setSaving(null);
    }
  };

  const reset = async (id: string) => {
    const res = await authFetch(`/api/admin/plans/${id}/reset`, { method: 'POST' });
    if (res.ok) {
      notify('success', 'Boshlang\'ich qiymatlar tiklandi');
      load();
    } else notify('error', 'Tiklab bo\'lmadi');
  };

  const toggleAi = async () => {
    const res = await authFetch('/api/admin/settings/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !aiEnabled }),
    });
    if (res.ok) {
      setAiEnabled(!aiEnabled);
      notify('success', !aiEnabled ? 'AI yoqildi' : "AI o'chirildi");
    } else notify('error', "Sozlamani o'zgartirib bo'lmadi");
  };

  const applyLimit = async (clear: boolean) => {
    if (!limitUserId.trim()) return notify('error', 'Foydalanuvchi ID sini kiriting');
    const limit = clear ? null : Number(limitValue);
    if (!clear && (!Number.isInteger(limit) || (limit as number) < 0)) return notify('error', "Limit 0 yoki undan katta butun son bo'lishi kerak");
    const res = await authFetch(`/api/admin/users/${encodeURIComponent(limitUserId.trim())}/ai-limit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit, resetToday: clear }),
    });
    const data = await res.json();
    if (res.ok) notify('success', `AI limiti: ${data.entitlements.entitlements.ai_daily_limit} / kun`);
    else notify('error', data.error || 'Xatolik');
  };

  const card = 'p-5 rounded-card bg-paper border border-line';
  const input = 'w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs text-ink focus:border-pen';

  return (
    <div className="space-y-6">
      {/* AI o'chirgich */}
      <div className={cn(card, 'flex items-center justify-between gap-4 flex-wrap')}>
        <div className="flex items-center gap-3">
          <Cpu className={cn('w-5 h-5', aiEnabled ? 'text-green' : 'text-red')} />
          <div>
            <div className="text-sm font-bold text-ink">AI generatsiya (o'chirgich)</div>
            <div className="text-xs text-ink-3">O'chirilsa web va botda AI test yaratish to'xtaydi; HEMIS fayl va qo'lda yaratish ishlayveradi.</div>
          </div>
        </div>
        <button
          onClick={toggleAi}
          className={cn(
            'px-4 py-2 rounded-btn text-xs font-bold flex items-center gap-2',
            aiEnabled ? 'bg-red-solid hover:opacity-90 text-on-pen' : 'bg-green-solid hover:opacity-90 text-on-pen'
          )}
        >
          <Power className="w-3.5 h-3.5" /> {aiEnabled ? "AI ni o'chirish" : 'AI ni yoqish'}
        </button>
      </div>

      <AiUsagePanel authFetch={authFetch} />

      {/* Tariflar */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {plans.map((p) => (
          <div key={p.id} className={card}>
            <div className="flex items-center justify-between mb-4 gap-3">
              <input className={cn(input, 'font-extrabold max-w-[220px]')} value={p.name} onChange={(e) => patch(p.id, { name: e.target.value })} aria-label="Tarif nomi" />
              <span className="text-xs font-bold text-ink-3">{p.id}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-3">
              <label className="text-xs text-ink-3 font-bold">
                Narx (so'm)
                <input type="number" min={1000} disabled={p.id === 'free'} className={input} value={p.priceSom}
                  onChange={(e) => patch(p.id, { priceSom: Number(e.target.value) })} />
              </label>
              <label className="text-xs text-ink-3 font-bold">
                Muddat (kun)
                <input type="number" min={1} disabled={p.id === 'free'} className={input} value={p.durationDays}
                  onChange={(e) => patch(p.id, { durationDays: Number(e.target.value) })} />
              </label>
              {p.id !== 'free' && (
                <label className="col-span-2 text-xs text-ink-3 font-bold">
                  Narx (Telegram Stars), bo'sh qolsa Stars bilan sotilmaydi
                  <input type="number" min={1} className={input} value={p.starsPrice ?? ''}
                    onChange={(e) => patch(p.id, { starsPrice: e.target.value ? Number(e.target.value) : null })} />
                </label>
              )}
              <label className="text-xs text-ink-3 font-bold">
                AI / kun
                <input type="number" min={0} className={input} value={p.entitlements.ai_daily_limit}
                  onChange={(e) => patch(p.id, { entitlements: { ai_daily_limit: Number(e.target.value) } })} />
              </label>
              <label className="text-xs text-ink-3 font-bold">
                Maks. savol / test
                <input type="number" min={1} className={input} value={p.entitlements.max_questions}
                  onChange={(e) => patch(p.id, { entitlements: { max_questions: Number(e.target.value) } })} />
              </label>
            </div>

            <div className="flex flex-wrap gap-3 mb-3">
              {BOOL_FEATURES.map((f) => (
                <label key={f.key} className="flex items-center gap-1.5 text-xs text-ink-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={Boolean(p.entitlements[f.key])}
                    onChange={(e) => patch(p.id, { entitlements: { [f.key]: e.target.checked } })} />
                  {f.label}
                </label>
              ))}
              {(['txt', 'docx', 'xlsx', 'json'] as const).map((fmt) => (
                <label key={fmt} className="flex items-center gap-1.5 text-xs text-ink-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={(p.entitlements.export_formats || []).includes(fmt)}
                    onChange={(e) => {
                      const cur: string[] = p.entitlements.export_formats || [];
                      patch(p.id, { entitlements: { export_formats: e.target.checked ? [...cur, fmt] : cur.filter((x) => x !== fmt) } });
                    }} />
                  .{fmt}
                </label>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              {p.id !== 'free' ? (
                <label className="flex items-center gap-1.5 text-xs text-ink-2 font-bold cursor-pointer">
                  <input type="checkbox" checked={p.isActive} onChange={(e) => patch(p.id, { isActive: e.target.checked })} />
                  Sotuvda
                </label>
              ) : <span />}
              <div className="flex gap-2">
                <button onClick={() => reset(p.id)} className="px-3 py-2 rounded-xl text-xs font-bold bg-desk hover:bg-pen-soft text-ink-2 flex items-center gap-1.5">
                  <RotateCcw className="w-3 h-3" /> Tiklash
                </button>
                <button onClick={() => save(p)} disabled={saving === p.id}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-pen hover:opacity-90 text-on-pen flex items-center gap-1.5 disabled:opacity-50">
                  <Save className="w-3 h-3" /> Saqlash
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Shaxsiy AI limiti */}
      <div className={card}>
        <div className="flex items-center gap-2 mb-3">
          <UserCog className="w-4 h-4 text-link" />
          <h3 className="text-sm font-bold text-ink">Foydalanuvchining shaxsiy AI limiti</h3>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className={input} placeholder="Telegram ID" value={limitUserId} onChange={(e) => setLimitUserId(e.target.value)} />
          <input className={input} type="number" min={0} placeholder="Kunlik limit (0 = bloklash)" value={limitValue} onChange={(e) => setLimitValue(e.target.value)} />
          <button onClick={() => applyLimit(false)} className="px-4 py-2 rounded-xl text-xs font-bold bg-pen hover:opacity-90 text-on-pen whitespace-nowrap">O'rnatish</button>
          <button onClick={() => applyLimit(true)} className="px-4 py-2 rounded-xl text-xs font-bold bg-desk hover:bg-pen-soft text-ink-2 whitespace-nowrap">Tarifga qaytarish + bugungini nolga</button>
        </div>
      </div>
    </div>
  );
}
