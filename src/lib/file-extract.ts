/**
 * Fayldan matn ajratish — CPU'ni band qiladigan qism (pdf-parse, mammoth, OOXML).
 * Faqat worker thread ichida chaqiriladi (`extract.worker.ts`); asosiy oqim `file-parse.ts` orqali murojaat qiladi.
 * Magic-bytes tekshiruvi asosiy oqimda (arzon) bajariladi.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'module';
import { extractDocxText, inlineMath, type DocxExtraction } from '../../shared/parser/docx-extract.ts';
import { parseHemisQuizWithReport, preprocessHtmlDocx, type ParseReport } from '../../shared/parser/hemis-parser.ts';
import { IMAGE_MARK, IMAGE_REF, withoutMarks } from '../../shared/parser/marks.ts';
import { imageInfo } from './image-info.ts';
import type { StagedImage } from './media.ts';

const require = createRequire(import.meta.url);

export type FileKind = 'pdf' | 'docx' | 'txt';

/** UTF-8, "Unicode" (UTF-16) yoki, buzilgan bo'lsa, Windows-1251 (HEMIS .txt fayllari ko'pincha kirillcha cp1251). */
export function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  let t = buf.toString('utf8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  const bad = (t.match(/�/g) || []).length;
  if (bad > 0 && bad / Math.max(1, t.length) > 0.002) {
    try { return new TextDecoder('windows-1251').decode(buf); } catch { /* ignore */ }
  }
  return t;
}

