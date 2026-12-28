/**
 * v6/F8.1 — Savol Telegram quiziga qanday tushadi. https://core.telegram.org/bots/api#sendpoll
 *
 * Matn hech qachon jimgina kesilmaydi, uch xil ko'rinish bor:
 *  - so'rovnomaning o'zi. Savolda bitta rasm bo'lsa, u ham shuning ichida (`media`);
 *  - uzun matn, bir nechta rasm yoki rasmli variant: avval hammasi oddiy xabarda, ostidan variantlari A, B, C, D bo'lgan so'rovnoma;
 *  - bunga ham sig'masa null: o'rniga boshqa savol olinadi va oxirida nechta savol faqat ilovada ekani aytiladi.
 */
import { escapeHtml } from '../lib/security.ts';
import type { AskedQuestion } from '../lib/question-order.ts';
import { hasImages, textBeside, type Img, type WithImages } from '../../shared/media.ts';

/** Quizdagi savollar soni: tayyor tugmalar. Birinchisi standart */
export const QUIZ_COUNTS = [10, 25, 50];
export const BOT_QUESTIONS = QUIZ_COUNTS[0];
/** Har savolga soniya. 0: vaqtsiz */
export const QUIZ_SECONDS = [0, 15, 30, 60];

const MAX_QUESTION = 300;
const MAX_OPTION = 100;
const MAX_OPTIONS = 12;
const MAX_EXPLANATION = 200;
const MAX_MESSAGE = 4096;
const MAX_CAPTION = 1024;
const MAX_ALBUM = 10;
/** "1234/5678" va qator tashlash uchun joy */
const NUMBER_ROOM = 12;

interface PollSource extends WithImages { question: string; options: string[] }

const letter = (k: number) => String.fromCharCode(65 + k);

/** Savol matni va variantlari bilan so'rovnomaning o'ziga sig'adi (rasmsiz) */
export function fitsPoll(q: PollSource): boolean {
  const { question, options } = q;
  const o = options.map((x) => x.trim());
  return !hasImages(q) && question.trim().length > 0 && question.trim().length <= MAX_QUESTION
    && o.length >= 2 && o.length <= MAX_OPTIONS && o.every((x) => x.length > 0 && x.length <= MAX_OPTION)
    // Bir xil ikki variantli so'rovnomani Telegram rad etadi
    && new Set(o).size === o.length;
}

/** Bitta rasmi savolning o'zida turgan savol: matni so'rovnomada, rasmi uning ichida */
const besideImage = ({ question, options, images }: PollSource) => ({ question: textBeside(question, images) || 'Savol rasmda.', options });
const inOnePoll = (q: PollSource) => (hasImages(q) ? q.images?.length === 1 && !q.optionImages?.some((l) => l.length) && fitsPoll(besideImage(q)) : fitsPoll(q));

/** Uzun savolning to'liq matni. Rasmli variantda matn o'rnida yuqoridagi rasmning tartib raqami turadi */
function fullText(q: PollSource): string {
  let n = q.images?.length ?? 0;
  const lines = q.options.map((option, k) => {
    const pictures = (q.optionImages?.[k] ?? []).map(() => ++n);
    return `${letter(k)}) ${[textBeside(option, q.optionImages?.[k]).trim(), pictures.length && `${pictures.join(', ')}-rasm`].filter(Boolean).join(' ')}`;
  });
  return `${textBeside(q.question, q.images).trim() || 'Savol rasmda.'}\n\n${lines.join('\n')}`;
}

/** Shu savolni Telegram quizida berib bo'ladimi */
export const canAsk = (q: PollSource): boolean =>
  inOnePoll(q) || (q.options.length >= 2 && q.options.length <= MAX_OPTIONS && fullText(q).length + NUMBER_ROOM <= MAX_MESSAGE);

/** Izoh javobdan keyin so'rovnomada chiqadi. Sig'magani ochiq aytiladi: to'liq izoh natija sahifasida turadi */
function shortExplanation(text?: string | null): { explanation?: string } {
  const line = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!line) return {};
  if (line.length <= MAX_EXPLANATION) return { explanation: line };
  const more = "… To'liq izoh ilovada.";
  const head = line.slice(0, MAX_EXPLANATION - more.length);
  return { explanation: `${head.slice(0, head.lastIndexOf(' ') + 1 || undefined).trimEnd()}${more}` };
}

export function buildPoll(q: PollSource & { correct: number; explanation?: string | null }, index: number, total: number) {
  const text = q.question.trim();
  const numbered = `${index + 1}/${total}. ${text}`;
  return {
    question: numbered.length <= MAX_QUESTION ? numbered : text,
    options: q.options.map((o) => ({ text: o.trim() })),
    // Ro'yxat: `correct_option_id` eski Bot API'da edi
    correct_option_ids: [q.correct],
    ...shortExplanation(q.explanation),
  };
}

/** Savolning Telegram'dagi xabarlari, yuborilish tartibida. So'rovnoma doim oxirgisi */
export type AskPart =
  | { kind: 'images'; images: Img[]; caption?: string }
  | { kind: 'text'; html: string }
  | { kind: 'poll'; poll: ReturnType<typeof buildPoll>; image?: Img };

export function askParts(a: AskedQuestion, index: number, total: number): AskPart[] | null {
  if (!a.question || a.correct < 0) return null;
  const q = { question: a.question.question, options: a.options, images: a.images, optionImages: a.optionImages };
  if (!canAsk(q)) return null;
  const { correct } = a;
  const { explanation } = a.question;
  if (inOnePoll(q)) return [{ kind: 'poll', poll: buildPoll({ ...besideImage(q), correct, explanation }, index, total), ...(q.images?.length && { image: q.images[0] }) }];

  const text = fullText(q);
  const html = `<b>${index + 1}/${total}</b>\n${escapeHtml(text)}`;
  const images = [...(q.images ?? []), ...(q.optionImages ?? []).flat()];
  const albums = Array.from({ length: Math.ceil(images.length / MAX_ALBUM) }, (_, i) => images.slice(i * MAX_ALBUM, (i + 1) * MAX_ALBUM));
  // Matn rasm ostiga sig'sa, alohida xabar kerak emas
  const caption = albums.length === 1 && text.length + NUMBER_ROOM <= MAX_CAPTION ? html : undefined;
  return [
    ...albums.map((list) => ({ kind: 'images' as const, images: list, ...(caption && { caption }) })),
    ...(caption ? [] : [{ kind: 'text' as const, html }]),
    { kind: 'poll', poll: buildPoll({ question: 'Yuqoridagi savolning javobi qaysi?', options: q.options.map((_, k) => letter(k)), correct, explanation }, index, total) },
  ];
}
