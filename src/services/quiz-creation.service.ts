/**
 * M4 — Yagona Test Yaratish Servisi (QuizCreationService)
 * 
 * Qoida 5: Web va Telegram bot bitta yagona servis orqali test yaratadi.
 * Kod takrorlanmaydi.
 */
import { env } from '../lib/env.ts';
import { isAiEnabled, AI_DISABLED_MESSAGE } from '../lib/settings.ts';
import { GoogleGenAI, Type } from '@google/genai';
import { 
  createQuiz, 
  countUserQuizzes,
  QuizRecord, 
  QuestionRecord, 
  generateId 
} from '../lib/db.ts';
import { 
  parseHemisQuizWithReport, 
  ParseReport, 
  HemisQuestion 
} from '../lib/hemis-parser.ts';
import { extractTextFromFile as extractTextInWorker } from '../lib/file-parse.ts';
import { mergeDraft, type DraftQuestion, type ReviewDraft } from '../../shared/draft.ts';
import { AI_FAILED_MESSAGE, generateQuestions, type Difficulty } from './ai-generator.ts';
import { 
  getEffectiveEntitlements, 
  consumeAiQuota,
  refundAiQuota
} from '../lib/entitlements.ts';

/** Moslik: dekodlash endi `file-extract.ts` da (worker bilan umumiy). */
export { decodeText } from '../lib/file-extract.ts';

