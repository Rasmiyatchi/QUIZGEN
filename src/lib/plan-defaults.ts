/**
 * M1 — Tariflar: standart (seed) qiymatlar va jonli (DB dan yuklanadigan) obyektlar.
 *
 * Haqiqat manbai — `plans` jadvali (admin tahrirlaydi). Bu fayl:
 *  1) birinchi migratsiyada jadvalni to'ldiradigan standart qiymatlarni,
 *  2) DB dan yuklangan qiymatlar joylashtiriladigan jonli obyektlarni (PRICING_PLANS, PLAN_ENTITLEMENTS) beradi.
 * Hech qanday import yo'q (migratsiyalar bilan aylanma bog'liqlik bo'lmasligi uchun).
 */

/** Admin tarifga bera oladigan eng katta "bitta testdagi savollar" soni. So'rov tekshiruvlari ham shu songa tayanadi, tarif chegarasini esa publish() qo'yadi. */
export const MAX_QUESTIONS_CEILING = 5000;

export type PlanId = 'free' | 'start' | 'pro' | 'master';
export type PaidPlanId = Exclude<PlanId, 'free'>;

/** Do'st taklif qilish (v6/F6): `friends` ta do'st uchun `days` kunlik `plan`, bir odamga ko'pi bilan `max` marta */
export const REFERRAL = { friends: 3, days: 7, plan: 'start' as PaidPlanId, max: 4 };

export interface PlanEntitlements {
  hemis_import: boolean;
  ai_daily_limit: number;
  /** AI izoh, kuniga (v6/F3.3). Admin AI izohni yoqmaguncha hech narsaga ta'sir qilmaydi */
  ai_explain_daily: number;
  /** Xona tahlili: xonada shuncha kishigacha yechgan bo'lsa ochiladi (v6/F5) */
  room_analysis_people: number;
  max_quizzes: number;
  max_questions: number;
  editor: boolean;
  flashcards: boolean;
  wrong_only: boolean;
  export_formats: string[];
  share_links: number;
  library_saves: number;
  /** Ishlatilmaydi: hamma tarif bir xil tezlikda ishlaydi */
  priority: boolean;
}

export interface PricingPlan {
  id: PaidPlanId;
  name: string;
  subtitle: string;
  /** so'mda */
  price: number;
  priceFormatted: string;
  /** Telegram Stars narxi; null — Stars bilan sotilmaydi */
  starsPrice: number | null;
  durationDays: number;
  dailyAiLimit: number;
  features: string[];
  badge?: string;
  popular?: boolean;
  isActive: boolean;
}

export interface PlanSeed {
  id: PlanId;
  name: string;
  subtitle: string;
  /** so'mda; bazada tiyinda (x100) saqlanadi */
  price: number;
  durationDays: number;
  sort: number;
  badge?: string;
  popular?: boolean;
  features: string[];
  entitlements: PlanEntitlements;
}

/** TZ M1: AI kuniga 3/10/50/300; Editor, Flashcards, eksport — Pro+; "faqat xatolar" — Start+. */
export const PLAN_SEEDS: PlanSeed[] = [
  {
    id: 'free',
    name: 'Oddiy (Bepul)',
    subtitle: 'Boshlash uchun',
    price: 0,
    durationDays: 0,
    sort: 0,
    features: ['HEMIS fayl yuklash', 'Kuniga 3 ta AI test'],
    entitlements: {
      hemis_import: true,
      ai_daily_limit: 3,
      ai_explain_daily: 0,
      room_analysis_people: 5,
      max_quizzes: 20,
      max_questions: 300,
      editor: false,
      flashcards: false,
      wrong_only: false,
      export_formats: [],
      share_links: 3,
      library_saves: 20,
      priority: false,
    },
  },
  {
    id: 'start',
    name: 'Talaba Start',
    subtitle: 'Ekspress tayyorgarlik',
    price: 7999,
    durationDays: 7,
    sort: 1,
    badge: 'Tezkor',
    features: [
      "7 kunlik to'liq kirish",
      'HEMIS Word (.docx) test yuklash',
      'Kuniga 10 tagacha AI test',
      'Faqat xatolar ustida qayta ishlash',
      'Natijalar va xatoliklar tahlili',
    ],
    entitlements: {
      hemis_import: true,
      ai_daily_limit: 10,
      ai_explain_daily: 5,
      room_analysis_people: 5,
      max_quizzes: 100,
      max_questions: 300,
      editor: false,
      flashcards: false,
      wrong_only: true,
      export_formats: [],
      share_links: 10,
      library_saves: 100,
      priority: false,
    },
  },
  {
    id: 'pro',
    name: 'Sessiya Pro',
    subtitle: "Butun sessiya uchun a'lo",
    price: 29999,
    durationDays: 30,
    sort: 2,
    badge: 'Eng Ommabop',
    popular: true,
    features: [
      "30 kunlik (1 oy) to'liq obuna",
      'Kuniga 50 tagacha AI test',
      'Interaktiv Flashcards (oraliq takrorlash)',
      'Test Muharriri (Editor)',
      'Eksport: TXT, Word, Excel',
      'Faqat xatolar ustida qayta ishlash',
    ],
    entitlements: {
      hemis_import: true,
      ai_daily_limit: 50,
      ai_explain_daily: 20,
      room_analysis_people: 99999,
      max_quizzes: 500,
      max_questions: 500,
      editor: true,
      flashcards: true,
      wrong_only: true,
      export_formats: ['txt', 'docx', 'xlsx'],
      share_links: 50,
      library_saves: 500,
      priority: false,
    },
  },
  {
    id: 'master',
    name: 'Grand Master',
    subtitle: 'Eng yuqori imkoniyat',
    price: 59900,
    durationDays: 90,
    sort: 3,
    badge: 'VIP',
    features: [
      "90 kunlik (1 semestr) to'liq obuna",
      'Kuniga 300 tagacha AI test',
      "Pro ning barcha imkoniyatlari",
      'Eksport: TXT, Word, Excel, JSON',
    ],
    entitlements: {
      hemis_import: true,
      ai_daily_limit: 300,
      ai_explain_daily: 40,
      room_analysis_people: 99999,
      max_quizzes: 2000,
      max_questions: 1000,
      editor: true,
      flashcards: true,
      wrong_only: true,
      export_formats: ['txt', 'docx', 'xlsx', 'json'],
      share_links: 99999,
      library_saves: 99999,
      priority: true,
    },
  },
];

