/**
 * v6/F5 — Xona tahlili: xonani ochgan odam uchun. Sun'iy intellektsiz, bazadagi javoblardan.
 *
 *  - Kim qaysi savolga nima deb javob bergani ko'rsatilmaydi: faqat umumiy son. O'zidan boshqa ikki kishi yechmaguncha savollar tahlili
 *    ham chiqmaydi, aks holda umumiy son bitta odamning javobi bo'lib qoladi.
 *  - Foiz: savol tushganlardan nechtasi noto'g'ri variantni tanlagan. Javobsiz qolgani xato emas, alohida ko'rsatiladi.
 *  - Javob testdagi hozirgi kalit bilan solishtiriladi: egasi javobni tuzatgan bo'lsa, tahlil ham tuzaladi. O'rtacha natija reytingdagidek qoladi.
 */
import { setImmediate as pause } from 'node:timers/promises';
import type { QuestionRecord } from './db.ts';
import { answerTally, shownImages } from './question-order.ts';
import { roomAnswers, type RoomRecord } from './rooms.ts';
import type { WithImages } from '../../shared/media.ts';

/** Tahlilda va "Xatolardan yangi test"da shuncha savol */
export const HARDEST = 10;
/** Savollar tahlili uchun egasidan boshqa kamida shuncha kishi yechgan bo'lsin */
export const MIN_OTHERS = 2;
/** Bir navbatda o'qiladigan urinishlar: orasida server boshqa so'rovlarga javob beradi */
const CHUNK = 25;

export interface HardQuestion extends WithImages {
  /** Testdagi raqami, 1 dan */
  no: number;
  question: string;
  options: string[];
  correctAnswer: number;
  /** Nechta odamga tushgan, nechtasi xato qilgan, nechtasi javobsiz qoldirgan */
  asked: number;
  wrong: number;
  blank: number;
  percent: number;
  /** Eng ko'p tanlangan noto'g'ri variant va uni nechta odam tanlagani */
  trap: { option: number; people: number };
}

/** Eng ko'p xato qilingan savollar. source: testdagi savolning o'zi (yangi test uchun) */
export async function hardestQuestions(room: RoomRecord, questions: QuestionRecord[], limit = HARDEST): Promise<(HardQuestion & { source: QuestionRecord })[]> {
  const { tallies, add } = answerTally(questions);
  for (let after = 0; ;) {
    const rows = roomAnswers(room.id, after, CHUNK);
    for (const r of rows) add(JSON.parse(r.order || 'null'), JSON.parse(r.answers || '[]'));
    if (rows.length < CHUNK) break;
    after = rows.at(-1)!.rowid;
    await pause();
  }
  return tallies
    .map((t, i) => {
      const source = questions[i];
      const wrongs = t.chosen.map((n, option) => (option === source.correctAnswer ? 0 : n));
      const wrong = wrongs.reduce((a, b) => a + b, 0);
      return { t, i, source, wrong, people: Math.max(0, ...wrongs), option: wrongs.indexOf(Math.max(0, ...wrongs)) };
    })
    .filter((x) => x.wrong > 0 && x.source.correctAnswer >= 0)
    // Savollar har kimda har xil tushadigan xonada bir kishidan bittasi xato qilgan savol o'n kishidan to'qqiztasi xato qilganidan oldinga o'tmasin
    .sort((a, b) => b.wrong / (b.t.asked + 2) - a.wrong / (a.t.asked + 2) || a.i - b.i)
    .slice(0, limit)
    .map(({ t, i, source, wrong, people, option }) => ({
      no: i + 1, question: source.question, options: source.options, correctAnswer: source.correctAnswer, ...shownImages(source),
      asked: t.asked, wrong, blank: t.blank, percent: Math.round((wrong / t.asked) * 100), trap: { option, people }, source,
    }));
}