export type { DraftQuestion, ReviewDraft };
export type Visibility = 'private' | 'unlisted' | 'public';
/** Yangi test kutubxonaga o'zi chiqmaydi: havola bilan ochiladi (TZ v5, E1). Kutubxonaga egasi qo'shadi. */
export const DEFAULT_VISIBILITY: Visibility = 'unlisted';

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
    const text = await this.extractTextFromFile(options.buffer, options.fileName, options.mimeType);
    if (!text) {
      return {
        success: false,
        report: { isHemis: false, totalFound: 0, validQuestions: 0, needsReviewCount: 0, warnings: ["Fayl bo'sh"], questions: [] },
        message: "Fayldan matn ajratib bo'lmadi."
      };
    }

    const title = options.title || options.fileName.replace(/\.[^/.]+$/, '').replace(/[_\\-]/g, ' ');
    return this.createFromText({
      text,
      userId: options.userId,
      title,
      timeLimitMinutes: options.timeLimitMinutes,
      sourceType: 'hemis',
      visibility: options.visibility,
      category: options.category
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
  }): { success: boolean; quiz?: QuizRecord; report: ParseReport; message?: string } {
    const d = QuizCreationService.draftFromText(options.text);
    if (!d.success) return { success: false, report: d.report, message: d.message };
    const pub = QuizCreationService.publish({
      userId: options.userId,
      title: options.title,
      category: options.category || options.subject,
      timeLimitMinutes: options.timeLimitMinutes,
      questions: mergeDraft(d.questions, d.review),
      sourceType: options.sourceType || 'hemis',
      visibility: options.visibility,
    });
    if (pub.truncated) d.report.warnings.push(`Tarifingiz bo'yicha maksimal ${pub.max} ta savol saqlandi (${d.report.totalFound} tadan).`);
    if (!pub.success) return { success: false, report: d.report, message: pub.message };
    return { success: true, quiz: pub.quiz, report: d.report };
  }

  /**
   * Matndan savollar (qoralama, test yaratmaydi). `questions`: javobi aniq savollar.
   * `review`: javobi noaniq savollar, ularni egasi belgilaydi (hech qachon taxmin qilinmaydi).
   */
  static draftFromText(text: string): { success: boolean; questions: DraftQuestion[]; review: ReviewDraft[]; report: ParseReport; message?: string } {
    const report = parseHemisQuizWithReport(text);
    if (!report.isHemis || report.questions.length === 0) {
      return {
        success: false, questions: [], review: [], report,
        message: "HEMIS shabloni aniqlanmadi. Format ++++ / ==== yoki 1. A) B) ko'rinishida bo'lishi kerak.",
      };
    }
    const questions: DraftQuestion[] = [];
    const review: ReviewDraft[] = [];
    report.questions.forEach((q: HemisQuestion, position) => {
      const base = { question: q.question, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation };
      if (q.needsReview) review.push({ ...base, correctAnswer: -1, needsReview: true, reviewReason: q.reviewReason || 'none', sourceText: q.sourceText, position });
      else questions.push(base);
    });
    return { success: true, report, questions, review };
  }

  /** Fayldan savollar (qoralama). */
  static async draftFromFile(buffer: Buffer, fileName: string, mimeType?: string) {
    const text = await QuizCreationService.extractTextFromFile(buffer, fileName, mimeType);
    if (!text) {
      const report: ParseReport = { isHemis: false, totalFound: 0, validQuestions: 0, needsReviewCount: 0, warnings: ["Fayl bo'sh"], questions: [] };
      return { success: false, questions: [] as DraftQuestion[], review: [] as ReviewDraft[], report, message: "Fayldan matn ajratib bo'lmadi." };
    }
    return QuizCreationService.draftFromText(text);
  }

  /** Telegram quiz-poll dan bitta savol. To'g'ri javobi noma'lum bo'lsa null (jimgina "A" olinmaydi). */
  static draftFromPoll(poll: { question?: string; options?: { text: string }[]; type?: string; correct_option_id?: number; explanation?: string }): DraftQuestion | null {
    if (!poll || poll.type !== 'quiz' || typeof poll.correct_option_id !== 'number') return null;
    const options = (poll.options || []).map((o) => String(o.text).trim()).filter(Boolean);
    if (!poll.question || options.length < 2 || poll.correct_option_id < 0 || poll.correct_option_id >= options.length) return null;
    return { question: poll.question.trim(), options, correctAnswer: poll.correct_option_id, explanation: poll.explanation || '' };
  }

  /**
   * Qoralamani NASHR qiladi: nom, kategoriya, vaqt, ko'rinish. Tarif maks. savol sonini qo'llaydi.
   * Web (/create) va bot shu funksiyadan foydalanadi.
   */
  static publish(options: {
    userId: string;
    title?: string;
    category?: string;
    timeLimitMinutes?: number;
    visibility?: Visibility;
    questions: DraftQuestion[];
    sourceType?: 'hemis' | 'gemini' | 'manual';
  }): { success: boolean; quiz?: QuizRecord; message?: string; truncated?: boolean; max?: number; quizLimit?: boolean } {
    const ent = getEffectiveEntitlements(options.userId).entitlements;
    if (countUserQuizzes(options.userId) >= ent.max_quizzes) {
      return { success: false, message: `Testlar limitingiz (${ent.max_quizzes} ta) to'lgan. Eskilarini o'chiring yoki tarifni oshiring.`, quizLimit: true };
    }
    const max = ent.max_questions;
    let qs = options.questions.filter(
      (q) => q.question?.trim() && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 6 &&
        (q.needsReview || (Number.isInteger(q.correctAnswer) && q.correctAnswer >= 0 && q.correctAnswer < q.options.length))
    );
    if (qs.length === 0) return { success: false, message: "Yaroqli savol yo'q." };
    const truncated = qs.length > max;
    if (truncated) {
      // Chegaraga sig'masa, avval javobi noaniq savollar tushib qoladi
      let ready = Math.min(max, qs.filter((q) => !q.needsReview).length);
      let unsure = max - ready;
      qs = qs.filter((q) => (q.needsReview ? unsure-- > 0 : ready-- > 0));
    }

    const quizId = generateId();
    const records: QuestionRecord[] = qs.map((q, idx) => ({
      id: generateId(), quiz_id: quizId, question: q.question.trim(), options: q.options.map((o) => o.trim()),
      correctAnswer: q.correctAnswer, explanation: q.explanation || '', order_num: idx,
      ...(q.needsReview ? { needsReview: true, reviewReason: q.reviewReason, sourceText: q.sourceText } : {}),
    }));
    const visibility: Visibility = options.visibility || DEFAULT_VISIBILITY;
    const quiz = createQuiz({
      id: quizId,
      user_id: options.userId,
      title: (options.title || '').trim().slice(0, 200) || `Test (${qs.length} ta savol)`,
      subject: options.category || 'Umumiy',
      category: options.category || 'Umumiy',
      source_type: options.sourceType || 'manual',
      total_questions: qs.length,
      time_limit_minutes: options.timeLimitMinutes ?? 0,
      is_public: visibility === 'public' ? 1 : 0,
      visibility,
      status: 'published',
    }, records);
    return { success: true, quiz, truncated, max };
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
    apiKey?: string;
  }): Promise<{ success: boolean; quiz?: QuizRecord; remainingQuota?: number; message?: string; quotaExceeded?: boolean; aiDisabled?: boolean }> {
    if (!isAiEnabled()) {
      return { success: false, aiDisabled: true, message: AI_DISABLED_MESSAGE };
    }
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

  /** AI orqali savollar (qoralama): kvota ATOMIK sarflanadi, xatoda qaytariladi. Test yaratmaydi. (Sinxron; uzoq ishlar uchun ai-jobs.ts) */
  static async draftFromAi(options: {
    prompt: string;
    userId: string;
    count?: number;
    difficulty?: Difficulty;
    apiKey?: string;
  }): Promise<{ success: boolean; questions?: DraftQuestion[]; message?: string; quotaExceeded?: boolean; aiDisabled?: boolean; remainingQuota?: number; dropped?: number }> {
    if (!isAiEnabled()) return { success: false, aiDisabled: true, message: AI_DISABLED_MESSAGE };
    const ent = getEffectiveEntitlements(options.userId);
    const limit = ent.entitlements.ai_daily_limit;
    const day = consumeAiQuota(options.userId, limit);
    if (!day) {
      return { success: false, quotaExceeded: true, message: `Bugungi AI limitingiz (${limit} ta) tugadi. Tarifni oshiring yoki HEMIS fayldan foydalaning.` };
    }
    try {
      const r = await generateQuestions(options);
      if (!r.questions.length) { refundAiQuota(options.userId, day); return { success: false, message: 'AI dan yaroqli savol olinmadi.' }; }
      return { success: true, questions: r.questions, dropped: r.dropped, remainingQuota: getEffectiveEntitlements(options.userId).ai_remaining };
    } catch (err: any) {
      refundAiQuota(options.userId, day);
      console.error('[AI] qoralama xatosi:', err?.message || err);
      return { success: false, message: AI_FAILED_MESSAGE };
    }
  }

  /** AI chaqiruvi + darhol nashr (web /from-ai marshruti uchun). Kvota allaqachon sarflangan. */
  private static async runAiGeneration(options: {
    prompt: string;
    userId: string;
    count?: number;
    difficulty?: Difficulty;
    subject?: string;
    apiKey?: string;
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

