/**
 * M4 — Yagona Test Yaratish Servisi (QuizCreationService)
 * 
 * Qoida 5: Web va Telegram bot bitta yagona servis orqali test yaratadi.
 * Kod takrorlanmaydi.
 */
import { env } from '../lib/env.ts';
import { MAX_QUESTIONS_CEILING } from '../lib/plan-defaults.ts';
import { isAiEnabled, AI_DISABLED_MESSAGE } from '../lib/settings.ts';
import { 
  createQuiz, 
  countUserFiles,
  TEMPORARY_MS,
  QuizRecord, 
  QuestionRecord, 
  generateId 
} from '../lib/db.ts';
import { 
  parseHemisQuizWithReport, 
  ParseReport, 
  HemisQuestion 
} from '../lib/hemis-parser.ts';
import { extractFileContent, extractTextFromFile as extractTextInWorker } from '../lib/file-parse.ts';
import { isMediaReason, mediaNotes, mergeDraft, PDF_IMAGES_NOTE, type DraftQuestion, type ReviewDraft } from '../../shared/draft.ts';
import { IMAGE_MARK, withoutMarks } from '../../shared/parser/marks.ts';
import { MAX_IMAGES_PER_PLACE, type Img } from '../../shared/media.ts';
import { pdfHasImages, type SkippedImages } from '../lib/file-extract.ts';
import { imageFiles, placeImages, skippedNotes, type PlacedImage } from '../lib/draft-images.ts';
import { hold, knownImages, MEDIA_LIMITS, mediaPath, mediaRoom, registerImages, release, stagingDir } from '../lib/media.ts';
import { fileMark } from '../lib/file-mark.ts';
import { subjectSlug } from '../lib/places.ts';
import { fileHash, getCachedAi, getCachedDraft, saveCachedAi, saveCachedDraft, type CachedAi } from '../lib/file-cache.ts';
import { assertReadableFile } from '../lib/file-parse.ts';
import { generateQuestions, questionCountFor, truncatedMessage } from './ai-generator.ts';
import { AiBudgetError, AI_BUDGET_MESSAGE, AI_FAILED_MESSAGE, isAiBudgetExhausted, type Difficulty } from './ai.service.ts';
import { 
  getEffectiveEntitlements, 
  inTransaction,
  consumeAiQuota,
  refundAiQuota
} from '../lib/entitlements.ts';

/** Moslik: dekodlash endi `file-extract.ts` da (worker bilan umumiy). */
export { decodeText } from '../lib/file-extract.ts';

export type { DraftQuestion, ReviewDraft };
export type Visibility = 'private' | 'unlisted' | 'public';
/** Botda yaratilgan testga vaqt: savol boshiga 48 soniya, kamida 5 daqiqa. Egasi muharrirda o'zgartiradi. */
export const autoMinutes = (questions: number) => Math.max(5, Math.ceil(questions * 0.8));
/** Yangi test kutubxonaga o'zi chiqmaydi: havola bilan ochiladi (TZ v5, E1). Kutubxonaga egasi qo'shadi. */
export const DEFAULT_VISIBILITY: Visibility = 'unlisted';

/** Katta fayldan ochilgan testlardan biri. label: savollarning fayldagi oralig'i, "501–1000" */
export type QuizPart = QuizRecord & { label: string };

/** 1197 savol, chegara 500: [500, 500, 197]. Oxirgisi juda kichik chiqsa (501 dan 1 ta qolsa), oxirgi ikkitasi teng bo'linadi. */
function partSizes(total: number, max: number): number[] {
  const sizes: number[] = [];
  for (let rest = total; rest > 0; rest -= sizes.at(-1)!) {
    sizes.push(rest <= max ? rest : rest - max < max / 10 ? Math.ceil(rest / 2) : max);
  }
  return sizes;
}

