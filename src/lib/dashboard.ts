/** Kabinet ma'lumoti: saytdagi (pages/Home) va Mini App'dagi (tma/AppHome) bosh sahifa uchun umumiy */
export interface Row { id: string; title: string; ticket: number | null; total: number; reviewCount: number; percentage: number | null; mistakes: number }
/** GET /api/me/dashboard */
export interface Dashboard {
  active: { attemptId: string; quizId: string | null; title: string; ticket: number | null; done: number; total: number; next: number } | null;
  quizzes: Row[];
  quizCount: number;
  streak: number;
  mistakes: number;
  /** Takrorlash vaqti kelgan kartochkalar va ular eng ko'p to'plangan test */
  cards: { due: number; quizId: string | null };
}

export const ticketNo = (n: number | null) => (n ? String(n).padStart(2, '0') : '—');
/** Natija rangi: 70 foizdan boshlab "yaxshi" */
export const GOOD = 70;

export function rowAction(r: Row): { to: string; label: string } {
  if (r.total === 0) return { to: `/review/${r.id}`, label: 'Javoblarni belgilash' };
  if (r.mistakes > 0) return { to: `/quiz/${r.id}?mode=retry_wrong`, label: `${r.mistakes} ta xatoni yechish` };
  return { to: `/quiz/${r.id}`, label: r.percentage === null ? 'Boshlash' : 'Yana yechish' };
}
