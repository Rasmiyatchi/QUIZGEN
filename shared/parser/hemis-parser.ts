/**
 * Universal HEMIS test parser v4 (SHARED paket: server, bot va klient bir xil kodni ishlatadi).
 * 0 AI token, tez (150 savol << 1 soniya), hisobot bilan.
 *
 * Formatlar:
 *  1. Simvolli: ++++ savol ==== variant ==== #to'g'ri
 *  2. Raqamlangan: "1. Savol / A) ... B) ... / Javob: A" (A–F, lotin va kirill)
 *  3. Raqamsiz: bo'sh qator bilan ajratilgan bloklar
 *  4. Belgilar: *A) yoki #A) yoki "A) matn (+)" va docx dagi qalin/rangli/tagiga chizilgan variant (docx-extract.ts `*` qo'yadi)
 *
 * MUHIM: to'g'ri javob aniqlanmasa (belgi yo'q yoki bir nechta) savol `needsReview=true`, `correctAnswer=-1` bo'ladi.
 * Hech qachon jimgina birinchi variant olinmaydi; javobni test egasi belgilaydi.
 */

import type { ReviewReason } from '../draft.ts';
import type { WithImages } from '../media.ts';
import { IMAGE_MARK, imageLast, mediaReason, subscript, superscript } from './marks.ts';

/**
 * O'qish qoidalari versiyasi. Shu fayl, docx-extract.ts yoki file-extract.ts dagi o'zgarish natijani o'zgartirsa, OSHIRING:
 * aks holda avval yuklangan fayllar keshdan eski natija bilan chiqaveradi (src/lib/file-cache.ts).
 */
export const PARSER_VERSION = 4;

export interface HemisQuestion extends WithImages {
  question: string;
  options: string[];
  /** -1 = aniqlanmadi (needsReview) */
  correctAnswer: number;
  explanation?: string;
  needsReview?: boolean;
  /** none: javob belgisi yo'q (yoki variantlarga mos emas), multiple: bir nechta belgi; image, formula: matnga o'tmagan narsa bor (javob ma'lum bo'lishi mumkin) */
  reviewReason?: ReviewReason;
  /** Savolning fayldagi asl matni (faqat needsReview bo'lsa) */
  sourceText?: string;
}

export interface ParseReport {
  isHemis: boolean;
  formatType?: 'symbol' | 'numbered' | 'lettered' | 'html';
  /** topilgan savollar (needsReview ham kiradi) */
  totalFound: number;
  /** to'g'ri javobi aniq savollar ("o'qildi") */
  validQuestions: number;
  needsReviewCount: number;
  warnings: string[];
  questions: HemisQuestion[];
  durationMs?: number;
}

export interface ParseResult {
  isHemis: boolean;
  formatType?: 'symbol' | 'numbered' | 'lettered' | 'html';
  questions: HemisQuestion[];
}

const MAX_OPTIONS = 6;
const MAX_SOURCE_CHARS = 2000;

function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[   ]/g, ' ')
    .replace(/​/g, '')
    .trim();
}

// ---------------------------------------------------------------------------
// Harflar: lotin A–F, kirill А–Е (Б, В, Г, Д), va ko'rinishi o'xshash harflar
// ---------------------------------------------------------------------------
const LATIN = 'abcdefghij';
const LOOKALIKE: Record<string, string> = { 'а': 'a', 'в': 'b', 'с': 'c', 'е': 'e', 'ё': 'e', 'ѕ': 's' };
const CYR_ORDER = 'абвгде';
const OPT_LETTER = 'A-Ja-jА-ЕЁСабвгдеёс';

/** Harfni indeksga o'giradi (orqaga moslik). Noma'lum bo'lsa -1 (avval jimgina 0 edi). */
export function letterToIndex(letter: string): number {
  const l = (letter || '').toLowerCase();
  const li = LATIN.indexOf(l);
  if (li >= 0) return li;
  const ci = CYR_ORDER.indexOf(l);
  return ci;
}