export class QuizCreationService {
  /**
   * Fayldan matn ajratib olish (Magic bytes va format tekshiruvi bilan)
   */
  static async extractTextFromFile(buffer: Buffer, fileName: string, mimeType?: string): Promise<string> {
    // F0.7: magic-bytes asosiy oqimda, pdf/docx parse esa worker thread'da (navbat + timeout)
    return extractTextInWorker(buffer, fileName, mimeType);
  }

  /**
   * Fayldan test yaratish (HEMIS Parser orqali)
   */
  static async createFromFile(options: {
    buffer: Buffer;
    fileName: string;
    mimeType?: string;
    userId: string;
    title?: string;
    timeLimitMinutes?: number;
    visibility?: Visibility;
    category?: string;
  }): Promise<{ success: boolean; quiz?: QuizRecord; report: ParseReport; message?: string }> {
    const d = await QuizCreationService.draftFromFile(options.buffer, options.fileName, options.mimeType, { userId: options.userId });
    if (d.notice) d.report.warnings.push(d.notice);
    return QuizCreationService.publishDraft(d, {
      ...options,
      title: options.title || options.fileName.replace(/\.[^/.]+$/, '').replace(/[_\\-]/g, ' '),
    });
  }

  /**
   * Matndan test yaratish (HEMIS Parser orqali)
   */
  static createFromText(options: {
    text: string;
    userId: string;
    title?: string;
    timeLimitMinutes?: number;
    sourceType?: 'hemis' | 'manual';
    visibility?: Visibility;
    category?: string;
    subject?: string;
    otm?: string | null;
    fan?: string | null;
  }): { success: boolean; quiz?: QuizRecord; report: ParseReport; message?: string } {
    return QuizCreationService.publishDraft(QuizCreationService.draftFromText(options.text), options);
  }

  /** O'qilgan savollarni darhol nashr qiladi. */
  private static publishDraft(
    d: { success: boolean; questions: DraftQuestion[]; review: ReviewDraft[]; report: ParseReport; message?: string },
    options: { userId: string; title?: string; timeLimitMinutes?: number; sourceType?: 'hemis' | 'manual'; visibility?: Visibility; category?: string; subject?: string; otm?: string | null; fan?: string | null }
  ): { success: boolean; quiz?: QuizRecord; report: ParseReport; message?: string } {
    if (!d.success) return { success: false, report: d.report, message: d.message };
    const pub = QuizCreationService.publish({
      userId: options.userId,
      title: options.title,
      category: options.category || options.subject,
      timeLimitMinutes: options.timeLimitMinutes,
      questions: mergeDraft(d.questions, d.review),
      sourceType: options.sourceType || 'hemis',
      visibility: options.visibility,
      otm: options.otm,
      fan: options.fan,
    });
    if (pub.notice) d.report.warnings.push(pub.notice);
    if (!pub.success) return { success: false, report: d.report, message: pub.message };
    return { success: true, quiz: pub.quiz, report: d.report };
  }

  /**
   * Matndan savollar (qoralama, test yaratmaydi). `questions`: javobi aniq savollar.
   * `review`: javobi noaniq savollar, ularni egasi belgilaydi (hech qachon taxmin qilinmaydi).
   * `images`: matndagi [rasm:N] lar uchun rasmlar.
   */
  static draftFromText(text: string, images?: (PlacedImage | null)[]): { success: boolean; questions: DraftQuestion[]; review: ReviewDraft[]; report: ParseReport; message?: string } {
    const parsed = parseHemisQuizWithReport(text);
    const report = images ? placeImages(parsed, images) : parsed;
    if (!report.isHemis || report.questions.length === 0) {
      return {
        success: false, questions: [], review: [], report,
        message: "HEMIS shabloni aniqlanmadi. Format ++++ / ==== yoki 1. A) B) ko'rinishida bo'lishi kerak.",
      };
    }
    const questions: DraftQuestion[] = [];
    const review: ReviewDraft[] = [];
    report.questions.forEach((q: HemisQuestion, position) => {
      const base: DraftQuestion = {
        question: q.question, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation,
        ...(q.images && { images: q.images }), ...(q.optionImages && { optionImages: q.optionImages }),
      };
      if (q.needsReview) review.push({ ...base, correctAnswer: isMediaReason(q.reviewReason) ? q.correctAnswer : -1, needsReview: true, reviewReason: q.reviewReason || 'none', sourceText: q.sourceText, position });
      else questions.push(base);
    });
    return { success: true, report, questions, review };
  }

