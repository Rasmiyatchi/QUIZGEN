/**
 * M5 — AI savol generatsiyasi: uzun matnni bo'laklash, javobni zod bilan tekshirish, variantlarni aralashtirish.
 * Gemini chaqiruvi `ai.service.ts` dagi `aiClient.generate` orqali (testlarda almashtiriladi).
 */
import crypto from 'crypto';
import { z } from 'zod';
import { env } from '../lib/env.ts';
import { aiClient, AiBudgetError, AI_FAILED_MESSAGE, type AiContext, type Difficulty } from './ai.service.ts';

export { aiClient, AI_FAILED_MESSAGE, type Difficulty };

export interface AiQuestion {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

export const MAX_CHUNK_CHARS = 12_000;
export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 50;

/** AI javobining har bir savoli shu sxema bo'yicha tekshiriladi. Yaroqsizi tashlanadi — jimgina 0 deb olinmaydi. */
export const AiQuestionSchema = z
  .object({
    question: z.string().trim().min(5).max(1000),
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(6),
    correctAnswer: z.number().int().min(0),
    explanation: z.string().trim().max(1000).optional().nullable(),
  })
  .refine((q) => q.correctAnswer < q.options.length, { message: "correctAnswer variantlar ichida bo'lishi kerak", path: ['correctAnswer'] })
  .refine((q) => new Set(q.options.map((o) => o.toLowerCase())).size === q.options.length, { message: 'Variantlar takrorlangan', path: ['options'] });

/** Uzun matnni so'z chegarasida kesadi (AI_MAX_INPUT_CHARS). */
export function limitInput(text: string, max = env.AI_MAX_INPUT_CHARS): { text: string; truncated: boolean } {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (clean.length <= max) return { text: clean, truncated: false };
  const cut = clean.slice(0, max);
  return { text: cut.replace(/\s+\S{0,60}$/, ''), truncated: true };
}

export const truncatedMessage = () =>
  `Matn uzun bo'lgani uchun AI uning boshidagi ${String(env.AI_MAX_INPUT_CHARS).replace(/\B(?=(\d{3})+$)/g, ' ')} belgisini o'qidi. Qolgan qismi uchun matnni bo'lib yuboring.`;

/** Fayldan tuziladigan savollar soni matn hajmiga qarab: taxminan har 800 belgiga bitta. */
export const questionCountFor = (chars: number) => Math.min(MAX_QUESTIONS, Math.max(MIN_QUESTIONS, Math.round(Math.min(chars, env.AI_MAX_INPUT_CHARS) / 800)));

/** Bo'laklash: abzaslar chegarasida, har bo'lak <= maxChars. */
export function splitIntoChunks(text: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (clean.length <= maxChars) return [clean];
  const paragraphs = clean.split(/\n\s*\n|\n/);
  const chunks: string[] = [];
  let cur = '';
  for (let p of paragraphs) {
    while (p.length > maxChars) {
      // juda uzun abzas — gap oxirida bo'lamiz
      let cut = p.lastIndexOf('. ', maxChars);
      if (cut < maxChars * 0.5) cut = maxChars;
      else cut += 1;
      if (cur) { chunks.push(cur); cur = ''; }
      chunks.push(p.slice(0, cut).trim());
      p = p.slice(cut).trim();
    }
    if ((cur + '\n' + p).length > maxChars && cur) { chunks.push(cur); cur = p; }
    else cur = cur ? cur + '\n' + p : p;
  }
  if (cur) chunks.push(cur);
  return chunks.filter(Boolean);
}

const ALL_OF_ABOVE = /^(barcha|hammasi|hech\s*biri|yuqoridagilar|все|ни\s*один|всё|all of|none of)/i;

/** Variantlarni aralashtiradi va correctAnswer ni mos ravishda ko'chiradi. "Hammasi to'g'ri" turidagi variant bo'lsa — aralashtirilmaydi. */
export function shuffleQuestionOptions(q: AiQuestion, rand: (n: number) => number = (n) => crypto.randomInt(n)): AiQuestion {
  if (q.options.some((o) => ALL_OF_ABOVE.test(o.trim()))) return q;
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return { ...q, options: idx.map((i) => q.options[i]), correctAnswer: idx.indexOf(q.correctAnswer) };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function validateAiItems(items: unknown[]): { valid: AiQuestion[]; dropped: number } {
  const valid: AiQuestion[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const it of items) {
    const r = AiQuestionSchema.safeParse(it);
    if (!r.success) { dropped++; continue; }
    const key = norm(r.data.question);
    if (seen.has(key)) { dropped++; continue; }
    seen.add(key);
    valid.push({ question: r.data.question, options: r.data.options, correctAnswer: r.data.correctAnswer, explanation: r.data.explanation || '' });
  }
  return { valid, dropped };
}

export interface GenerateResult {
  questions: AiQuestion[];
  dropped: number;
  chunks: number;
  /** Matn AI_MAX_INPUT_CHARS dan uzun edi, oxiri o'qilmadi */
  truncated: boolean;
  /** Hamma bo'lak javob berdi (birortasi xato yoki budjet sabab tushib qolmadi) */
  complete: boolean;
}

/**
 * Mavzu yoki (uzun) matndan savollar: bo'laklarga bo'lib, har bo'lakka savollar sonini taqsimlab, birlashtirib,
 * zod bilan tekshirib, takrorlarni olib tashlab va variantlarni aralashtirib qaytaradi.
 */
export async function generateQuestions(opts: { prompt: string; count?: number; difficulty?: Difficulty } & AiContext): Promise<GenerateResult> {
  const count = Math.min(Math.max(Math.round(opts.count || 10), MIN_QUESTIONS), MAX_QUESTIONS);
  const { text, truncated } = limitInput(opts.prompt);
  const chunks = splitIntoChunks(text);
  const ctx: AiContext = { userId: opts.userId, fileHash: opts.fileHash, inUzbek: opts.inUzbek };
  const per = Math.max(MIN_QUESTIONS > count ? count : 3, Math.ceil(count / chunks.length));
  const collected: unknown[] = [];
  let failures = 0;
  let lastError: any;
  // ketma-ket (Gemini bepul limiti uchun xavfsizroq)
  for (const ch of chunks) {
    if (collected.length >= count * 2) break;
    try {
      collected.push(...(await aiClient.generate(ch, per, opts.difficulty || 'medium', ctx)));
    } catch (e: any) {
      failures++;
      lastError = e;
      if (e instanceof AiBudgetError) break; // qolgan bo'laklarga ham pul yetmaydi, tayyor savollar qaytadi
    }
  }
  if (failures === chunks.length || (!collected.length && lastError instanceof AiBudgetError)) throw lastError || new Error('AI javob bermadi');
  const { valid, dropped } = validateAiItems(collected);
  const questions = valid.slice(0, count).map((q) => shuffleQuestionOptions(q));
  return { questions, dropped: dropped + Math.max(0, valid.length - questions.length), chunks: chunks.length, truncated, complete: failures === 0 };
}
