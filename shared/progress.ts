/** v6/F4 — Katak daftar va imtihongacha reja: server, bot va sahifalar uchun umumiy. AI ishlatilmaydi, hammasi bazadagi hisob. */

/** Katak holati: server har savolga bitta raqam yuboradi. half — bir marta to'g'ri, full — turli kunda ketma-ket ikki marta */
export const CELL = { empty: 0, wrong: 1, half: 2, full: 3 } as const;
export type CellState = keyof typeof CELL;
export const cellState = (streak: number | null | undefined): CellState => (streak === null || streak === undefined ? 'empty' : streak === 0 ? 'wrong' : streak === 1 ? 'half' : 'full');

/** Shuncha savol yechilgan kun ketma-ket kunlarga qo'shiladi */
export const STREAK_MIN = 10;
/** Bir o'tirishdagi mashq. Kunlik reja kattaroq bo'lsa, qolgani keyingi mashqda */
export const DRILL_SIZE = 50;

/** today — bugungi reja, cells — daftardan tanlangan savol yoki qator, exam — bugungi qisqa imtihon */
export type Drill = 'today' | 'cells' | 'exam';
export const DRILL_NAMES: Record<Drill, string> = { today: 'Bugungi mashq', cells: 'Daftardan mashq', exam: 'Qisqa imtihon' };
/** Manzil va so'rovdagi qiymat: notanish nom — mashq emas */
export const toDrill = (v: unknown): Drill | null => (Object.keys(DRILL_NAMES) as Drill[]).find((name) => name === v) ?? null;
/** together: true — test katta faylning bir qismi, mashq butun fayldan olinadi. Ro'yxat — shu testlar bilan birga */
export const drillPath = (quizId: string, together: boolean | string[], drill: Drill, range?: { from: number; to: number }) => {
  const others = together === true ? 'file' : together ? together.join(',') : '';
  return `/quiz/${quizId}?${others && `with=${others}&`}mode=${drill === 'exam' ? 'exam' : 'study'}&drill=${drill}${range ? `&from=${range.from}&to=${range.to}` : ''}`;
};

export interface Task {
  /** fresh — yangi savol, wrong — xatoni yopish, again — oldin ko'rilganini takrorlash, exam — qisqa imtihon */
  kind: 'fresh' | 'wrong' | 'again' | 'exam';
  goal: number;
  done: number;
}
export const TASK_TEXT: Record<Task['kind'], (n: number) => string> = {
  fresh: (n) => `${n} ta yangi savol`,
  wrong: (n) => `${n} ta xatoni yopish`,
  again: (n) => `${n} ta savolni takrorlash`,
  exam: () => 'Bitta qisqa imtihon',
};

/** Eng yaqin imtihonning rejasi. Test bog'lanmagan yoki imtihon yo'q bo'lsa, reja ham yo'q */
export interface Plan {
  title: string;
  quizId: string;
  /** Reja katta faylning hamma qismini qamraydi */
  whole: boolean;
  /** Toshkent bo'yicha necha kun qoldi, 0 — bugun */
  days: number;
  total: number;
  seen: number;
  /** Bugun yechiladigan savollar va shundan nechtasi yechilgani */
  goal: number;
  done: number;
  tasks: Task[];
  /** Bugungi vazifalarning hammasi bajarilgan */
  sealed: boolean;
}

/** "6 kun qoldi. 1197 savoldan 412 tasi ko'rilgan. Bugun 130 ta." Faqat nima qilingani, natija va'da qilinmaydi. */
export function planLine({ days, total, seen, goal, done }: Pick<Plan, 'days' | 'total' | 'seen' | 'goal' | 'done'>): string {
  const left = Math.max(0, goal - done);
  return [
    days > 1 ? `${days} kun qoldi.` : days ? 'Imtihon ertaga.' : 'Imtihon bugun.',
    seen ? `${total} savoldan ${seen} tasi ko'rilgan.` : `${total} savol, hali boshlanmagan.`,
    goal ? (left ? `Bugun ${goal} ta${done ? `, ${done} tasi yechildi` : ''}.` : 'Bugungi savollar yechildi.') : '',
  ].filter(Boolean).join(' ');
}

/** Guruhning navbatdagi maqsadi: yaxlit son, lekin guruhdagi hamma katakdan ko'p emas */
export const GROUP_STEPS = [100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000];
export const groupGoal = (filled: number, all: number) => Math.min(GROUP_STEPS.find((n) => n > filled) ?? all, all);