export function formatSom(amount: number): string {
  return `${amount.toLocaleString('en-US').replace(/,/g, ' ')} so'm`;
}

/** Jonli obyektlar: loadPlans() DB dan o'qib, shu obyektlarni joyida yangilaydi. */
export const PLAN_ENTITLEMENTS: Record<string, PlanEntitlements> = {};
export const PRICING_PLANS = {} as Record<PaidPlanId, PricingPlan>;
export const PLAN_NAMES: Record<string, string> = {};

function applySeeds() {
  for (const s of PLAN_SEEDS) {
    PLAN_ENTITLEMENTS[s.id] = { ...s.entitlements };
    PLAN_NAMES[s.id] = s.name;
    if (s.id !== 'free') {
      PRICING_PLANS[s.id] = {
        id: s.id,
        name: s.name,
        subtitle: s.subtitle,
        price: s.price,
        priceFormatted: formatSom(s.price),
        starsPrice: null,
        durationDays: s.durationDays,
        dailyAiLimit: s.entitlements.ai_daily_limit,
        features: [...s.features],
        badge: s.badge,
        popular: s.popular,
        isActive: true,
      };
    }
  }
}
applySeeds();

/** Bazadagi ro'yxat. Avvalgi o'rnatishda yozilgan bajarilmaydigan va'da odamga ham, adminga ham ko'rsatilmaydi. */
export const realFeatures = (json: string | null): string[] => (JSON.parse(json || '[]') as string[]).filter((f) => f !== 'Ustuvor server tezligi');

/** `plans` jadvalidan jonli obyektlarni yangilaydi (migratsiyadan keyin va admin o'zgartirgach chaqiriladi). */
export function loadPlansFromDb(db: any): void {
  const rows = db.prepare('SELECT * FROM plans ORDER BY sort ASC').all() as any[];
  for (const r of rows) {
    let ent: PlanEntitlements;
    try {
      ent = { ...PLAN_ENTITLEMENTS[r.id], ...JSON.parse(r.entitlements) };
    } catch {
      continue;
    }
    PLAN_ENTITLEMENTS[r.id] = ent;
    PLAN_NAMES[r.id] = r.name;
    if (r.id === 'free') continue;
    const price = Math.round(Number(r.price_tiyin) / 100);
    let features: string[] = PRICING_PLANS[r.id as PaidPlanId]?.features || [];
    try {
      if (r.features) features = realFeatures(r.features);
    } catch {}
    PRICING_PLANS[r.id as PaidPlanId] = {
      id: r.id,
      name: r.name,
      subtitle: r.description || '',
      price,
      priceFormatted: formatSom(price),
      starsPrice: Number(r.stars_price) || null,
      durationDays: Number(r.duration_days),
      dailyAiLimit: ent.ai_daily_limit,
      features,
      badge: r.badge || undefined,
      popular: Boolean(r.popular),
      isActive: Boolean(r.is_active),
    };
  }
}
