/**
 * F0.7 — Fayl parse'i worker thread'da, cheklangan navbat bilan.
 * Asosiy oqim faqat magic-bytes tekshiradi; pdf-parse/mammoth worker ichida ishlaydi va event loop bloklanmaydi.
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { env } from './env.ts';
import { WorkerPool, PoolBusyError, PoolTimeoutError, PoolCrashError } from './worker-pool.ts';
import { detectFileKind, type FileContent, type FileKind, type ImageOptions } from './file-extract.ts';
import { checkFileMagicBytes } from './security.ts';
import { reportError } from './error-report.ts';

/** HTTP javobiga aylantiriladigan, foydalanuvchiga ko'rsatiladigan xato. */
export class FileParseError extends Error {
  constructor(message: string, public status: number, public code: string) {
    super(message);
  }
}

export const PARSE_BUSY_MESSAGE = "Server hozir boshqa fayllarni qayta ishlamoqda. Bir daqiqadan so'ng qayta urinib ko'ring.";
export const PARSE_TIMEOUT_MESSAGE = "Faylni qayta ishlash juda uzoq davom etdi. Faylni kichikroq qismlarga bo'lib yuboring.";
export const PARSE_FAILED_MESSAGE = "Faylni o'qib bo'lmadi. Fayl buzilgan yoki parol bilan yopilgan bo'lishi mumkin. Uni Word'da qayta saqlab yuboring.";
export const PARSE_CRASH_MESSAGE = "Fayl juda katta yoki murakkab, uni o'qib bo'lmadi. Kichikroq fayl yuboring.";

/**
 * Worker skriptini aniqlaydi: esbuild bundle (dist/server.js) yonida `extract.worker.js`,
 * dev/test (tsx) da esa manba `.ts` fayli + tsx loader.
 */
function workerScript(): { script: URL; execArgv?: string[] } {
  const here = import.meta.url;
  if (here.endsWith('.ts')) {
    return { script: new URL('./extract.worker.ts', here), execArgv: ['--import', 'tsx'] };
  }
  return { script: pathToFileURL(path.join(path.dirname(fileURLToPath(here)), 'extract.worker.js')) };
}

let pool: WorkerPool | null = null;

function getPool(): WorkerPool {
  if (!pool) {
    pool = new WorkerPool({
      ...workerScript(),
      size: env.PARSE_CONCURRENCY,
      maxQueue: env.PARSE_QUEUE_MAX,
      timeoutMs: env.PARSE_TIMEOUT_MS,
      idleMs: 60_000,
      // Worker xotirasi chegaralangan: katta PDF butun jarayonni (1 GB RAM) yiqitmasin
      resourceLimits: { maxOldGenerationSizeMb: 192 },
    });
  }
  return pool;
}

export function parsePoolStats() {
  return pool ? pool.stats() : { busy: 0, queued: 0, workers: 0 };
}

export async function closeParsePool(): Promise<void> {
  const p = pool;
  pool = null;
  if (p) await p.close();
}

/** Fayl turi va magic-bytes. Mos kelmasa FileParseError. */
export function assertReadableFile(buffer: Buffer, fileName: string, mimeType?: string): FileKind {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (!checkFileMagicBytes(buffer, ext)) {
    throw new FileParseError('Fayl turi mos kelmaydi yoki buzilgan. Faqat haqiqiy .docx, .pdf, .txt fayllar qabul qilinadi.', 400, 'BAD_FILE');
  }
  const kind = detectFileKind(fileName, mimeType);
  if (!kind) {
    throw new FileParseError("Qo'llab-quvvatlanmaydigan fayl formati. Word (.docx), PDF (.pdf) yoki Matn (.txt) yuboring.", 400, 'BAD_FILE');
  }
  return kind;
}

/** Fayl turini va magic-bytes'ni tekshiradi, matnni worker'da ajratadi. */
export const extractTextFromFile = async (buffer: Buffer, fileName: string, mimeType?: string): Promise<string> =>
  (await extractFileContent(buffer, fileName, mimeType)).text;

/** Matn va, `images` berilsa, savollarda turgan rasmlar (`images.dir` ga yozilgan). */
export async function extractFileContent(buffer: Buffer, fileName: string, mimeType?: string, images?: ImageOptions): Promise<FileContent> {
  const kind = assertReadableFile(buffer, fileName, mimeType);
  // Nusxa: multer/grammY buferi umumiy ArrayBuffer'ning bo'lagi bo'lishi mumkin — faqat o'zimiznikini uzatamiz
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  try {
    return await getPool().run<FileContent>({ buffer: copy, kind, images }, [copy.buffer]);
  } catch (e: any) {
    if (e instanceof PoolBusyError) throw new FileParseError(PARSE_BUSY_MESSAGE, 429, 'PARSE_BUSY');
    if (e instanceof PoolTimeoutError) throw new FileParseError(PARSE_TIMEOUT_MESSAGE, 422, 'PARSE_TIMEOUT');
    if (e instanceof PoolCrashError) {
      reportError("Fayl o'qiydigan jarayon yiqildi", e);
      throw new FileParseError(PARSE_CRASH_MESSAGE, 422, 'PARSE_FAILED');
    }
    // Kutubxona xatosining matni (pdf-parse, mammoth) foydalanuvchiga chiqmaydi, faqat logga
    console.warn(`[File parse] ${kind}:`, e?.message || e);
    throw new FileParseError(PARSE_FAILED_MESSAGE, 400, 'PARSE_FAILED');
  }
}