  /**
   * Fayldan savollar (qoralama). Avval shu fayl o'qilgan bo'lsa, natija keshdan olinadi.
   * `store: false`: mehmonning fayli keshga yozilmaydi (diskni to'ldirib bo'lmasin), tayyor kesh esa unga ham ishlaydi.
   * `forAi: true`: HEMIS bo'lmagan fayl uchun AI savollari keshda bo'lsa, fayl qayta o'qilmaydi.
   * `userId`: Word fayldagi rasmlar shu odam hisobiga saqlanadi. Berilmasa, rasm o'rnida [rasm] qoladi va savol tekshirishni kutadi.
   */
  static async draftFromFile(buffer: Buffer, fileName: string, mimeType?: string, opts: { store?: boolean; forAi?: boolean; userId?: string } = {}): Promise<{
    success: boolean; questions: DraftQuestion[]; review: ReviewDraft[]; report: ParseReport; message?: string;
    text?: string; hash: string; aiCached?: CachedAi | null;
    /** Rasm va formula haqida odam tilida: "8 ta savolda rasm bor, ularni tekshiring." */
    notice?: string;
    /** Shundan savolga emas, butun faylga tegishlisi: olinmagan rasmlar, PDF */
    fileNotes?: string[];
  }> {
    const kind = assertReadableFile(buffer, fileName, mimeType);
    const { userId } = opts;
    const hash = fileHash(buffer);
    const cached = getCachedDraft(hash);
    const notesOf = (review: ReviewDraft[], skipped?: SkippedImages) => {
      const fileNotes = [...(skipped ? skippedNotes(skipped) : []), ...(kind === 'pdf' && pdfHasImages(buffer) ? [PDF_IMAGES_NOTE] : [])];
      return { fileNotes, notice: [...mediaNotes(review), ...fileNotes].join(' ') || undefined };
    };
    if (cached && !(userId && cached.withoutImages)) {
      const files = imageFiles([...cached.questions, ...cached.review]);
      // Hech kim saqlamagan testning rasmlari o'chib ketgan bo'lishi mumkin: unda fayl qaytadan o'qiladi
      if (files.every(mediaPath) && knownImages(files).size === files.length) {
        if (userId && files.length) hold(files, userId);
        return { success: true, hash, ...cached, ...notesOf(cached.review, cached.skipped) };
      }
    }

    const empty: ParseReport = { isHemis: false, totalFound: 0, validQuestions: 0, needsReviewCount: 0, warnings: [], questions: [] };
    const aiCached = opts.forAi ? getCachedAi(hash) : null;
    if (aiCached) return { success: false, hash, questions: [], review: [], report: empty, aiCached };

    const withImages = kind === 'docx' && userId;
    // Haqiqiy PNG va JPEG arxivda deyarli siqilmaydi: kichik fayldan juda katta rasm chiqsa, u diskni to'ldirish uchun yasalgan
    const { text, found } = withImages
      ? await extractFileContent(buffer, fileName, mimeType, { dir: stagingDir(), room: Math.min(mediaRoom(userId), buffer.length * 4), maxCount: MEDIA_LIMITS.perFile, maxBytes: MEDIA_LIMITS.imageBytes })
      : { text: await QuizCreationService.extractTextFromFile(buffer, fileName, mimeType), found: undefined };
    if (!text) {
      return { success: false, hash, questions: [], review: [], report: { ...empty, warnings: ["Fayl bo'sh"] }, message: "Fayldan matn ajratib bo'lmadi." };
    }
    let skipped = found?.skipped;
    let images: (PlacedImage | null)[] | undefined;
    if (found) {
      const saved = await registerImages(found.images, userId!);
      images = saved.map((image, i) => image && { ...image, altered: found.images[i]!.altered });
      const lost = found.images.filter((x, i) => x && !saved[i]).length;
      if (lost) skipped = { ...skipped!, full: skipped!.full + lost };
    }
    const d = QuizCreationService.draftFromText(text, images);
    // Joy yetmagani faylning emas, serverning shu paytdagi holati: keyingi odamga rasmlari bilan o'qiladi
    if (d.success && opts.store !== false && !skipped?.full) {
      const withoutImages = kind === 'docx' && !withImages && text.includes(IMAGE_MARK);
      saveCachedDraft(hash, { ...d, ...(skipped && Object.values(skipped).some(Boolean) && { skipped }), ...(withoutImages && { withoutImages }) });
    }
    return { ...d, hash, text, ...(d.success && notesOf(d.review, skipped)) };
  }

