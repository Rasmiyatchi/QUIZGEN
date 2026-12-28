import type { Plan } from '../../shared/progress';

/** Kabinet ma'lumoti: saytdagi (pages/Home) va Mini App'dagi (tma/AppHome) bosh sahifa uchun umumiy */
export interface Row { id: string; title: string; ticket: number | null; total: number; reviewCount: number; /** Yechganlar "Javob xato" degan savollar soni */ reportedCount?: number; percentage: number | null; /** 0 ga yaxlitlangan, lekin to'g'ri javob bor */ underOne?: true; mistakes: number; /** Guruh xonasi ochilgan */ hasRoom?: boolean; /** Vaqtincha saqlangan: shu paytda o'chadi, ms */ expiresAt?: number }
/** Sessiya taqvimidagi imtihon. days: Toshkent bo'yicha necha kun qoldi, 0 — bugun */
export interface Exam { id: string; title: string; quizId: string | null; date: string; days: number }
/** GET /api/me/dashboard */
export interface Dashboard {
  active: { attemptId: string; quizId: string | null; title: string; ticket: number | null; done: number; total: number; next: number } | null;
  quizzes: Row[];
  quizCount: number;
  streak: number;
  /** Toshkent bo'yicha bugun, "2026-12-25" */
  today: string;
  /** Shu haftada test yechilgan kunlar */
  solvedDays: string[];
  /** Yaqinidan boshlab */
  exams: Exam[];
  /** Eng yaqin imtihonning rejasi. null: imtihon yo'q yoki unga test bog'lanmagan */
  plan: Plan | null;
  /** Shu haftadan boshlab hamma vazifasi bajarilgan kunlar */
  sealedDays: string[];
  level: { xp: number; title: string; level: number; next: number };
  mistakes: number;
  /** Takrorlash vaqti kelgan kartochkalar va ular eng ko'p to'plangan test */
  cards: { due: number; quizId: string | null };
}

/** Sarlavhadagi so'z: "Imtihongacha 12 kun", "Imtihon ertaga" */
export const untilExam = (days: number): [string, string] => (days > 1 ? ['imtihongacha', `${days} kun`] : ['imtihon', days ? 'ertaga' : 'bugun']);

/** "3-daraja, Faol talaba: 340 / 700 XP" */
export const levelText = ({ level, title, xp, next }: Dashboard['level']) => `${level}-daraja, ${title}: ${xp} / ${next} XP`;

export const ticketNo = (n: number | null) => (n ? String(n).padStart(2, '0') : '—');
/** Natija rangi: 70 foizdan boshlab "yaxshi" */
export const GOOD = 70;

export function rowAction(r: Row): { to: string; label: string } {
  if (r.total === 0) return { to: `/review/${r.id}`, label: 'Javoblarni belgilash' };
  if (r.mistakes > 0) return { to: `/quiz/${r.id}?mode=retry_wrong`, label: `${r.mistakes} ta xatoni yechish` };
  return { to: `/quiz/${r.id}`, label: r.percentage === null ? 'Boshlash' : 'Yana yechish' };
}
