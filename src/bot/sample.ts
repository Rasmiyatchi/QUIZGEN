/**
 * "Namuna test": faylsiz sinab ko'rish uchun. Hammaga bitta, birinchi bosilganda yaratiladi.
 * Egasi — tizim hisobi, shuning uchun u talabaning "Mening testlarim" ro'yxatiga ham, kutubxonaga ham tushmaydi.
 */
import { createQuiz, getQuiz, upsertUser, type QuizRecord } from '../lib/db.ts';

export const SAMPLE_ID = 'namuna';
const OWNER = 'quizgen';

/** To'g'ri javob birinchi yozilgan, talabaga variantlar aralashib chiqadi */
const QUESTIONS: [string, string, string, string, string][] = [
  ["O'zbekiston Respublikasi Konstitutsiyasi qachon qabul qilingan?", '1992-yil 8-dekabr', '1991-yil 31-avgust', '1991-yil 1-sentabr', '1994-yil 1-iyul'],
  ['Odam yuragi nechta kameradan iborat?', "To'rtta", 'Ikkita', 'Uchta', 'Beshta'],
  ["Uchburchak ichki burchaklarining yig'indisi nechaga teng?", '180°', '90°', '270°', '360°'],
  ["«O'tkan kunlar» romanining muallifi kim?", 'Abdulla Qodiriy', "Cho'lpon", 'Oybek', "G'afur G'ulom"],
  ['Quyosh tizimidagi eng katta sayyora qaysi?', 'Yupiter', 'Saturn', 'Neptun', 'Yer'],
  ['Bir bayt necha bitga teng?', '8', '4', '16', '10'],
  ['Osh tuzining kimyoviy formulasi qaysi?', 'NaCl', 'KCl', 'CaCO₃', 'NaOH'],
  ["Kuch qaysi birlikda o'lchanadi?", 'Nyuton', 'Joul', 'Vatt', 'Paskal'],
  ["O'simlik bargiga yashil rang beradigan modda qaysi?", 'Xlorofill', 'Karotin', 'Gemoglobin', 'Melanin'],
  ['Yaponiyaning poytaxti qaysi shahar?', 'Tokio', 'Kioto', 'Osaka', 'Seul'],
];

export function sampleQuiz(minutes: (questions: number) => number): QuizRecord {
  const ready = getQuiz(SAMPLE_ID);
  if (ready) return ready;
  upsertUser({ id: OWNER, first_name: 'QUIZGEN', role: 'student' });
  return createQuiz(
    {
      id: SAMPLE_ID, slug: SAMPLE_ID, user_id: OWNER, title: 'Namuna test', source_type: 'manual', visibility: 'unlisted', is_public: 0,
      status: 'published', total_questions: QUESTIONS.length, time_limit_minutes: minutes(QUESTIONS.length),
    },
    // Aralashtirilmaydigan joyda ham to'g'ri javob doim birinchi turmasin
    QUESTIONS.map(([question, right, ...wrong], i) => {
      const options = [...wrong];
      options.splice(i % 4, 0, right);
      return { id: `${SAMPLE_ID}-${i}`, question, options, correctAnswer: i % 4 };
    }),
  );
}
