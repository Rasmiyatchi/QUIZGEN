/**
 * M7 — Test eksporti: txt (HEMIS, qayta import qilinadi), docx (qalin = to'g'ri javob, rasmlari bilan), xlsx.
 * Qo'shimcha kutubxonasiz: OOXML jszip bilan yig'iladi.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { mediaPath, MEDIA_TYPES } from '../lib/media.ts';
import { hasImages, textBeside, type Img, type WithImages } from '../../shared/media.ts';

export interface ExportQuestion extends WithImages {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

export type ExportFormat = 'txt' | 'docx' | 'xlsx' | 'json';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const EXPORT_FORMATS: ExportFormat[] = ['txt', 'docx', 'xlsx', 'json'];

const L = 'ABCDEFGHIJ';
const esc = (s: string) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // XML da taqiqlangan boshqaruv belgilari
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HEMIS simvolli format: ++++ savol ==== #to'g'ri ==== boshqa */
export function toHemisTxt(qs: ExportQuestion[]): string {
  return qs
    .map((q) => `++++\n${q.question.replace(/\n+/g, ' ')}\n` + q.options.map((o, i) => `====\n${i === q.correctAnswer ? '#' : ''}${o.replace(/\n+/g, ' ')}`).join('\n'))
    .join('\n') + '\n';
}

/** Word o'lchovi: 1 dyuym = 914400, 1 piksel (96 dpi) = 9525. Rasm varaq enidan chiqmaydi, variantniki kichikroq */
const INCH = 914_400;
function drawing({ w, h }: Img, linkId: string, n: number, maxInches: number, alt: string): string {
  const scale = Math.min(1, (maxInches * INCH) / (w * 9525), (7 * INCH) / (h * 9525));
  const size = `cx="${Math.max(1, Math.round(w * 9525 * scale))}" cy="${Math.max(1, Math.round(h * 9525 * scale))}"`;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${n}" name="Rasm ${n}" descr="${alt}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Rasm ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${linkId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function docxZip(title: string, qs: ExportQuestion[]): JSZip {
  const links = new Map<string, string>();
  let drawn = 0;
  // Rasm matn bilan bitta abzatsda: fayl qayta yuklansa, o'sha savol yoki variantga tushadi
  const p = (label: string, text: string, images: Img[] = [], alt = 'Savol rasmi', bold = false, maxInches = 6) => {
    const present = images.filter((im) => mediaPath(im.file));
    const pictures = present.map((im) => {
      if (!links.has(im.file)) links.set(im.file, `rId${links.size + 1}`);
      return drawing(im, links.get(im.file)!, ++drawn, maxInches, alt);
    });
    // Savolning rasmi matn ostida, variantniki harfi yonida
    if (pictures.length && alt === 'Savol rasmi') pictures.unshift('<w:r><w:br/></w:r>');
    return `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(`${label} ${present.length === images.length ? textBeside(text, images) : text}`)}</w:t></w:r>${pictures.join('')}</w:p>`;
  };
  let body = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${esc(title)}</w:t></w:r></w:p>`;
  qs.forEach((q, i) => {
    body += p(`${i + 1}.`, q.question, q.images);
    q.options.forEach((o, k) => { body += p(`${L[k]})`, o, q.optionImages?.[k], `${L[k]} variant rasmi`, k === q.correctAnswer, 3); }); // to'g'ri javob qalin
    body += `<w:p/>`;
  });
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + [...new Set([...links.keys()].map((file) => file.split('.')[1]))].map((ext) => `<Default Extension="${ext}" ContentType="${MEDIA_TYPES[ext]}"/>`).join('')
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  if (links.size) {
    zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[...links].map(([file, id]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file}"/>`).join('')}</Relationships>`);
    // Rasm o'z navbati kelganda o'qiladi va qayta siqilmaydi (u allaqachon siqilgan)
    for (const file of links.keys()) zip.file(`word/media/${file}`, Readable.from(once(file)), { compression: 'STORE', binary: true });
  }
  return zip;
}
async function* once(file: string) { yield await fs.promises.readFile(mediaPath(file)!); }

export const toDocx = async (title: string, qs: ExportQuestion[]): Promise<Buffer> =>
  Buffer.from(await docxZip(title, qs).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

function colName(i: number): string {
  let s = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

export function toXlsx(title: string, qs: ExportQuestion[]): Promise<Buffer> {
  const maxOpts = Math.max(2, ...qs.map((q) => q.options.length));
  const header = ['№', 'Savol', ...Array.from({ length: maxOpts }, (_, i) => L[i]), "To'g'ri javob", 'Izoh'];
  const rows: string[][] = [header, ...qs.map((q, i) => [String(i + 1), q.question, ...Array.from({ length: maxOpts }, (_, k) => q.options[k] ?? ''), L[q.correctAnswer] ?? '', q.explanation || ''])];
  return sheetXlsx(title, rows);
}

/** Bitta varaqli Excel fayl. Birinchi qator sarlavha (qalin). Son son bo'lib yoziladi, matn esa matn: "=" bilan boshlangan ism formulaga aylanmaydi */
export async function sheetXlsx(title: string, rows: (string | number)[][]): Promise<Buffer> {
  const cell = (v: string | number, ref: string, head: boolean) => (typeof v === 'number'
    ? `<c r="${ref}"><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"${head ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
  const sheetRows = rows
    .map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => cell(v, `${colName(ci)}${ri + 1}`, ri === 0)).join('') + '</row>')
    .join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(title.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 28) || 'Test')}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>');
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

export async function exportQuiz(format: ExportFormat, title: string, qs: ExportQuestion[]): Promise<{ body: Buffer | string | Readable; contentType: string; ext: string }> {
  switch (format) {
    case 'txt': return { body: toHemisTxt(qs), contentType: 'text/plain; charset=utf-8', ext: 'txt' };
    case 'docx': return {
      body: qs.some(hasImages) ? new Readable().wrap(docxZip(title, qs).generateNodeStream({ type: 'nodebuffer', compression: 'DEFLATE' })) : await toDocx(title, qs),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx',
    };
    case 'xlsx': return { body: await toXlsx(title, qs), contentType: XLSX_TYPE, ext: 'xlsx' };
    case 'json': return { body: JSON.stringify({ title, questions: qs.map(({ images: _i, optionImages: _o, ...q }) => q) }, null, 2), contentType: 'application/json; charset=utf-8', ext: 'json' };
  }
}

export const fileBase = (title: string) => (title || 'test').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'test';

/** Content-Disposition uchun xavfsiz fayl nomi (ASCII zaxira + UTF-8). */
export function contentDisposition(title: string, ext: string): string {
  const base = fileBase(title);
  const ascii = base.replace(/[^\x20-\x7E]/g, '_');
  return `attachment; filename="${ascii}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`;
}