  /**
   * Telegram quiz-poll dan bitta savol. To'g'ri javobi noma'lum bo'lsa null (jimgina "A" olinmaydi).
   * Bot API to'g'ri javobni `correct_option_ids` ro'yxatida beradi, eskisi `correct_option_id` edi. Bir nechta to'g'ri javobli savol olinmaydi.
   */
  static draftFromPoll(poll: { question?: string; options?: { text: string }[]; type?: string; correct_option_ids?: number[]; correct_option_id?: number; explanation?: string }): DraftQuestion | null {
    const ids = poll?.correct_option_ids ?? [poll?.correct_option_id];
    const [right] = ids;
    if (!poll || poll.type !== 'quiz' || ids.length !== 1 || typeof right !== 'number') return null;
    const options = (poll.options || []).map((o) => String(o.text).trim()).filter(Boolean);
    if (!poll.question || options.length < 2 || right < 0 || right >= options.length) return null;
    return { question: poll.question.trim(), options, correctAnswer: right, explanation: poll.explanation || '' };
  }

  /**
   * Qoralamani NASHR qiladi: nom, kategoriya, vaqt, ko'rinish. Web (/create) va bot shu funksiyadan foydalanadi.
   * Tarifdagi "bitta testda savol" soniga sig'masa, savollar tartib bilan bir nechta testga bo'linadi (`parts`, `quiz` birinchisi).
   * Qismlarda `bundle_id` bir xil: ular testlar limitida bitta fayl hisoblanadi va birga yechiladi (v6/F1).
   * Bitta fayldan olinadigan eng ko'p savoldan ortig'i saqlanmaydi (`truncated`). Bo'lingani yoki qolgani `notice` da odam tilida.
   */
  static publish(options: {
    userId: string;
    title?: string;
    category?: string;
    /** 'auto': saqlangan savollar soniga qarab */
    timeLimitMinutes?: number | 'auto';
    visibility?: Visibility;
    questions: DraftQuestion[];
    sourceType?: 'hemis' | 'gemini' | 'manual';
    /** Limit to'lgan bo'lsa ham test tuzilsin: `expires_at` gacha turadi, keyin o'chadi. Berilmasa, saqlanmaydi (`quizLimit`) */
    temporary?: boolean;
    /** Qaysi OTM (`universities` dagi slug, chaqiruvchi tekshiradi) va qaysi fan (odam yozgan matn). Ixtiyoriy */
    otm?: string | null;
    fan?: string | null;
  }): { success: boolean; quiz?: QuizRecord; parts?: QuizPart[]; notice?: string; message?: string; truncated?: boolean; max?: number; quizLimit?: boolean } {
    const ent = getEffectiveEntitlements(options.userId).entitlements;
    const full = countUserFiles(options.userId) >= ent.max_quizzes;
    // Vaqtincha testlar ham saqlanadigani bilan bir xil songacha: disk to'lib ketmasin
    if (full && (!options.temporary || countUserFiles(options.userId, true) >= ent.max_quizzes)) {
      return { success: false, message: `Testlar limitingiz (${ent.max_quizzes} ta) to'lgan. Eskilarini o'chiring yoki tarifni oshiring.`, quizLimit: true };
    }
    const max = ent.max_questions;
    let qs = options.questions.filter(
      (q) => q.question?.trim() && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 6 &&
        (q.needsReview || (Number.isInteger(q.correctAnswer) && q.correctAnswer >= 0 && q.correctAnswer < q.options.length))
    );
    if (qs.length === 0) return { success: false, message: "Yaroqli savol yo'q." };
    const fits = MAX_QUESTIONS_CEILING;
    const left = Math.max(0, qs.length - fits);
    if (left) {
      // Joy yetmasa, avval javobi noaniq savollar tushib qoladi
      let ready = Math.min(fits, qs.filter((q) => !q.needsReview).length);
      let unsure = fits - ready;
      qs = qs.filter((q) => (q.needsReview ? unsure-- > 0 : ready-- > 0));
    }

    const files = imageFiles(qs);
    if (files.length) {
      const known = knownImages(files);
      const real = (list: Img[] = []) => list.slice(0, MAX_IMAGES_PER_PLACE).flatMap((x) => known.get(x.file) ?? []);
      qs = qs.map((q) => {
        const optionImages = q.options.map((_, i) => real(q.optionImages?.[i]));
        const lost = imageFiles([q]).some((file) => !known.has(file));
        // Rasmi o'chib ketgan savol rasmsiz yechilib ketmasin: egasi ko'radi
        return { ...q, images: real(q.images), optionImages, ...(lost && { needsReview: true, reviewReason: 'image' as const }) };
      });
    }

    const sizes = partSizes(qs.length, max);
    const split = sizes.length > 1 || left > 0;
    const title = (options.title || '').trim() || (split ? 'Test' : `Test (${qs.length} ta savol)`);
    const visibility: Visibility = options.visibility || DEFAULT_VISIBILITY;
    const bundle_id = sizes.length > 1 ? generateId() : null;
    const expires_at = full ? Date.now() + TEMPORARY_MS : null;
    const subject_slug = options.fan ? subjectSlug(options.fan) : null;
    let from = 0;
    const plan = sizes.map((size) => ({ label: `${from + 1}–${from + size}`, questions: qs.slice(from, (from += size)) }));
    // Oxirgisidan boshlab yoziladi: ro'yxatda yangi test tepada turadi, shunda birinchi qism birinchi ko'rinadi
    const parts = inTransaction(() => plan.reverse().map(({ label, questions }): QuizPart => {
      const quizId = generateId();
      const records: QuestionRecord[] = questions.map((q, idx) => ({
        id: generateId(), quiz_id: quizId, question: q.question.trim(), options: q.options.map((o) => o.trim()),
        correctAnswer: q.correctAnswer < q.options.length ? q.correctAnswer : -1, explanation: q.explanation || '', order_num: idx,
        ...(q.needsReview ? { needsReview: true, reviewReason: q.reviewReason, sourceText: q.sourceText } : {}),
        images: q.images, optionImages: q.optionImages,
      }));
      const quiz = createQuiz({
        id: quizId,
        user_id: options.userId,
        // Oraliq nomning boshida: uzun nom ro'yxatda kesilsa ham qismlar bir-biridan ajralib turadi
        title: `${split ? `${label}: ` : ''}${title}`.slice(0, 200),
        subject: options.category || 'Umumiy',
        category: options.category || 'Umumiy',
        source_type: options.sourceType || 'manual',
        total_questions: questions.length,
        time_limit_minutes: options.timeLimitMinutes === 'auto' ? autoMinutes(questions.length) : options.timeLimitMinutes ?? 0,
        is_public: visibility === 'public' ? 1 : 0,
        visibility,
        status: 'published',
        bundle_id,
        expires_at,
        university: options.otm,
        subject_slug,
        // Qo'lda yozilgan test fayldan emas: uning takrori ham bo'lmaydi
        file_mark: options.sourceType === 'hemis' || options.sourceType === 'gemini' ? fileMark(questions.map((q) => ({ ...q, unclear: q.needsReview }))) : null,
      }, records);
      return { ...quiz, label };
    })).reverse();
    if (files.length) release(files, options.userId);
    const notice = [
      split && (parts.length > 1 ? `${qs.length} savol ${parts.length} ta testga bo'lindi: tarifingizda bitta testga ${max} ta savol sig'adi.` : `Tarifingizda bitta testga ${max} ta savol sig'adi.`),
      left > 0 && `${left} ta savol saqlanmadi: bitta fayldan ko'pi bilan ${fits} ta savol olinadi.`,
    ].filter(Boolean).join(' ') || undefined;
    return { success: true, quiz: parts[0], parts, notice, truncated: left > 0, max };
  }

