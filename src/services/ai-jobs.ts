/**
 * M5 — AI fon vazifalari. So'rov darhol qaytadi (job id), generatsiya fonda ishlaydi, natija bazada.
 * Kvota navbatga qo'yilganda ATOMIK sarflanadi; vazifa muvaffaqiyatsiz bo'lsa yoki server qayta ishga tushsa — qaytariladi.
 */
import crypto from 'crypto';
import { getDatabase } from '../lib/db.ts';
import { getEffectiveEntitlements, consumeAiQuota, refundAiQuota } from '../lib/entitlements.ts';
import { isAiEnabled, AI_DISABLED_MESSAGE } from '../lib/settings.ts';
import { reportTelegramError } from '../lib/error-report.ts';
import { generateQuestions, truncatedMessage, type AiQuestion } from './ai-generator.ts';
import { AI_BUDGET_MESSAGE, AI_FAILED_MESSAGE, isAiBudgetExhausted, type Difficulty } from './ai.service.ts';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface AiJob {
  id: string;
  user_id: string;
  status: JobStatus;
  count: number;
  source: 'web' | 'bot';
  chat_id?: string | null;
  questions?: AiQuestion[];
  dropped?: number;
  /** Matn uzun bo'lib, oxiri o'qilmagan bo'lsa: talabaga ko'rsatiladigan gap */
  notice?: string;
  error?: string | null;
  created_at: number;
}

const MAX_CONCURRENT = 2;
const MAX_ACTIVE_PER_USER = 2;
let running = 0;
const waiting: string[] = [];
type Hook = (job: AiJob) => void | Promise<void>;
const hooks: Hook[] = [];

/** Vazifa tugaganda (done/failed) chaqiriladi — bot natijani chatga yuboradi. */
export function onAiJobFinished(fn: Hook) {
  hooks.push(fn);
}

function rowToJob(r: any): AiJob {
  let result: any = null;
  try { result = r.result ? JSON.parse(r.result) : null; } catch {}
  return {
    id: r.id, user_id: r.user_id, status: r.status, count: r.count, source: r.source, chat_id: r.chat_id,
    questions: result?.questions, dropped: result?.dropped, notice: result?.truncated ? truncatedMessage() : undefined, error: r.error, created_at: r.created_at,
  };
}

/** Faqat egasi o'qiy oladi (boshqasiniki — null). */
export function getAiJob(id: string, userId: string): AiJob | null {
  const r = getDatabase().prepare('SELECT * FROM ai_jobs WHERE id = ?').get(id) as any;
  if (!r || r.user_id !== userId) return null;
  return rowToJob(r);
}

const NO_QUESTIONS_MESSAGE = 'AI dan yaroqli savol olinmadi.';
const RESTART_MESSAGE = 'Server qayta ishga tushdi';

/** Odamga ko'rsatiladigan xato. Asl matn (`error`: Gemini javobi, kalit xatosi) bazada va logda qoladi. */
export function publicJobError(job: Pick<AiJob, 'status' | 'error'>): string | undefined {
  if (job.status !== 'failed') return undefined;
  if (job.error === NO_QUESTIONS_MESSAGE) return "AI bu matndan savol tuza olmadi. Mavzuni aniqroq yozing yoki boshqa matn yuboring.";
  if (job.error === AI_BUDGET_MESSAGE) return AI_BUDGET_MESSAGE;
  if (job.error === RESTART_MESSAGE) return "Server qayta ishga tushdi. So'rovni qayta yuboring.";
  return AI_FAILED_MESSAGE;
}

export type EnqueueResult =
  | { ok: true; job: AiJob }
  | { ok: false; code: 'AI_DISABLED' | 'AI_BUDGET' | 'QUOTA_EXCEEDED' | 'TOO_MANY_JOBS' | 'BAD_REQUEST'; message: string };

