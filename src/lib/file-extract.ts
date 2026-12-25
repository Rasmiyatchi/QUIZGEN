/**
 * Fayldan matn ajratish — CPU'ni band qiladigan qism (pdf-parse, mammoth, OOXML).
 * Faqat worker thread ichida chaqiriladi (`extract.worker.ts`); asosiy oqim `file-parse.ts` orqali murojaat qiladi.
 * Magic-bytes tekshiruvi asosiy oqimda (arzon) bajariladi.
 */
import { createRequire } from 'module';
import { extractDocxText } from '../../shared/parser/docx-extract.ts';
import { parseHemisQuizWithReport, preprocessHtmlDocx } from '../../shared/parser/hemis-parser.ts';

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

export async function extractTextByKind(buffer: Buffer, kind: FileKind): Promise<string> {
  let text = '';
  if (kind === 'pdf') {
    try {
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
    // Avval OOXML (rang/qalin/jadval/avtoraqamlash), bo'lmasa mammoth zaxirasi
    try {
      const x = await extractDocxText(buffer);
      if (x.text.length >= 20 && parseHemisQuizWithReport(x.text).isHemis) text = x.text;
    } catch (e: any) {
      if (/haqiqiy \.docx/.test(e.message)) throw e;
    }
    if (!text) {
      const mammoth = require('mammoth');
      try {
        const htmlRes = await mammoth.convertToHtml({ buffer });
        if (htmlRes.value && htmlRes.value.length > 50) text = preprocessHtmlDocx(htmlRes.value);
      } catch {
        /* quyidagi raw zaxira */
      }
      if (!text || text.length < 20) {
        const rawRes = await mammoth.extractRawText({ buffer });
        text = rawRes.value || '';
      }
    }
  } else {
    text = decodeText(buffer);
  }
  return text.trim();
}
