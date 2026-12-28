/** v6/F2 — Fayldan o'qilgan savollarga rasmlarini joylash: matndagi [rasm:N] o'rniga rasmning o'zi. */
import type { SkippedImages } from './file-extract.ts';
import { MEDIA_LIMITS } from './media.ts';
import { IMAGE_MARK, IMAGE_REF, joinMarks } from '../../shared/parser/marks.ts';
import type { HemisQuestion, ParseReport } from '../../shared/parser/hemis-parser.ts';
import { hasImages, MAX_IMAGES_PER_PLACE, textBeside, type Img } from '../../shared/media.ts';

/** altered: rasm Word'da ko'ringanidan boshqacha, uni egasi solishtirishi kerak */
export interface PlacedImage extends Img { altered: boolean }

/** Ogohlantirish matni raqamning o'rtasidan kesilgan bo'lishi mumkin: "[rasm:1" */
const plain = (text: string) => joinMarks(text.replace(/\[rasm:\d*\]?/g, IMAGE_MARK));

/** check: rasmning biri olinmagan, ortiqcha yoki solishtirishni talab qiladi */
function take(text: string, images: (PlacedImage | null)[]) {
  const list: Img[] = [];
  let check = false;
  for (const [, n] of text.matchAll(IMAGE_REF)) {
    const found = images[Number(n)];
    if (list.some((x) => x.file === found?.file)) continue;
    if (!found || list.length >= MAX_IMAGES_PER_PLACE) { check = true; continue; }
    check ||= found.altered;
    list.push({ file: found.file, w: found.w, h: found.h });
  }
  return { list, check, text: plain(text) };
}

function place(q: HemisQuestion, images: (PlacedImage | null)[]): HemisQuestion {
  const own = take(q.question, images);
  const options = q.options.map((o) => take(o, images));
  const last = options.at(-1);
  // Faqat oxirgi variantning matni yonida rasm bo'lsa, u keyingi savolniki bo'lishi ham mumkin: joyini egasi tekshiradi
  const unclear = Boolean(last?.list.length && textBeside(last.text, last.list) && !options.slice(0, -1).some((o) => o.list.length));
  const check = unclear || own.check || options.some((o) => o.check);
  const placed: HemisQuestion = {
    ...q, question: own.text, options: options.map((o) => o.text),
    ...(q.explanation && { explanation: plain(q.explanation) }),
    ...(q.sourceText && { sourceText: plain(q.sourceText) }),
    ...(own.list.length && { images: own.list }),
    ...(options.some((o) => o.list.length) && { optionImages: options.map((o) => o.list) }),
  };
  return check ? { ...placed, needsReview: true, reviewReason: 'image' } : placed;
}

/** Hisobotdagi savollar rasmlari bilan. Rasmi to'liq olingan va javobi aniq savol tekshirishni kutmaydi */
export function placeImages(report: ParseReport, images: (PlacedImage | null)[]): ParseReport {
  const questions = report.questions.map((q) => place(q, images));
  const needsReviewCount = questions.filter((q) => q.needsReview).length;
  return { ...report, questions, needsReviewCount, validQuestions: questions.length - needsReviewCount, warnings: report.warnings.map(plain) };
}

export const skippedNotes = ({ outside, unread, tooMany, full }: SkippedImages): string[] => [
  ...(full ? [`Rasmlar uchun joy qolmagan: savollarning matni saqlandi, ${full} ta rasm qo'shilmadi.`] : []),
  ...(tooMany ? [`Bitta fayldan ${MEDIA_LIMITS.perFile} tagacha rasm olinadi, ${tooMany} tasi qo'shilmadi.`] : []),
  ...(unread ? [`${unread} ta rasm ochilmadi: hajmi katta yoki turi mos emas. Word'da uni PNG qilib qayta qo'ying.`] : []),
  ...(outside ? [`${outside} ta rasm savollardan tashqarida turibdi, u testga qo'shilmadi.`] : []),
];

export const imageFiles = (questions: Parameters<typeof hasImages>[0][]) =>
  [...new Set(questions.flatMap((q) => [...(q.images || []), ...(q.optionImages || []).flat()]).map((x) => x.file))];