/** Savolning o'z variant harflari bo'yicha javob harfini topadi (A≡А, B≡В, C≡С lookalike hisobga olinadi). */
function resolveAnswerLetter(answer: string, markers: string[]): number {
  const a = answer.toLowerCase();
  const m = markers.map((x) => x.toLowerCase());
  const direct = m.indexOf(a);
  if (direct >= 0) return direct;
  const cyrillicProper = m.some((x) => 'бгд'.includes(x));
  if (cyrillicProper) return -1;
  const norm = (x: string) => LOOKALIKE[x] ?? x;
  return m.map(norm).indexOf(norm(a));
}

// ---------------------------------------------------------------------------
// Qator darajasidagi aniqlash
// ---------------------------------------------------------------------------
const OPTION_LINE = new RegExp(`^\\s*([#*+])?\\s*([${OPT_LETTER}])\\s*[.)]\\s*(.*)$`);
const ANSWER_PREFIX = `^\\s*(?:to['\`‘’ʻʼ]?g['\`‘’ʻʼ]?ri\\s+javob|tog['\`‘’ʻʼ]?ri\\s+javob|javob|kalit|жавоб|тўғри\\s+жавоб|ответ|правильный\\s+ответ|answer|ans|key)\\s*[:=\\-–—]?\\s*`;
const ANSWER_LINE = new RegExp(`${ANSWER_PREFIX}([${OPT_LETTER}]|\\d)\\s*[.)]?\\s*$`, 'i');
/** "Javob: A, C" yoki "Javob: A va C": bir nechta javob ko'rsatilgan */
const ANSWER_MULTI_LINE = new RegExp(
  `${ANSWER_PREFIX}(?:[${OPT_LETTER}]|\\d)(?:\\s*[.)]?\\s*(?:[,;/+&]|\\s(?:va|ва|и|and)\\s)\\s*(?:[${OPT_LETTER}]|\\d))+\\s*[.)]?\\s*$`,
  'i'
);
const EXPLAIN_LINE = /^\s*(?:izoh|tushuntirish|sharh|изоҳ|пояснение|explanation)\s*[:\-–—]\s*(.+)$/i;
const QUESTION_NUMBER = /^\s*(?:\d{1,4}\s*[.)]|\d{1,4}\s*-\s*savol\s*[.:)]?|savol\s+\d{1,4}\s*[.:)]?|вопрос\s+\d{1,4}\s*[.:)]?)\s*/i;

/** "A) x B) y C) z" bir qatorda bo'lsa, har variantni alohida qatorga ajratadi (faqat ketma-ket harflar bo'lsa). */
function splitInlineOptions(line: string): string[] {
  const re = new RegExp(`(?:^|\\s)([#*+]?)([${OPT_LETTER}])\\s*[.)]\\s+`, 'g');
  const hits: { idx: number; letter: string; start: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const start = m.index + (m[0].length - m[0].trimStart().length);
    hits.push({ idx: m.index, letter: m[2], start });
  }
  if (hits.length < 2) return [line];
  // ketma-ket (A,B,C…) bo'lishi shart — "Fe) …" kabi tasodifiy mosliklarni ajratmaymiz
  const seq = hits.every((h, i) => i === 0 || resolveIndex(h.letter) === resolveIndex(hits[i - 1].letter) + 1);
  if (!seq || resolveIndex(hits[0].letter) !== 0) return [line];
  const parts: string[] = [];
  if (hits[0].start > 0) {
    const head = line.slice(0, hits[0].start).trim();
    if (head) parts.push(head);
  }
  hits.forEach((h, i) => parts.push(line.slice(h.start, i + 1 < hits.length ? hits[i + 1].start : undefined).trim()));
  return parts;
}