export function detectFileKind(fileName: string, mimeType?: string): FileKind | null {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (ext === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (ext === 'txt' || mimeType === 'text/plain') return 'txt';
  return null;
}

/**
 * pdf-parse sahifani chizish uchun C++ modul (@napi-rs/canvas) ni ham yuklaydi, matn o'qishga u kerak emas.
 * Bu modul yuklangan worker to'xtatilsa, butun jarayon yiqilishi mumkin (Windows'da 0xC0000005), shuning uchun o'rniga bo'sh sinflar qo'yiladi.
 */
function skipCanvas() {
  try {
    const id = require.resolve('@napi-rs/canvas');
    require.cache[id] ??= { id, filename: id, loaded: true, exports: { DOMMatrix: class {}, ImageData: class {}, Path2D: class {} } } as any;
  } catch { /* o'rnatilmagan: yuklanmaydi ham */ }
}

/** Rasmlar qayerga yoziladi va ko'pi bilan qancha. Berilmasa, rasm o'qilmaydi va o'rnida [rasm] qoladi */
export interface ImageOptions { dir: string; room: number; maxCount: number; maxBytes: number }
/** Olinmagan rasmlar soni. outside: savollardan tashqarida, unread: juda katta yoki brauzer ko'rsatmaydigan turda */
export interface SkippedImages { outside: number; unread: number; tooMany: number; full: number }
export interface ExtractedImages {
  /** Matndagi [rasm:N] uchun N-rasm. altered: Word'da ko'ringanidan boshqacha (qirqilgan, burilgan, ustiga chizilgan) */
  images: ((StagedImage & { altered: boolean }) | null)[];
  skipped: SkippedImages;
}
export interface FileContent { text: string; found?: ExtractedImages }

/** Savollarda turgan rasmlarni bittalab diskka yozadi: 200 ta rasm ham xotirada birga turmaydi */
async function stageImages(doc: DocxExtraction, report: ParseReport, o: ImageOptions): Promise<ExtractedImages> {
  const used = new Set<number>();
  for (const q of report.questions) for (const [, n] of [q.question, ...q.options].join('\n').matchAll(IMAGE_REF)) used.add(Number(n));
  const skipped: SkippedImages = { outside: 0, unread: 0, tooMany: 0, full: 0 };
  const staged = new Map<string, StagedImage>();
  let room = o.room;
  const images: ExtractedImages['images'] = [];
  for (const [n, { path: source, altered }] of doc.images.entries()) {
    images.push(null);
    if (!used.has(n)) { skipped.outside++; continue; }
    const data = await doc.readImage(source, o.maxBytes).catch(() => null); // arxivning shu bo'lagi buzilgan
    const info = data && imageInfo(data);
    if (!data || !info) { skipped.unread++; continue; }
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    let image = staged.get(sha256);
    if (!image) {
      if (staged.size >= o.maxCount) { skipped.tooMany++; continue; }
      if (data.length > room) { skipped.full++; continue; }
      const temp = crypto.randomUUID();
      try {
        fs.mkdirSync(o.dir, { recursive: true });
        fs.writeFileSync(path.join(o.dir, temp), data);
      } catch (e: any) {
        // Disk to'lgan bo'lsa ham savollarning matni o'qiladi
        console.warn('[Rasm] yozilmadi:', e?.message || e);
        skipped.full++;
        room = 0;
        continue;
      }
      room -= data.length;
      image = { temp, sha256, ...info, bytes: data.length };
      staged.set(sha256, image);
    }
    images[n] = { ...image, altered };
  }
  return { images, skipped };
}

/** Fayl matni, `withImages` berilsa HEMIS shablonidagi Word faylning savollarida turgan rasmlari bilan. */
export async function extractFile(buffer: Buffer, kind: FileKind, withImages?: ImageOptions): Promise<FileContent> {
  if (kind !== 'docx' || !withImages) return { text: await extractTextByKind(buffer, kind) };
  const hemis = await readHemisDocx(buffer, true);
  if (!hemis) return { text: readable(await mammothText(buffer)) };
  const found = await stageImages(hemis.doc, hemis.report, withImages);
  return { text: readable(hemis.doc.text.replace(IMAGE_REF, (ref, n) => (found.images[n] ? ref : IMAGE_MARK))), found };
}

/** Faqat rasmdan iborat faylda o'qiydigan matn yo'q */
const readable = (text: string) => (withoutMarks(text).trim() ? text.trim() : '');

/** O'zimizning o'qish (rang, qalin, jadval, avtoraqamlash). HEMIS shabloni topilmasa null */
async function readHemisDocx(buffer: Buffer, withImages = false): Promise<{ doc: DocxExtraction; report: ParseReport } | null> {
  try {
    const doc = await extractDocxText(buffer, withImages);
    const report = doc.text.length >= 20 ? parseHemisQuizWithReport(doc.text) : null;
    return report?.isHemis ? { doc, report } : null;
  } catch (e: any) {
    if (/haqiqiy \.docx/.test(e.message)) throw e;
    return null;
  }
}

/** Zaxira o'qish: shabloni yo'q yoki g'ayrioddiy tuzilgan Word fayl */
async function mammothText(buffer: Buffer): Promise<string> {
  const mammoth = require('mammoth');
  const withMath = await inlineMath(buffer);
  // Rasmning o'zi kerak emas: aks holda har biri base64 matn bo'lib xotiraga tushadi
  const convertImage = mammoth.images.imgElement(async () => ({ src: '' }));
  let text = '';
  try {
    const htmlRes = await mammoth.convertToHtml({ buffer: withMath }, { convertImage });
    if (htmlRes.value && htmlRes.value.length > 50) text = preprocessHtmlDocx(htmlRes.value);
  } catch {
    /* quyidagi raw zaxira */
  }
  return text && text.length >= 20 ? text : (await mammoth.extractRawText({ buffer: withMath })).value || '';
}

export async function extractTextByKind(buffer: Buffer, kind: FileKind): Promise<string> {
  let text = '';
  if (kind === 'pdf') {
    try {
      skipCanvas();
      const pdfParseModule = require('pdf-parse');
      if (typeof pdfParseModule === 'function') {
        const data = await pdfParseModule(buffer);
        text = data.text || '';
      } else if (pdfParseModule.PDFParse) {
        const parser = new pdfParseModule.PDFParse({ data: buffer });
        try {
          const data = await parser.getText();
          text = data.text || '';
        } finally {
          await parser.destroy?.().catch?.(() => {});
        }
      }
    } catch (pdfErr: any) {
      throw new Error(`PDF faylini tahlil qilishda xatolik: ${pdfErr.message}`);
    }
  } else if (kind === 'docx') {
    text = (await readHemisDocx(buffer))?.doc.text ?? await mammothText(buffer);
  } else {
    text = decodeText(buffer);
  }
  return readable(text);
}

/** PDF'da rasm bormi. Rasm obyektining sarlavhasi siqilmaydi, shuning uchun sahifani chizmasdan ham ko'rinadi. */
export const pdfHasImages = (buffer: Buffer) => /\/Subtype\s*\/Image\b/.test(buffer.toString('latin1'));
