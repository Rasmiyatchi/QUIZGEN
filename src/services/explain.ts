/**
 * v6/F3.3 — AI izohi. Standart holatda o'chiq, admin yoqadi.
 *
 *  - Bir marta yoziladi, hammaga ishlatiladi: bir xil savol (matni, variantlari va belgilangan javobi bir xil) boshqa testda
 *    yoki boshqa odamda qayta so'ralmaydi. Tayyor izoh limitdan yechilmaydi.
 *  - Faqat talaba izohi va fayl izohi yo'q savolda, faqat odam bosganda. Rasmli savol so'ralmaydi: model rasmni ko'rmaydi.
 *  - Model fayldagi javobga qo'shilmasa, buni aytamiz. Javobni AI o'zgartirmaydi.
 */
import crypto from 'node:crypto';
import { getDatabase, type QuestionRecord } from '../lib/db.ts';
import { consumeAiQuota, getEffectiveEntitlements, minimumPlanFor, PRICING_PLANS, refundAiQuota } from '../lib/entitlements.ts';
import { hasNote } from '../lib/notes.ts';
import { isExplainEnabled } from '../lib/settings.ts';
import { hasImages } from '../../shared/media.ts';
import { cleanNote, hasLink } from '../../shared/notes.ts';
import { AI_BUDGET_MESSAGE, AiBudgetError, aiClient, isAiBudgetExhausted } from './ai.service.ts';

/** Ko'rsatma o'zgarsa oshiriladi: eski izohlar qayta yoziladi */
const VERSION = 1;
const MAX_TEXT = 900;

interface Row { text: string; /** agree | unsure | other:<saralangan variantlardagi o'rni> */ verdict: string }

const same = (s: string) => s.normalize('NFC').replace(/[ʻʼ‘’`´]/g, "'").replace(/\s+/g, ' ').trim();
/** Variantlar saralanadi: aralashgan nusxada ham savol o'sha savol */
function contentOf(q: QuestionRecord) {
  const question = same(q.question);
  const options = q.options.map(same).sort();
  const marked = options.indexOf(same(q.options[q.correctAnswer] ?? ''));
  const hash = crypto.createHash('sha256').update(JSON.stringify([VERSION, question, options, marked])).digest('hex');
  return { question, options, marked, hash };
}

const cached = (hash: string) => getDatabase().prepare('SELECT text, verdict FROM explanations WHERE content_hash = ?').get(hash) as Row | undefined;

/** Hozir yozilayotgan izohlar: bir savolni ikki kishi birdan bossa ham bitta chaqiruv ketadi */
const writing = new Map<string, Promise<Row>>();

async function write({ question, options, marked, hash }: ReturnType<typeof contentOf>, userId: string): Promise<Row> {
  const r = await aiClient.explain({ question, options, marked }, { userId });
  const text = cleanNote(typeof r.explanation === 'string' ? r.explanation : '');
  // Savol matniga yashirilgan buyruq reklama yozdirib yuborishi mumkin
  if (text.length < 20 || text.length > MAX_TEXT || hasLink(text)) throw new Error('AI izohi yaroqsiz');
  const at = Number.isInteger(r.answer) ? (r.answer as number) - 1 : -1;
  const row: Row = { text, verdict: at === marked ? 'agree' : options[at] === undefined ? 'unsure' : `other:${at}` };
  getDatabase().prepare('INSERT OR REPLACE INTO explanations (content_hash, text, verdict, model, created_at) VALUES (?, ?, ?, ?, ?)').run(hash, row.text, row.verdict, r.model, Date.now());
  return row;
}

export const EXPLAIN_OFF = "AI izoh hozir o'chirilgan.";
const EXPLAIN_FAILED = "AI izoh yoza olmadi. Birozdan keyin qayta bosing.";

export interface Explanation {
  text: string;
  /** Model qo'shilmagan bo'lsa, u to'g'ri deb bilgan variantning matni */
  suggested?: string;
  /** Model aniq javob bera olmagan */
  unsure?: true;
}
export type ExplainResult =
  | { ok: true; explanation: Explanation }
  | { ok: false; status: number; code: 'AI_DISABLED' | 'HAS_NOTE' | 'NO_TEXT' | 'AI_BUDGET' | 'AI_FAILED' | 'FEATURE_LOCKED' | 'QUOTA_EXCEEDED'; message: string; extra?: object };

/** Bu savolga AI izohi taklif qilinadimi (tugma ko'rinadimi) */
export const canExplain = (q: QuestionRecord): boolean => isExplainEnabled() && !q.explanation && !hasImages(q) && !hasNote(String(q.id));

/** Ruxsat (openQuestion) chaqiruvchida tekshirilgan bo'lishi shart. */
export async function explainQuestion(userId: string, q: QuestionRecord): Promise<ExplainResult> {
  const no = (status: number, code: Extract<ExplainResult, { ok: false }>['code'], message: string, extra?: object): ExplainResult => ({ ok: false, status, code, message, extra });
  if (!isExplainEnabled()) return no(503, 'AI_DISABLED', EXPLAIN_OFF);
  if (hasImages(q)) return no(409, 'NO_TEXT', "Rasmli savolga AI izoh yozilmaydi.");
  if (q.explanation || hasNote(String(q.id))) return no(409, 'HAS_NOTE', 'Bu savolda tayyor izoh bor. Sahifani yangilang.');

  const content = contentOf(q);
  const give = (row: Row): ExplainResult => {
    const other = /^other:(\d+)$/.exec(row.verdict);
    const suggested = other ? q.options.find((o) => same(o) === content.options[Number(other[1])]) : undefined;
    return { ok: true, explanation: { text: row.text, ...(suggested !== undefined && { suggested }), ...(row.verdict === 'unsure' && { unsure: true as const }) } };
  };
  const ready = cached(content.hash);
  if (ready) return give(ready);

  let job = writing.get(content.hash);
  let refund = () => {};
  try {
    if (!job) {
      if (isAiBudgetExhausted()) return no(503, 'AI_BUDGET', AI_BUDGET_MESSAGE);
      const { plan, entitlements } = getEffectiveEntitlements(userId);
      const limit = entitlements.ai_explain_daily;
      const day = consumeAiQuota(userId, limit, 'ai_explain');
      if (!day) {
        const need = minimumPlanFor('ai_explain_daily');
        return limit > 0
          ? no(402, 'QUOTA_EXCEEDED', `Bugungi AI izoh limitingiz (${limit} ta) tugadi. Ertaga yangilanadi.`, { feature: 'ai_explain', limit, currentPlan: plan, paywall: true })
          : no(402, 'FEATURE_LOCKED', `AI izoh ${PRICING_PLANS[need]?.name || need} tarifidan boshlab ochiladi.`, { feature: 'ai_explain', requiredPlan: need, currentPlan: plan, paywall: true });
      }
      refund = () => refundAiQuota(userId, day, 'ai_explain');
      job = write(content, userId).finally(() => writing.delete(content.hash));
      writing.set(content.hash, job);
    }
    return give(await job);
  } catch (e: any) {
    refund();
    if (e instanceof AiBudgetError) return no(503, 'AI_BUDGET', AI_BUDGET_MESSAGE);
    console.warn('[AI izoh]', e?.message || e);
    return no(502, 'AI_FAILED', EXPLAIN_FAILED);
  }
}
