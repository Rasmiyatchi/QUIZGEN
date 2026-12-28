/**
 * v6/F7.2 — Kutilmagan xatolar adminga boradi.
 *
 *  - Bir xil xatolar bitta guruh: qayerda chiqqani, turi va koddagi joyi bir xil. Bitta guruh bir soatda ko'pi bilan bir marta yoziladi,
 *    bir daqiqada ko'pi bilan bitta xabar ketadi.
 *  - Xabarga xatoning MATNI qo'shilmaydi: unda odam yozgan gap, fayl nomi, manzil yoki kalit bo'lishi mumkin. Faqat turi, kodi va joyi yoziladi.
 *    To'liq matn serverning o'z jurnalida, xabardagi belgi bilan topiladi.
 *  - Ro'yxat bazada emas, kichik faylda: baza ochilmay qolsa ham, server yiqilib qayta yonsa ham xabar yo'qolmaydi.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { escapeHtml } from './security.ts';
import { momentText } from '../../shared/tashkent.ts';

const HOUR_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const KEEP_MS = 24 * HOUR_MS;
/** Bundan ko'p har xil xato chiqsa, qolganlari bitta guruhga yig'iladi */
const MAX_KINDS = 50;
const IN_MESSAGE = 8;

interface Entry {
  id: string;
  where: string;
  what: string;
  at: string;
  /** Oxirgi xabardan keyin necha marta chiqqan */
  count: number;
  lastAt: number;
  notifiedAt: number;
}

/** Kodda yozilgan nommi: bo'sh joysiz, qisqa. Boshqa narsa xabarga tushmaydi */
const word = (v: unknown) => (/^[\w.$-]{1,48}$/.test(String(v ?? '')) ? String(v) : '');

