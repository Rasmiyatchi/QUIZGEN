import crypto from 'crypto';
import { withoutMarks } from '../../shared/parser/marks.ts';

export interface MarkedQuestion {
  question: string;
  options: string[];
  correctAnswer: number;
  /** Fayldan to'liq o'qilmagan. Egasi keyin javobini belgilasa ham, fayldagi holati hisobga olinadi */
  unclear?: boolean;
}

const plain = (text: string) => text.toLowerCase().replace(/['`´ʻʼ‘’]/g, '').replace(/\s+/g, ' ').trim();
const wordless = (q: MarkedQuestion) => !withoutMarks([q.question, ...q.options].join('')).trim();

/**
 * Fayl izi (v6/F6): bitta fayldan ochilgan testlarda bir xil. Kutubxona shunga qarab takrorini bitta qilib ko'rsatadi.
 *
 * Faylning o'zidan emas, o'qilgan savollaridan olinadi: ilgari yuklangan testlarning fayli saqlanmagan, bo'lib saqlangan faylning
 * qismlari esa boshqa-boshqa test. Savol va variantlarning tartibi ta'sir qilmaydi: HEMIS ularni har safar aralashtirib beradi.
 * Asosan rasmdan iborat test uchun iz yo'q: matni bir xil "[rasm]" bo'lgan ikki test boshqa-boshqa bo'lishi mumkin.
 */
export function fileMark(questions: MarkedQuestion[]): string | null {
  if (questions.filter(wordless).length * 2 >= questions.length) return null;
  const lines = questions.map((q) => {
    const options = q.options.map(plain);
    return JSON.stringify([plain(q.question), [...options].sort(), q.unclear ? null : options[q.correctAnswer] ?? null]);
  });
  return crypto.createHash('sha256').update(lines.sort().join('\n')).digest('hex').slice(0, 32);
}