  /**
   * Gemini AI yordamida mavzu yoki matn bo'yicha test yaratish
   */
  static async createFromAi(options: {
    prompt: string;
    userId: string;
    count?: number;
    difficulty?: Difficulty;
    subject?: string;
  }): Promise<{ success: boolean; quiz?: QuizRecord; remainingQuota?: number; message?: string; quotaExceeded?: boolean; aiDisabled?: boolean; budgetExhausted?: boolean }> {
    if (!isAiEnabled()) {
      return { success: false, aiDisabled: true, message: AI_DISABLED_MESSAGE };
    }
    if (isAiBudgetExhausted()) return { success: false, budgetExhausted: true, message: AI_BUDGET_MESSAGE };
    const entitlements = getEffectiveEntitlements(options.userId);
    const limit = entitlements.entitlements.ai_daily_limit;

    // AI kvotasi ATOMIK sarflanadi; xatoda yoki natija bo'lmasa qaytariladi
    const quotaDay = consumeAiQuota(options.userId, limit);
    if (!quotaDay) {
      return {
        success: false,
        quotaExceeded: true,
        message: `Bugungi kunlik AI generatsiya limitingiz (${limit} ta) tugadi. Tarifni oshiring yoki HEMIS fayldan bepul foydalaning.`
      };
    }
    try {
      const result = await QuizCreationService.runAiGeneration(options);
      if (!result.success) refundAiQuota(options.userId, quotaDay);
      return result;
    } catch (err) {
      refundAiQuota(options.userId, quotaDay);
      throw err;
    }
  }

