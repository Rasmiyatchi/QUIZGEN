import { useEffect, useState } from 'react';
import { field } from '../ui/field';

export type Visibility = 'private' | 'unlisted' | 'public';
export interface QuizMeta { title: string; category: string; time: number; visibility: Visibility }
export const EMPTY_META: QuizMeta = { title: '', category: 'Umumiy', time: 0, visibility: 'unlisted' };

const WHO: [Visibility, string][] = [['unlisted', 'Havolasi bor odam'], ['public', 'Hamma, kutubxonada'], ['private', 'Faqat men']];
const label = 'block font-semibold';
const input = `${field} mt-1.5 min-h-12`;

/** Test nomi, fani, vaqti va kim ko'rishi */
export default function QuizFields({ value, onChange }: { value: QuizMeta; onChange: (next: Partial<QuizMeta>) => void }) {
  const [categories, setCategories] = useState<string[]>([]);
  useEffect(() => { fetch('/api/categories').then((r) => r.json()).then((d) => setCategories(d.categories || [])).catch(() => {}); }, []);
  const known = categories.includes(value.category) ? categories : [value.category, ...categories];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
      <label className={`${label} sm:col-span-full`}>Test nomi
        <input value={value.title} onChange={(e) => onChange({ title: e.target.value })} maxLength={200} placeholder="Masalan: Fiziologiya, yakuniy" className={input} />
      </label>
      <label className={label}>Fan
        <select value={value.category} onChange={(e) => onChange({ category: e.target.value })} className={input}>{known.map((c) => <option key={c} value={c}>{c}</option>)}</select>
      </label>
      <label className={label}>Kim ko'radi
        <select value={value.visibility} onChange={(e) => onChange({ visibility: e.target.value as Visibility })} className={input}>{WHO.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
      </label>
      <label className={label}>Imtihon vaqti, daqiqada
        <input type="number" inputMode="numeric" min={0} max={600} value={value.time || ''} onChange={(e) => onChange({ time: Math.max(0, Math.min(600, Math.floor(Number(e.target.value)) || 0)) })} placeholder="Chegarasiz" className={input} />
      </label>
    </div>
  );
}
