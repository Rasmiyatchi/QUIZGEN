/**
 * v5/F2.6 — Fayl keshi. Kalit: faylning SHA-256 xeshi va o'qish qoidalari versiyasi.
 *
 * Bir xil faylni ikkinchi talaba yuklasa, u qayta o'qilmaydi (AI'ga ham qayta to'lanmaydi): savollar unga nusxalanadi.
 * Keshda faqat faylning o'zidan chiqqan natija turadi. Kim yuklagani, fayl nomi va egasining keyingi tuzatishlari
 * bu yerga yozilmaydi, "keshdan olindi" degan belgi ham odamga ko'rsatilmaydi.
 *
 * Kesh faqat tezlik va tejash uchun: uning xatosi (baza band, disk to'la) faylni o'qishga xalaqit bermaydi.
 */
import crypto from 'node:crypto';
import { getDatabase } from './db.ts';
import { inTransaction } from './entitlements.ts';
import { DAY_MS } from '../../shared/tashkent.ts';
import { PARSER_VERSION, type ParseReport } from './hemis-parser.ts';
import { AI_PROMPT_VERSION } from '../services/ai.service.ts';
import type { SkippedImages } from './file-extract.ts';
import { mergeDraft, type DraftQuestion, type ReviewDraft } from '../../shared/draft.ts';

type Kind = 'hemis' | 'ai';
const VERSION: Record<Kind, string> = { hemis: `p${PARSER_VERSION}`, ai: `p${PARSER_VERSION}-a${AI_PROMPT_VERSION}` };

/**
 * Bitta natija va jami kesh chegarasi (disk 20 GB, zaxira nusxalar ham shu bazadan). To'lsa yangi fayl keshlanmaydi,
 * `unusedDays` kun ishlatilmagan yozuvlar esa o'chiriladi (v6/F7.4).
 */
export const CACHE_LIMITS = { itemBytes: 512 * 1024, totalBytes: 200 * 1024 * 1024, unusedDays: 60 };

export interface CachedDraft {
  questions: DraftQuestion[]; review: ReviewDraft[]; report: ParseReport;
  /** Olinmagan rasmlar: keyingi odamga ham shu aytiladi */
  skipped?: SkippedImages;
  /** Fayl rasmlari olinmasdan o'qilgan: rasm kerak bo'lsa, qaytadan o'qiladi */
  withoutImages?: boolean;
}
export interface CachedAi { questions: DraftQuestion[]; truncated: boolean }

export const fileHash = (buffer: Buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

function read<T>(hash: string, kind: Kind): T | null {
  try {
    const db = getDatabase();
    const row = db.prepare('SELECT result FROM file_cache WHERE file_hash = ? AND kind = ? AND version = ?').get(hash, kind, VERSION[kind]) as any;
    if (!row) return null;
    const value = JSON.parse(row.result) as T;
    db.prepare('UPDATE file_cache SET hits = hits + 1, last_used_at = ? WHERE file_hash = ? AND kind = ? AND version = ?').run(Date.now(), hash, kind, VERSION[kind]);
    return value;
  } catch (e: any) {
    console.warn('[Kesh] o\'qilmadi:', e?.message || e);
    return null;
  }
}

function write(hash: string, kind: Kind, value: unknown): void {
  try {
    const result = JSON.stringify(value);
    const bytes = Buffer.byteLength(result);
    if (bytes > CACHE_LIMITS.itemBytes || cacheStats().bytes + bytes > CACHE_LIMITS.totalBytes) return;
    const now = Date.now();
    getDatabase().prepare(`
      INSERT OR REPLACE INTO file_cache (file_hash, kind, version, bytes, hits, created_at, last_used_at, result) VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `).run(hash, kind, VERSION[kind], bytes, now, now, result);
  } catch (e: any) {
    console.warn('[Kesh] yozilmadi:', e?.message || e);
  }
}

export function getCachedDraft(hash: string): CachedDraft | null {
  const c = read<CachedDraft>(hash, 'hemis');
  return c && { ...c, report: { ...c.report, questions: mergeDraft(c.questions, c.review).map((q) => ({ ...q, needsReview: Boolean(q.needsReview) })) } };
}

export function saveCachedDraft(hash: string, d: CachedDraft): void {
  write(hash, 'hemis', { questions: d.questions, review: d.review, report: { ...d.report, questions: [] }, skipped: d.skipped, withoutImages: d.withoutImages });
}

export const getCachedAi = (hash: string) => read<CachedAi>(hash, 'ai');
export const saveCachedAi = (hash: string, r: CachedAi) => write(hash, 'ai', { questions: r.questions, truncated: r.truncated });

export function cacheStats(): { files: number; bytes: number } {
  return getDatabase().prepare('SELECT COUNT(*) AS files, COALESCE(SUM(bytes), 0) AS bytes FROM file_cache').get() as any;
}

/**
 * Kesh to'lganda eskirgan yozuvlarni o'chiradi. To'lmagan bo'lsa hech narsaga tegmaydi.
 * Testlar va savollar o'z jadvallarida turadi: kesh o'chsa, o'sha fayl keyingi safar qaytadan o'qiladi, xolos.
 */
export async function sweepCache(now = Date.now(), batch = 10): Promise<{ files: number; bytes: number }> {
  const gone = { files: 0, bytes: 0 };
  if (cacheStats().bytes + CACHE_LIMITS.itemBytes <= CACHE_LIMITS.totalBytes) return gone;
  const old = getDatabase().prepare('SELECT rowid AS id, bytes FROM file_cache WHERE last_used_at < ?').all(now - CACHE_LIMITS.unusedDays * DAY_MS) as { id: number; bytes: number }[];
  const del = getDatabase().prepare('DELETE FROM file_cache WHERE rowid = ? AND last_used_at < ?');
  for (let i = 0; i < old.length; i += batch) {
    // Bo'laklar orasida server boshqa so'rovlarga javob beradi
    if (i) await new Promise((r) => setImmediate(r));
    inTransaction(() => {
      for (const row of old.slice(i, i + batch)) {
        if (!Number(del.run(row.id, now - CACHE_LIMITS.unusedDays * DAY_MS).changes)) continue;
        gone.files++;
        gone.bytes += row.bytes;
      }
    });
  }
  return gone;
}