  /**
   * HEMIS bo'lmagan fayldan AI savollari (qoralama). Kvota ATOMIK sarflanadi, xatoda qaytariladi.
   * Shu fayl uchun savollar keshda bo'lsa Gemini chaqirilmaydi: budjet tugagan bo'lsa ham ishlaydi. Talabaning kunlik limiti
   * bunda ham sanaladi (tarif limiti o'zgarmaydi).
   */
  static async draftFromFileWithAi(options: { userId: string; hash: string; text?: string; cached?: CachedAi | null }): Promise<
    | { success: true; questions: DraftQuestion[]; notice?: string }
    | { success: false; code: 'AI_DISABLED' | 'AI_NO_KEY' | 'AI_BUDGET' | 'QUOTA_EXCEEDED' | 'AI_FAILED'; message: string }
  > {
    const { userId, hash, cached } = options;
    if (!isAiEnabled()) return { success: false, code: 'AI_DISABLED', message: AI_DISABLED_MESSAGE };
    if (!cached && !env.GEMINI_API_KEY) {
      console.warn("[AI] GEMINI_API_KEY yo'q: erkin matndan test tuzilmadi");
      return { success: false, code: 'AI_NO_KEY', message: "Bu faylda HEMIS test shabloni topilmadi. Erkin matndan test tuzish hozircha o'chiq." };
    }
    if (!cached && isAiBudgetExhausted()) return { success: false, code: 'AI_BUDGET', message: AI_BUDGET_MESSAGE };

    const limit = getEffectiveEntitlements(userId).entitlements.ai_daily_limit;
    const day = consumeAiQuota(userId, limit);
    if (!day) return { success: false, code: 'QUOTA_EXCEEDED', message: `Bugungi AI limitingiz (${limit} ta) tugadi. Tarifni oshiring yoki HEMIS fayldan foydalaning.` };
    const done = (r: CachedAi) => ({ success: true as const, questions: r.questions, notice: r.truncated ? truncatedMessage() : undefined });
    if (cached) return done(cached);
    try {
      const text = withoutMarks(options.text || '');
      const r = await generateQuestions({ prompt: text, count: questionCountFor(text.length), userId, fileHash: hash, inUzbek: true });
      if (r.questions.length) {
        // Budjet yoki xato sabab yarmida qolgan natija keshlanmaydi: keyingi talabaga to'liq test tuziladi
        if (r.complete) saveCachedAi(hash, r);
        return done(r);
      }
      refundAiQuota(userId, day);
      return { success: false, code: 'AI_FAILED', message: "AI bu fayldan savol tuza olmadi. Boshqa fayl tanlang." };
    } catch (err: any) {
      refundAiQuota(userId, day);
      if (err instanceof AiBudgetError) return { success: false, code: 'AI_BUDGET', message: AI_BUDGET_MESSAGE };
      console.error('[AI] fayldan savol tuzilmadi:', err?.message || err);
      return { success: false, code: 'AI_FAILED', message: AI_FAILED_MESSAGE };
    }
  }