function resolveIndex(letter: string): number {
  const l = letter.toLowerCase();
  if (LATIN.includes(l)) return LATIN.indexOf(l);
  if (LOOKALIKE[l]) return LATIN.indexOf(LOOKALIKE[l]);
  return CYR_ORDER.indexOf(l);
}

function normalizeLines(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) { out.push(''); continue; }
    out.push(...splitInlineOptions(line));
  }
  return out;
}

const MEDIA_WARNING = { image: 'savolda rasm bor', formula: "formula to'liq o'qilmadi" };

/** Bitta savol blokini tahlil qiladi. */
function parseBlock(lines: string[], label: string, warnings: string[]): HemisQuestion | null {
  const nonEmpty = lines.filter((l) => l.length > 0);
  if (nonEmpty.length < 3) return null;

  let i = 0;
  const qParts: string[] = [];
  for (; i < nonEmpty.length; i++) {
    if (OPTION_LINE.test(nonEmpty[i]) && qParts.length > 0) break;
    if (ANSWER_LINE.test(nonEmpty[i]) || ANSWER_MULTI_LINE.test(nonEmpty[i])) break;
    qParts.push(nonEmpty[i]);
  }
  let questionText = qParts.join(' ').replace(QUESTION_NUMBER, '').trim();
  if (!questionText) return null;

  const options: string[] = [];
  const markers: string[] = [];
  const marked: number[] = [];
  const answerTokens = new Set<string>();
  let multiAnswerLine = false;
  let explanation: string | undefined;

  for (; i < nonEmpty.length; i++) {
    const line = nonEmpty[i];
    const ans = ANSWER_LINE.exec(line);
    if (ans) { answerTokens.add(ans[1].toLowerCase()); continue; }
    if (ANSWER_MULTI_LINE.test(line)) { multiAnswerLine = true; continue; }
    const ex = EXPLAIN_LINE.exec(line);
    if (ex) { explanation = ex[1].trim(); continue; }
    const om = OPTION_LINE.exec(line);
    if (om) {
      let text = om[3].trim();
      let isMarked = Boolean(om[1]);
      if (/^[*#]\s*\S/.test(text)) { isMarked = true; text = text.replace(/^[*#]\s*/, '').trim(); }
      if (/\(\+\)\s*$/.test(text)) { isMarked = true; text = text.replace(/\s*\(\+\)\s*$/, '').trim(); }
      if (!text) continue;
      if (isMarked) marked.push(options.length);
      markers.push(om[2]);
      options.push(text);
    } else if (options.length > 0) {
      // variant matni keyingi qatorga o'tgan
      options[options.length - 1] += ' ' + line;
    }
  }

  if (options.length < 2) {
    warnings.push(`${label}: variantlar topilmadi yoki yetarli emas ("${questionText.slice(0, 40)}…")`);
    return null;
  }

  let correct = -1;
  let reason: string | undefined;
  let reviewReason: 'none' | 'multiple' = 'none';
  // "Javob: A" qatori belgidan ustun: qalin shrift tasodifiy bo'lishi mumkin
  if (multiAnswerLine || answerTokens.size > 1) {
    reviewReason = 'multiple';
    reason = "Bir nechta javob ko'rsatilgan";
  } else if (answerTokens.size === 1) {
    const [answerToken] = answerTokens;
    correct = /^\d$/.test(answerToken) ? Number(answerToken) - 1 : resolveAnswerLetter(answerToken, markers);
    if (correct < 0 || correct >= options.length) {
      correct = -1;
      reason = `Javob harfi ("${answerToken.toUpperCase()}") variantlar orasida yo'q`;
    }
  } else if (marked.length > 1) {
    reviewReason = 'multiple';
    reason = `${marked.length} ta variant to'g'ri deb belgilangan`;
  } else if (marked.length === 1) {
    correct = marked[0];
  } else {
    reason = "To'g'ri javob belgilanmagan";
  }

  if (options.length > MAX_OPTIONS) {
    warnings.push(`${label}: ${options.length} ta variant — faqat dastlabki ${MAX_OPTIONS} tasi qoldi`);
    if (correct >= MAX_OPTIONS) { correct = -1; reason = "To'g'ri javob 6-variantdan keyin joylashgan"; }
    options.length = MAX_OPTIONS;
  }

  const media = mediaReason({ question: questionText, options });
  const needsReview = correct < 0 || media !== null;
  if (needsReview) warnings.push(`${label}: ${media ? MEDIA_WARNING[media] : reason} — qo'lda tekshirish kerak ("${questionText.slice(0, 30)}…")`);
  return {
    question: questionText, options, correctAnswer: correct, explanation, needsReview,
    ...(needsReview ? { reviewReason: media ?? reviewReason, sourceText: nonEmpty.join('\n').slice(0, MAX_SOURCE_CHARS) } : {}),
  };
}

// ---------------------------------------------------------------------------
// 1-shablon: ++++ / ====
// ---------------------------------------------------------------------------
const isMarkedPart = (part: string) => /^[#*+]/.test(part) || /\(\+\)\s*$/.test(part);
/** "1. … / 2. …": bir nechta raqamlangan fikr */
const isStatementList = (part: string) => /^1\s*[.)]\s*\D/.test(part) && /\n\s*2\s*[.)]\s*\D/.test(part);

/**
 * Ikki savol orasida "++++" tushib qolgan bo'lsa, blokni ajratadi. Faqat shubhasiz holatda: bo'laklar teng, har birida bitta belgi bor
 * va keyingi bo'lak savol kabi tugaydi. Aks holda blok butun qoladi, egasi "bir nechta javob belgilangan" deb ko'radi.
 */
function splitGlued(parts: string[]): string[][] {
  const count = parts.filter(isMarkedPart).length;
  const size = parts.length / count;
  if (count < 2 || !Number.isInteger(size) || size < 4) return [parts];
  const chunks = Array.from({ length: count }, (_, i) => parts.slice(i * size, (i + 1) * size));
  const clean = chunks.every(([question, ...options], i) =>
    !isMarkedPart(question) && options.filter(isMarkedPart).length === 1 && (i === 0 || /[?:]$/.test(question)));
  return clean ? chunks : [parts];
}

/** Savol bilan uning raqamlangan fikrlari orasiga ortiqcha "====" tushgan bo'lsa, fikrlar savolga qaytariladi. */
function joinStatements(parts: string[]): string[] {
  const [question, first, ...rest] = parts;
  return rest.length >= 2 && isStatementList(first) && !rest.some(isStatementList) ? [`${question}\n${first}`, ...rest] : parts;
}

const joinLines = (text: string) => text.replace(/\s*\n\s*/g, ' ');
/**
 * Savol matni: fayldagi tartib raqami tushib qoladi (yil bo'lishi mumkin bo'lgan son emas), ko'chgan qatorlar birlashadi,
 * raqamlangan fikrlar esa har biri o'z qatorida qoladi (ekranda ham shunday chiqadi).
 */
function questionTitle(raw: string, total: number): string {
  const number = total >= 1000 ? /^\d{1,4}\s*[.)](?:\s+|(?=[^\d\s]))/ : /^\d{1,3}\s*[.)](?:\s+|(?=[^\d\s]))/;
  const text = ((isStatementList(raw) ? raw : raw.replace(number, '')).replace(/^\.\s+/, '') || raw).replace(/[ \t]+/g, ' ');
  const list = isStatementList(text) ? 0 : text.search(/\n\s*1\s*[.)]\s*\D/);
  if (list < 0) return joinLines(text);
  const statements = text.slice(list).trim().replace(/\s*\n\s*/g, '\n');
  return list ? `${joinLines(text.slice(0, list).trim())}\n${statements}` : statements;
}

