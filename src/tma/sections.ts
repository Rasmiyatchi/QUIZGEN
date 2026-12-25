/** Natijani bo'limlarga ajratish: fayldagi 1–100, 101–200… savollar bo'yicha. Qaysi joyi bo'sh ekani shundan bilinadi. */
export interface Section { from: number; to: number; percent: number; weak: boolean }

const STEPS = [10, 20, 25, 50, 100, 200, 500];
/** Natija sahifasidagi "Imtihonga tayyorsiz" chegarasi bilan bir xil */
export const READY = 83;

/** Ko'pi bilan 5 ta bo'lim. Qoldiq oxirgisiga qo'shiladi (301–412). 20 tadan kam savolda bo'lim yo'q. */
export function sectionsOf(questions: { position: number; right: boolean }[]): Section[] {
  // Aralashtirilgan urinish ham fayl tartibiga qaytadi
  const rows = [...questions].sort((a, b) => a.position - b.position);
  const total = rows.length;
  const step = STEPS.find((s) => Math.floor(total / s) <= 5) ?? Math.ceil(total / 5);
  const count = Math.floor(total / step);
  if (total < 20 || count < 2) return [];
  return Array.from({ length: count }, (_, i) => {
    const [from, to] = [i * step + 1, i === count - 1 ? total : (i + 1) * step];
    const part = rows.slice(from - 1, to);
    const percent = Math.round((part.filter((r) => r.right).length / part.length) * 100);
    return { from, to, percent, weak: percent < READY };
  });
}