  /** AI chaqiruvi + darhol nashr (web /from-ai marshruti uchun). Kvota allaqachon sarflangan. */
  private static async runAiGeneration(options: {
    prompt: string;
    userId: string;
    count?: number;
    difficulty?: Difficulty;
    subject?: string;
  }): Promise<{ success: boolean; quiz?: QuizRecord; remainingQuota?: number; message?: string }> {
    const r = await generateQuestions(options);
    if (!r.questions.length) return { success: false, message: 'AI dan yaroqli savol olinmadi.' };
    const pub = QuizCreationService.publish({
      userId: options.userId,
      title: options.subject || options.prompt.substring(0, 40) + '...',
      category: options.subject || 'Umumiy',
      questions: r.questions,
      sourceType: 'gemini',
    });
    if (!pub.success) return { success: false, message: pub.message };
    return { success: true, quiz: pub.quiz, remainingQuota: getEffectiveEntitlements(options.userId).ai_remaining };
  }

  /**
   * Qo'lda savolma-savol test yaratish
   */
  static createManual(options: {
    userId: string;
    title: string;
    subject?: string;
    timeLimitMinutes?: number;
    questions: QuestionRecord[];
  }): { success: boolean; quiz: QuizRecord } {
    const quizId = generateId();
    const questionRecords: QuestionRecord[] = options.questions.map((q, idx) => ({
      ...q,
      id: q.id || generateId(),
      quiz_id: quizId,
      order_num: idx
    }));

    const quizRecord: QuizRecord = {
      id: quizId,
      user_id: options.userId,
      title: options.title,
      subject: options.subject || 'Umumiy',
      source_type: 'manual',
      total_questions: questionRecords.length,
      time_limit_minutes: options.timeLimitMinutes || Math.max(5, questionRecords.length),
      visibility: DEFAULT_VISIBILITY,
      is_public: 0
    };

    const createdQuiz = createQuiz(quizRecord, questionRecords);
    return { success: true, quiz: createdQuiz };
  }
}

