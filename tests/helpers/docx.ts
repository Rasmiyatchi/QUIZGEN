/** Test uchun minimal .docx yasovchi (OOXML): qalin/rang/tagiga chizish, avtoraqamlash, jadval. */
import JSZip from 'jszip';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface RunStyle { bold?: boolean; color?: string; underline?: boolean; highlight?: string }
export interface ParaOpts extends RunStyle { numId?: number; ilvl?: number }

export function run(text: string, st: RunStyle = {}): string {
  const rpr =
    (st.bold ? '<w:b/>' : '') +
    (st.color ? `<w:color w:val="${st.color}"/>` : '') +
    (st.highlight ? `<w:highlight w:val="${st.highlight}"/>` : '') +
    (st.underline ? '<w:u w:val="single"/>' : '');
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

export function p(text: string, o: ParaOpts = {}): string {
  const num = o.numId ? `<w:pPr><w:numPr><w:ilvl w:val="${o.ilvl ?? 0}"/><w:numId w:val="${o.numId}"/></w:numPr></w:pPr>` : '';
  return `<w:p>${num}${run(text, o)}</w:p>`;
}

export function pRuns(runs: string[]): string {
  return `<w:p>${runs.join('')}</w:p>`;
}

export function table(rows: (string | { text: string; bold?: boolean; color?: string })[][]): string {
  const tr = rows
    .map((cells) => `<w:tr>${cells.map((c) => {
      const o = typeof c === 'string' ? { text: c } : c;
      return `<w:tc>${p(o.text, o as RunStyle)}</w:tc>`;
    }).join('')}</w:tr>`)
    .join('');
  return `<w:tbl>${tr}</w:tbl>`;
}

/** numbering.xml: 1 = ilvl0 decimal, ilvl1 lowerLetter */
export const NUMBERING = `<?xml version="1.0" encoding="UTF-8"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

export async function buildDocx(bodyXml: string, withNumbering = false): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`);
  if (withNumbering) zip.file('word/numbering.xml', NUMBERING);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}