function parseSymbolFormat(text: string): { questions: HemisQuestion[]; warnings: string[] } {
  const blocks = text
    .split(/\+{4,}/)
    .flatMap((b) => splitGlued(b.split(/={4,}/).map((p) => p.trim()).filter(Boolean)))
    .filter((parts) => parts.length > 0)
    .map(joinStatements);
  const questions: HemisQuestion[] = [];
  const warnings: string[] = [];

  blocks.forEach((parts, bIdx) => {
    const label = `${bIdx + 1}-savol`;
    if (parts.length < 2) {
      if (parts[0] && parts[0].length > 5) warnings.push(`${label}: ajratuvchi (====) bilan to'liq ajratilmagan`);
      return;
    }
    const options: string[] = [];
    const marked: number[] = [];
    for (const raw of parts.slice(1)) {
      let opt = raw;
      let isMarked = false;
      if (/^[#*+]/.test(opt)) { isMarked = true; opt = opt.replace(/^[#*+]\s*/, '').trim(); }
      else if (/\(\+\)\s*$/.test(opt)) { isMarked = true; opt = opt.replace(/\s*\(\+\)\s*$/, '').trim(); }
      if (!opt) continue;
      if (isMarked) marked.push(options.length);
      options.push(opt);
    }
    let correct = marked.length === 1 ? marked[0] : -1;
    if (options.length < 2) { warnings.push(`${label}: variantlar yetarli emas (kamida 2 ta)`); return; }
    if (options.length > MAX_OPTIONS) {
      warnings.push(`${label}: ${options.length} ta variant — dastlabki ${MAX_OPTIONS} tasi qoldi`);
      if (correct >= MAX_OPTIONS) correct = -1;
      options.length = MAX_OPTIONS;
    }
    const question = questionTitle(parts[0], blocks.length);
    const media = mediaReason({ question, options });
    const needsReview = correct < 0 || media !== null;
    const multiple = marked.length > 1;
    if (needsReview) warnings.push(`${label}: ${media ? MEDIA_WARNING[media] : multiple ? `${marked.length} ta variant to'g'ri deb belgilangan` : "to'g'ri javob belgilanmagan (# yoki * yo'q)"} — qo'lda tekshirish kerak`);
    questions.push({
      question,
      options,
      correctAnswer: correct,
      needsReview,
      ...(needsReview ? { reviewReason: media ?? (multiple ? 'multiple' as const : 'none' as const), sourceText: parts.join('\n====\n').slice(0, MAX_SOURCE_CHARS) } : {}),
    });
  });
  return { questions, warnings };
}

// ---------------------------------------------------------------------------
// 2/3-shablon: raqamlangan yoki raqamsiz harfli variantlar
// ---------------------------------------------------------------------------
function parseLettered(text: string): { questions: HemisQuestion[]; warnings: string[]; numbered: boolean } {
  const lines = normalizeLines(text);
  const joined = lines.join('\n');
  const numbered = /^\s*(?:\d{1,4}\s*[.)]|\d{1,4}\s*-\s*savol|savol\s+\d{1,4}|вопрос\s+\d{1,4})\s+\S/im.test(joined);

  let blocks: string[][];
  if (numbered) {
    // Savol raqami bilan boshlanuvchi qator — yangi blok (variant ichidagi "1) " emas: oldingi qator variant bo'lsa ham raqam yangi savol)
    blocks = [];
    let cur: string[] = [];
    for (const l of lines) {
      const startsQ = l && QUESTION_NUMBER.test(l) && !OPTION_LINE.test(l);
      if (startsQ && cur.some((x) => x)) { blocks.push(cur); cur = []; }
      cur.push(l);
    }
    if (cur.some((x) => x)) blocks.push(cur);
  } else {
    blocks = joined.split(/\n\s*\n/).map((b) => b.split('\n'));
  }

  const questions: HemisQuestion[] = [];
  const warnings: string[] = [];
  blocks.forEach((b, i) => {
    const q = parseBlock(b, `${i + 1}-blok`, warnings);
    if (q) questions.push(q);
  });
  // savollar raqamlangan bo'lsa ogohlantirishlarda haqiqiy raqamni ko'rsatamiz
  return { questions, warnings, numbered };
}

// ---------------------------------------------------------------------------
// HTML (mammoth) — zaxira yo'li; asosiy yo'l docx-extract.ts
// ---------------------------------------------------------------------------
export function preprocessHtmlDocx(html: string): string {
  const decodeEntities = (x: string) =>
    x.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const stripTags = (x: string) => decodeEntities(x.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const optStart = new RegExp('^[' + OPT_LETTER + ']\\s*[.)]\\s');
  // Variant abzaci ichida qalin/tagiga chizilgan qism bo'lsa — butun variant to'g'ri javob (`*A) …`)
  const withParas = html
    .replace(/<img\b[^>]*>/gi, ` ${IMAGE_MARK} `)
    .replace(/<(sup|sub)>([\s\S]*?)<\/\1>/gi, (_m, tag: string, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '');
      return /^[\s#*]*$/.test(plain) ? plain : tag.toLowerCase() === 'sup' ? superscript(plain) : subscript(plain);
    })
    .replace(/<\/tr>/gi, '</p><p></p>')
    .replace(/<\/t[dh]>/gi, '</p>')
    .replace(/<br\s*\/?>/gi, '</p><p>')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, inner: string) => {
      const plain = imageLast(stripTags(inner));
      const emph = /<(?:strong|b|u)\b/i.test(inner);
      return '\u0001' + (emph && optStart.test(plain) ? '*' : '') + plain + '\u0002';
    });
  const out = withParas
    .replace(/<[^>]+>/g, '')
    .split('\u0002')
    .map((chunk) => chunk.replace(/^[\s\S]*\u0001/, '').trim())
    .join('\n');
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// ---------------------------------------------------------------------------
// Asosiy kirish nuqtasi
// ---------------------------------------------------------------------------
function build(
  formatType: ParseReport['formatType'],
  questions: HemisQuestion[],
  warnings: string[],
  t0: number
): ParseReport {
  const needsReviewCount = questions.filter((q) => q.needsReview).length;
  return {
    isHemis: true,
    formatType,
    totalFound: questions.length,
    validQuestions: questions.length - needsReviewCount,
    needsReviewCount,
    warnings,
    questions,
    durationMs: Date.now() - t0,
  };
}

export function parseHemisQuizWithReport(rawText: string): ParseReport {
  const t0 = Date.now();
  const cleaned = cleanText(rawText || '');

  if (cleaned.includes('++++') && cleaned.includes('====')) {
    const { questions, warnings } = parseSymbolFormat(cleaned);
    if (questions.length > 0) return build('symbol', questions, warnings, t0);
  }

  if (new RegExp(`^\\s*[#*+]?\\s*[${OPT_LETTER}]\\s*[.)]\\s+\\S`, 'm').test(cleaned)) {
    const { questions, warnings, numbered } = parseLettered(cleaned);
    if (questions.length > 0) return build(numbered ? 'numbered' : 'lettered', questions, warnings, t0);
  }

  return {
    isHemis: false,
    totalFound: 0,
    validQuestions: 0,
    needsReviewCount: 0,
    warnings: ["HEMIS shabloni topilmadi. ++++ / ==== yoki '1. Savol A) B) C) D) Javob: A' formatida bo'lishi kerak."],
    questions: [],
    durationMs: Date.now() - t0,
  };
}

/** Orqaga moslik: faqat to'g'ri javobi ANIQ savollarni qaytaradi (needsReview tashlanadi). */
export function parseHemisQuiz(rawText: string): ParseResult {
  const report = parseHemisQuizWithReport(rawText);
  return { isHemis: report.isHemis, formatType: report.formatType, questions: report.questions.filter((q) => !q.needsReview) };
}
