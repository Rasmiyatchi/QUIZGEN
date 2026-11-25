/**
 * M7 — Test eksporti: txt (HEMIS, qayta import qilinadi), docx (qalin = to'g'ri javob), xlsx.
 * Qo'shimcha kutubxonasiz: OOXML jszip bilan yig'iladi.
 */
import JSZip from 'jszip';

export interface ExportQuestion {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

export type ExportFormat = 'txt' | 'docx' | 'xlsx' | 'json';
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

export async function toDocx(title: string, qs: ExportQuestion[]): Promise<Buffer> {
  const p = (text: string, bold = false) =>
    `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  let body = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${esc(title)}</w:t></w:r></w:p>`;
  qs.forEach((q, i) => {
    body += p(`${i + 1}. ${q.question}`);
    q.options.forEach((o, k) => { body += p(`${L[k]}) ${o}`, k === q.correctAnswer); }); // to'g'ri javob qalin
    body += `<w:p/>`;
  });
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

function colName(i: number): string {
  let s = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

export async function toXlsx(title: string, qs: ExportQuestion[]): Promise<Buffer> {
  const maxOpts = Math.max(2, ...qs.map((q) => q.options.length));
  const header = ['№', 'Savol', ...Array.from({ length: maxOpts }, (_, i) => L[i]), "To'g'ri javob", 'Izoh'];
  const rows: string[][] = [header, ...qs.map((q, i) => [String(i + 1), q.question, ...Array.from({ length: maxOpts }, (_, k) => q.options[k] ?? ''), L[q.correctAnswer] ?? '', q.explanation || ''])];
  const sheetRows = rows
    .map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => `<c r="${colName(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('') + '</row>')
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

export async function exportQuiz(format: ExportFormat, title: string, qs: ExportQuestion[]): Promise<{ body: Buffer | string; contentType: string; ext: string }> {
  switch (format) {
    case 'txt': return { body: toHemisTxt(qs), contentType: 'text/plain; charset=utf-8', ext: 'txt' };
    case 'docx': return { body: await toDocx(title, qs), contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' };
    case 'xlsx': return { body: await toXlsx(title, qs), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
    case 'json': return { body: JSON.stringify({ title, questions: qs }, null, 2), contentType: 'application/json; charset=utf-8', ext: 'json' };
  }
}

/** Content-Disposition uchun xavfsiz fayl nomi (ASCII zaxira + UTF-8). */
export function contentDisposition(title: string, ext: string): string {
  const base = (title || 'test').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'test';
  const ascii = base.replace(/[^\x20-\x7E]/g, '_');
  return `attachment; filename="${ascii}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`;
}
