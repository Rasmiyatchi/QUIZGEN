import { GATE_WHEN } from '../../../shared/gate';
import { timeText } from '../../lib/format';
import { ListState, METHODS, PLAN_NAMES, useList } from './shared';
import { SOURCES } from './SubscriptionsPanel';

interface Log { id: string | number; actor_id: string; actor_name?: string | null; action: string; target_type: string; target_id: string; details: Record<string, any> | null; created_at: string }

const ACTIONS: Record<string, string> = {
  approve_manual_payment: 'Chekni tasdiqladi', reject_manual_payment: 'Chekni rad etdi', order_reopen: "Buyurtmani ko'rikka qaytardi", refund_manual: "Karta to'lovini qaytardi", refund_stars: "Stars'ni qaytardi",
  payment_card_update: "To'lov kartasini o'zgartirdi", stars_update: "Stars sozlamasini o'zgartirdi", plan_update: "Tarifni o'zgartirdi", plan_reset: "Tarifni boshlang'ich holatga qaytardi",
  grant_subscription: 'Obuna berdi', grant_via_bot: 'Bot orqali obuna berdi', bulk_grant: "Ro'yxat bilan obuna berdi", subscription_activated: 'Tarif ochildi', subscription_cancelled: 'Tarif yopildi', cancel_subscription: 'Obunani bekor qildi', revoke_via_bot: 'Bot orqali obunani bekor qildi',
  set_ai_limit: "AI limitini o'zgartirdi", ai_enable: 'AI ni yoqdi', ai_disable: "AI ni o'chirdi", ai_explain_enable: 'AI izohni yoqdi', ai_explain_disable: "AI izohni o'chirdi",
  ban_user: 'Blokladi', unban_user: 'Blokdan chiqardi', send_message: 'Xabar yubordi', broadcast_create: 'Hammaga xabar yubordi',
  promo_create: 'Promokod yaratdi', promo_update: "Promokodni o'zgartirdi", promo_delete: "Promokodni o'chirdi",
  resolve_report_dismiss: 'Shikoyatni asossiz dedi', resolve_report_hide: 'Testni yashirdi', resolve_report_delete: "Testni o'chirdi", resolve_note_dismiss: 'Izohdan shikoyatni asossiz dedi', resolve_note_delete: 'Izohni olib tashladi', quiz_settings: "Test sozlamasini o'zgartirdi",
  referral_cancelled: "Taklif qilingan do'stni hisobdan chiqardi", referral_restored: "Taklif qilingan do'stni qaytardi", university_added: "OTM qo'shdi", place_updated: "OTM yoki fanni o'zgartirdi", about_update: "Loyiha haqidagi ma'lumotni o'zgartirdi", support_reply: 'Savolga javob berdi',
  gate_settings: "Majburiy obuna sozlamasini o'zgartirdi", gate_channel_add: "Majburiy obunaga kanal qo'shdi", gate_channel_update: "Majburiy obuna kanalini o'zgartirdi", gate_channel_delete: 'Majburiy obunadan kanalni olib tashladi',
};
const KEYS: Record<string, string> = {
  plan: 'tarif', days: 'kun', durationDays: 'kun', reason: 'sabab', note: 'izoh', limit: 'limit', text: 'matn', code: 'kod', from: 'eski karta', to: 'yangi karta', holder: 'egasi', enabled: 'yoqilgan', source: 'manba', segment: 'kimga', totalCount: 'odam',
  priceSom: 'narx', starsPrice: 'Stars', isActive: 'faol', name: 'nomi', start: 'Start', pro: 'Pro', master: 'Master', type: 'turi', value: 'qiymat', maxUses: 'necha marta', expiresDays: 'amal qiladi, kun', orderId: 'buyurtma', mode: 'tur', resetToday: 'bugungi hisob nollandi',
  subtitle: 'izohi', badge: 'belgisi', popular: 'ajratilgan', features: "sahifadagi ro'yxat", ai_daily_limit: "AI so'rov, kuniga", ai_explain_daily: 'AI izoh, kuniga', room_analysis_people: 'xona tahlili, kishigacha', max_questions: 'bitta testda savol', max_quizzes: 'testlar soni', library_saves: 'saqlangan testlar', editor: 'tahrirlash', flashcards: 'kartochkalar', wrong_only: 'faqat xatolar', export_formats: 'yuklab olish', title: 'test', otm: 'OTM', fan: 'fan', visibility: "ko'rinishi", short: 'qisqa nomi', aliases: 'boshqa nomlari', friendId: "do'st", changed: 'nechta odam', given: 'berilgan mukofot', takenBack: 'olingan kunlar', endsOn: 'tugash sanasi', when: "qachon so'raladi",
};
const NAMES: Record<string, Record<string, string>> = { plan: PLAN_NAMES, source: { ...METHODS, ...SOURCES }, mode: { new: 'yangi', extend: 'uzaytirildi', upgrade: 'almashtirildi' }, when: GATE_WHEN };
const value = (key: string, v: unknown): string => (v === true ? 'ha' : v === false ? "yo'q" : v === null ? "bo'sh" : NAMES[key] ? NAMES[key][String(v)] ?? String(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));
const detailsText = (l: Log) => Object.entries({ ...(l.target_type === 'plan' && { plan: l.target_id }), ...l.details }).filter(([k, v]) => v !== '' && k !== 'quiz_id').map(([k, v]) => `${KEYS[k] ?? k}: ${value(k, v)}`).join(', ');

/** Admin: kim, qachon, nima qilgani. O'zgartirib yoki o'chirib bo'lmaydi. */
export default function AuditPanel({ version, onUser, onOrder }: { version: number; onUser: (id: string) => void; onOrder: (id: string) => void }) {
  const list = useList<Log>('/api/admin/audit', 'logs', {}, version);
  return (
    <div className="rounded-card border border-line bg-paper">
      <ul className="divide-y divide-line">
        {list.rows.map((l) => {
          const open = l.target_type === 'user' ? () => onUser(l.target_id) : l.target_type === 'order' ? () => onOrder(l.target_id) : null;
          const details = detailsText(l);
          return (
            <li key={l.id} className="p-4">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4"><b className="text-ink">{ACTIONS[l.action] ?? l.action}</b><span className="text-sm text-ink-3">{l.actor_id === 'system' ? 'tizim' : l.actor_name || l.actor_id}, {timeText(l.created_at)}</span></p>
              {details && <p className="text-[15px] break-words text-ink-2">{details}</p>}
              {open && <button type="button" onClick={open} className="-mb-2.5 min-h-11 text-left font-mono text-sm break-all text-link">{l.target_id}</button>}
            </li>
          );
        })}
      </ul>
      <ListState list={list} empty="Hali yozuv yo'q." />
    </div>
  );
}