export function enqueueAiJob(opts: {
  userId: string;
  prompt: string;
  count?: number;
  difficulty?: Difficulty;
  source?: 'web' | 'bot';
  chatId?: string | number;
}): EnqueueResult {
  const prompt = (opts.prompt || '').trim();
  if (prompt.length < 3) return { ok: false, code: 'BAD_REQUEST', message: 'Mavzu yoki matn juda qisqa.' };
  if (!isAiEnabled()) return { ok: false, code: 'AI_DISABLED', message: AI_DISABLED_MESSAGE };
  const db = getDatabase();
  const active = (db.prepare("SELECT COUNT(*) AS c FROM ai_jobs WHERE user_id = ? AND status IN ('queued','running')").get(opts.userId) as any).c;
  if (active >= MAX_ACTIVE_PER_USER) return { ok: false, code: 'TOO_MANY_JOBS', message: 'Avvalgi AI vazifalaringiz tugashini kuting.' };

  if (isAiBudgetExhausted()) return { ok: false, code: 'AI_BUDGET', message: AI_BUDGET_MESSAGE };

  const limit = getEffectiveEntitlements(opts.userId).entitlements.ai_daily_limit;
  const day = consumeAiQuota(opts.userId, limit);
  if (!day) return { ok: false, code: 'QUOTA_EXCEEDED', message: `Bugungi AI limitingiz (${limit} ta) tugadi. Tarifni oshiring yoki HEMIS fayldan foydalaning.` };

  const id = crypto.randomUUID();
  const now = Date.now();
  db.prepare(`
    INSERT INTO ai_jobs (id, user_id, status, prompt, count, difficulty, source, chat_id, quota_day, created_at, updated_at)
    VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, opts.userId, prompt.slice(0, 120_000), opts.count || 10, opts.difficulty || 'medium', opts.source || 'web', opts.chatId != null ? String(opts.chatId) : null, day, now, now);

  waiting.push(id);
  setImmediate(pump);
  return { ok: true, job: rowToJob(db.prepare('SELECT * FROM ai_jobs WHERE id = ?').get(id)) };
}

function pump() {
  while (running < MAX_CONCURRENT && waiting.length) {
    const id = waiting.shift()!;
    running++;
    run(id).finally(() => { running--; setImmediate(pump); });
  }
}

function refundOnce(job: any) {
  const db = getDatabase();
  const r = db.prepare('UPDATE ai_jobs SET refunded = 1 WHERE id = ? AND refunded = 0').run(job.id);
  if (Number(r.changes) === 1 && job.quota_day) refundAiQuota(job.user_id, job.quota_day);
}

async function run(id: string) {
  const db = getDatabase();
  const job = db.prepare('SELECT * FROM ai_jobs WHERE id = ?').get(id) as any;
  if (!job || job.status !== 'queued') return;
  db.prepare("UPDATE ai_jobs SET status = 'running', updated_at = ? WHERE id = ?").run(Date.now(), id);
  try {
    const r = await generateQuestions({ prompt: job.prompt, count: job.count, difficulty: job.difficulty, userId: job.user_id });
    if (!r.questions.length) throw new Error(NO_QUESTIONS_MESSAGE);
    db.prepare("UPDATE ai_jobs SET status = 'done', result = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify({ questions: r.questions, dropped: r.dropped, chunks: r.chunks, truncated: r.truncated }), Date.now(), id);
  } catch (e: any) {
    refundOnce(job);
    console.error(`[AI job ${id}]`, e?.message || e);
    db.prepare("UPDATE ai_jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(String(e?.message || e).slice(0, 500), Date.now(), id);
  }
  const final = rowToJob(db.prepare('SELECT * FROM ai_jobs WHERE id = ?').get(id));
  for (const h of hooks) {
    try { await h(final); } catch (e: any) { reportTelegramError('AI testini odamga yetkazish', e); }
  }
}

/** Server qayta ishga tushganda: yarim qolgan vazifalar bekor qilinadi, kvota qaytariladi. */
export function recoverAiJobs(): number {
  const db = getDatabase();
  const stuck = db.prepare("SELECT * FROM ai_jobs WHERE status IN ('queued','running')").all() as any[];
  for (const j of stuck) {
    refundOnce(j);
    db.prepare("UPDATE ai_jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(RESTART_MESSAGE, Date.now(), j.id);
  }
  return stuck.length;
}