/** Xato turi va kodi. `message` ga umuman qaralmaydi */
function kindOf(err: any): string {
  const name = word(err?.name) && err.name !== 'Error' ? err.name : word(err?.constructor?.name).replace(/^_/, '');
  const parts = [name || typeof err, word(err?.code ?? err?.error_code ?? err?.status), word(err?.method)];
  // SQLite kodining o'zgarmas izohi ("database is locked"), so'rov matni emas
  if (err?.code === 'ERR_SQLITE_ERROR' && /^[a-z0-9 ,()'-]{1,60}$/i.test(err.errstr ?? '')) parts.push(err.errstr);
  return parts.filter(Boolean).join(', ');
}

/** Bizning koddagi birinchi qator. Xato matni stack boshida turadi va u tashlab o'tiladi */
function frameOf(err: any): { fn: string; file: string; line: number } | null {
  const stack = String(err?.stack ?? '');
  const message = String(err?.message ?? '');
  const start = stack.indexOf(message);
  if (start < 0) return null;
  for (const row of stack.slice(start + message.length).split('\n')) {
    const m = /^\s+at (?:async )?(?:(.+?) \()?(file:\/\/.+?|.+?):(\d+):\d+\)?$/.exec(row);
    if (!m || /node_modules|^node:|^<|^eval/.test(m[2])) continue;
    try {
      return { fn: word(m[1]?.replace(/^Object\.|^new /, '')), file: m[2].startsWith('file:') ? fileURLToPath(m[2]) : m[2], line: Number(m[3]) };
    } catch { /* o'qib bo'lmaydigan manzil */ }
  }
  return null;
}

/** Serverda hamma kod bitta faylda (dist/server.js). esbuild har bo'lak ustiga uning asl fayli nomini yozib qo'yadi */
export function sourceOf(file: string, line: number): string {
  if (/[\\/]dist[\\/][\w.-]+\.js$/.test(file)) {
    try {
      const rows = fs.readFileSync(file, 'utf8').split('\n');
      for (let i = Math.min(line, rows.length) - 1; i >= 0; i--) {
        const m = /^\/\/ ((?:src|shared|scripts)\/[\w./-]+|server\.ts)\r?$/.exec(rows[i]);
        if (m) return m[1];
      }
    } catch { /* fayl almashgan bo'lsa, quyida nomi yoziladi */ }
  }
  const near = path.relative(process.cwd(), file);
  return `${near && !near.startsWith('..') && !path.isAbsolute(near) ? near.replace(/\\/g, '/') : path.basename(file)}:${line}`;
}

function messageOf(due: Entry[]): string {
  const list = [...due].sort((a, b) => b.count - a.count);
  const blocks = list.slice(0, IN_MESSAGE).map((e) => [
    `<b>${escapeHtml(e.where)}</b>`,
    escapeHtml(e.what),
    ...(e.at ? [`Joyi: ${escapeHtml(e.at)}`] : []),
    `${e.count} marta, oxirgisi ${momentText(e.lastAt)}. Belgisi: <code>${e.id}</code>`,
  ].join('\n'));
  if (list.length > IN_MESSAGE) blocks.push(`Yana ${list.length - IN_MESSAGE} xil xato. Hammasi server jurnalida.`);
  return [
    list.length === 1 ? '<b>Serverda kutilmagan xato</b>' : `<b>Serverda ${list.length} xil kutilmagan xato</b>`,
    ...blocks,
    'Takrorlansa, bir soatdan keyin yana yozamiz. Nima qilish kerak: docs/RUNBOOK.md, "Xato haqida xabar".',
  ].join('\n\n');
}

export function createErrorReports(opts: { file: string; send: (text: string) => Promise<boolean>; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const entries = new Map<string, Entry>();
  let busy = false;
  let retryAt = 0;

  try {
    for (const e of JSON.parse(fs.readFileSync(opts.file, 'utf8')) as Entry[]) entries.set(e.id, e);
  } catch { /* hali xato bo'lmagan yoki fayl chala: ro'yxat bo'sh boshlanadi */ }

  function save(): void {
    try {
      fs.writeFileSync(`${opts.file}.tmp`, JSON.stringify([...entries.values()]));
      fs.renameSync(`${opts.file}.tmp`, opts.file);
    } catch (e: any) {
      console.warn('[Xato] ro\'yxat yozilmadi:', e?.message || e);
    }
  }

  return {
    add(id: string, where: string, err: unknown): void {
      let e = entries.get(id);
      if (!e) {
        if (entries.size >= MAX_KINDS) {
          id = 'boshqa';
          e = entries.get(id);
        }
        if (!e) {
          const frame = id === 'boshqa' ? null : frameOf(err);
          e = {
            id, count: 0, lastAt: 0, notifiedAt: 0,
            where: id === 'boshqa' ? 'Boshqa xatolar' : where,
            what: id === 'boshqa' ? `${MAX_KINDS} xildan oshgani shu yerda` : kindOf(err),
            at: frame ? [frame.fn, sourceOf(frame.file, frame.line)].filter(Boolean).join(', ') : '',
          };
          entries.set(id, e);
        }
      }
      e.count++;
      e.lastAt = now();
      // Diskka faqat birinchisi yoziladi: xato sekundiga yuz marta chiqsa ham server sekinlashmaydi
      if (e.count === 1) save();
    },

    /** Vaqti kelgan xatolarni bitta xabar qilib yuboradi. Qaytaradi: nechta guruh yuborilgani */
    async flush(): Promise<number> {
      const t = now();
      if (busy || t < retryAt) return 0;
      for (const [id, e] of entries) if (!e.count && t - e.notifiedAt > KEEP_MS) entries.delete(id);
      const due = [...entries.values()].filter((e) => e.count && t - e.notifiedAt >= HOUR_MS);
      if (!due.length) return 0;
      busy = true;
      try {
        const text = messageOf(due);
        const before = due.map((e) => ({ e, count: e.count, notifiedAt: e.notifiedAt }));
        // Avval belgilanadi: yuborish payti server yiqilsa, xuddi shu xabar har yonishda qayta ketavermaydi
        for (const e of due) { e.count = 0; e.notifiedAt = t; }
        save();
        if (await opts.send(text).catch(() => false)) return due.length;
        for (const b of before) { b.e.count += b.count; b.e.notifiedAt = b.notifiedAt; }
        retryAt = t + RETRY_MS;
        save();
        return 0;
      } finally {
        busy = false;
      }
    },
  };
}

let active: ReturnType<typeof createErrorReports> | null = null;

/** Faqat productionda chaqiriladi. Ungacha xatolar jurnalga yoziladi, xabar ketmaydi */
export function startErrorReports(opts: Parameters<typeof createErrorReports>[0]): void {
  active = createErrorReports(opts);
}
export const flushErrors = async (): Promise<number> => (active ? active.flush() : 0);

/** `where` kodda yozilgan doimiy matn: unga manzil, ID yoki odam yozgan gap qo'shilmaydi */
export function reportError(where: string, err: unknown): void {
  const e = err as any;
  const frame = frameOf(e);
  const id = crypto.createHash('sha1').update([where, kindOf(e), frame?.fn, frame?.file, frame?.line].join('|')).digest('hex').slice(0, 6);
  console.error(`[Xato ${id}] ${where}:`, e?.stack || e);
  active?.add(id, where, err);
}

/** grammY xatolari. Kundalik rad javoblari (bot bloklangan, tugma eskirgan, tarmoq uzilgan) serverning xatosi emas: jurnalda qoladi, adminga yozilmaydi */
const ROUTINE = /query is too old|not modified|message to (?:edit|delete|be replied|copy)|message can't be|chat not found|not enough rights|have no rights|PEER_ID_INVALID/i;
export function reportTelegramError(where: string, err: any): void {
  const routine = err?.name === 'HttpError' || (err?.name === 'GrammyError' && (err.error_code !== 400 || ROUTINE.test(err.description)));
  if (routine) console.warn(`[${where}]`, err.message);
  else reportError(where, err);
}

/** "GET /api/quizzes/:id": manzilning andozasi. Undagi haqiqiy ID va qidiruv matni yozilmaydi */
export function routeOf(req: Request): string {
  const pattern = req.route?.path;
  if (typeof pattern !== 'string') return `${req.method} so'rovini qabul qilish`;
  const own = pattern.split('/').filter(Boolean);
  const all = req.originalUrl.split('?')[0].split('/').filter(Boolean);
  const mount = all.slice(0, Math.max(0, all.length - own.length));
  const where = `/${[...mount, ...own].join('/')}`;
  return /^[\w/:.-]{1,100}$/.test(where) ? `${req.method} ${where}` : `${req.method} ${pattern}`;
}

/** Kutilmagan xato: jurnalga va adminga xabar, odamga 500. `error` berilmasa, javob matni avvalgidek xatoning o'zi */
export function serverError(res: Response, err: any, error: string = err?.message): void {
  reportError(routeOf(res.req), err);
  res.status(500).json({ error });
}
