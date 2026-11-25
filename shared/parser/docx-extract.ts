/**
 * .docx → HEMIS matni (OOXML ni to'g'ridan-to'g'ri o'qiydi; mammoth rang va avtoraqamlashni yo'qotadi).
 *
 * Qo'llab-quvvatlanadi:
 *  - qalin / rangli (to'yingan rang) / belgilangan (highlight) / tagiga chizilgan variant  → to'g'ri javob (`*A) …`)
 *  - Word avtoraqamlashi (1. 2. 3. savollar, a) b) c) variantlar) — numbering.xml bo'yicha matnga aylantiriladi
 *  - jadval: [№ | Savol | A | B | C | D | Javob], yoki bitta katakda savol+variantlar
 * Qoida: agar savolning BARCHA variantlari bir xil ta'kidlangan bo'lsa (masalan hammasi qalin) — bu belgi emas, e'tiborga olinmaydi.
 */
import JSZip from 'jszip';

interface Para {
  text: string;
  emph: boolean;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function isOn(tag: string | undefined): boolean {
  if (tag === undefined) return false;
  const v = /w:val="([^"]*)"/.exec(tag)?.[1];
  return v === undefined || !['0', 'false', 'off', 'none'].includes(v.toLowerCase());
}

function colorEmph(hex: string): boolean {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return false;
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) > 60; // to'yingan rang (qizil, yashil, ko'k…), kulrang/qora/oq emas
}

function runEmph(rPr: string): boolean {
  if (!rPr) return false;
  const b = /<w:b(?:\s[^>]*)?\/?>/.exec(rPr)?.[0];
  if (b && isOn(b)) return true;
  const col = /<w:color\s[^>]*w:val="([0-9A-Fa-f]{6}|auto)"/.exec(rPr)?.[1];
  if (col && colorEmph(col)) return true;
  const hl = /<w:highlight\s[^>]*>/.exec(rPr)?.[0];
  if (hl && isOn(hl)) return true;
  const u = /<w:u\s[^>]*>/.exec(rPr)?.[0];
  if (u && isOn(u)) return true;
  return false;
}

// ---------------- numbering.xml ----------------
type NumFmt = Map<string, Map<number, string>>; // numId -> (ilvl -> fmt)

function parseNumbering(xml: string | null): NumFmt {
  const result: NumFmt = new Map();
  if (!xml) return result;
  const abstract = new Map<string, Map<number, string>>();
  for (const m of xml.matchAll(/<w:abstractNum\s[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const lv = new Map<number, string>();
    for (const l of m[2].matchAll(/<w:lvl\s[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const fmt = /<w:numFmt\s[^>]*w:val="([^"]+)"/.exec(l[2])?.[1] || 'decimal';
      lv.set(Number(l[1]), fmt);
    }
    abstract.set(m[1], lv);
  }
  for (const m of xml.matchAll(/<w:num\s[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const a = /<w:abstractNumId\s[^>]*w:val="(\d+)"/.exec(m[2])?.[1];
    if (a && abstract.has(a)) result.set(m[1], abstract.get(a)!);
  }
  return result;
}

const LATIN_UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CYR_UP = 'АБВГДЕЖЗИКЛМН';

function counterText(fmt: string, n: number): { text: string; kind: 'letter' | 'number' } | null {
  if (fmt === 'upperLetter') return { text: `${LATIN_UP[(n - 1) % 26]})`, kind: 'letter' };
  if (fmt === 'lowerLetter') return { text: `${LATIN_UP[(n - 1) % 26]})`, kind: 'letter' };
  if (fmt === 'russianUpper' || fmt === 'russianLower') return { text: `${CYR_UP[(n - 1) % CYR_UP.length]})`, kind: 'letter' };
  if (fmt === 'decimal' || fmt === 'decimalZero') return { text: `${n}.`, kind: 'number' };
  return null;
}

// ---------------- paragraflar ----------------
function paragraphOf(pXml: string, numbering: NumFmt, counters: Map<string, number[]>): Para {
  let text = '';
  let emphChars = 0;
  let allChars = 0;
  for (const r of pXml.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r[1])?.[1] || '';
    const emph = runEmph(rPr);
    let rt = '';
    for (const t of r[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g)) {
      rt += t[1] !== undefined ? decode(t[1]) : ' ';
    }
    const nonSpace = rt.replace(/\s/g, '').length;
    allChars += nonSpace;
    if (emph) emphChars += nonSpace;
    text += rt;
  }
  text = text.replace(/\s+/g, ' ').trim();

  // Avtoraqamlash
  const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pXml)?.[1];
  if (numPr && text) {
    const numId = /<w:numId\s[^>]*w:val="(\d+)"/.exec(numPr)?.[1];
    const ilvl = Number(/<w:ilvl\s[^>]*w:val="(\d+)"/.exec(numPr)?.[1] || 0);
    const fmt = numId ? numbering.get(numId)?.get(ilvl) : undefined;
    if (numId && fmt) {
      const arr = counters.get(numId) || [];
      arr[ilvl] = (arr[ilvl] || 0) + 1;
      for (let k = ilvl + 1; k < arr.length; k++) arr[k] = 0; // chuqurroq darajalar qayta boshlanadi
      counters.set(numId, arr);
      const c = counterText(fmt, arr[ilvl]);
      if (c) text = `${c.text} ${text}`;
    }
  }
  return { text, emph: allChars > 0 && emphChars / allChars > 0.5 };
}

const OPT = /^[A-JА-ЕЁСa-jабвгдеёс]\s*[.)]\s/;
const ANS = /^[A-JА-ЕЁСa-jабвгдеёс1-6]\s*[.)]?$/;

/** Ketma-ket variant qatorlaridan: faqat BA'ZILARI ta'kidlangan bo'lsa `*` qo'yadi. */
function markOptionGroup(group: Para[]): string[] {
  const emphCount = group.filter((p) => p.emph).length;
  const useMarks = emphCount > 0 && emphCount < group.length;
  return group.map((p) => (useMarks && p.emph ? `*${p.text}` : p.text));
}

function flushParas(paras: Para[], out: string[]) {
  let group: Para[] = [];
  const flushGroup = () => {
    if (group.length) out.push(...markOptionGroup(group));
    group = [];
  };
  for (const p of paras) {
    if (!p.text) { flushGroup(); out.push(''); continue; }
    if (OPT.test(p.text)) group.push(p);
    else { flushGroup(); out.push(p.text); }
  }
  flushGroup();
}

function rowToText(cells: Para[][], out: string[], rowNo: number) {
  const flat = cells.map((c) => ({ text: c.map((p) => p.text).join(' ').trim(), emph: c.length > 0 && c.every((p) => p.emph) }));
  const joined = flat.map((c) => c.text.toLowerCase()).join(' ');
  if (flat.length >= 3 && /\b(savol|вопрос|question)\b/.test(joined) && /\b(javob|ответ|answer|variant|вариант)\b/.test(joined) && !flat.some((c) => OPT.test(c.text))) return; // sarlavha

  // bitta katak: savol+variantlar paragraflar sifatida
  if (flat.filter((c) => c.text).length <= 1) {
    flushParas(cells.flat(), out);
    out.push('');
    return;
  }
  const items = [...flat];
  let num = '';
  if (/^\d{1,4}\s*[.)]?$/.test(items[0].text)) num = items.shift()!.text.replace(/\D/g, '');
  const q = items.shift();
  if (!q || !q.text) return;
  let answer = '';
  if (items.length >= 3 && ANS.test(items[items.length - 1].text)) answer = items.pop()!.text.replace(/[.)\s]/g, '');
  const opts = items.filter((c) => c.text);
  out.push(`${num || rowNo}. ${q.text}`);
  const emphCount = opts.filter((o) => o.emph).length;
  const useMarks = emphCount > 0 && emphCount < opts.length;
  opts.forEach((o, i) => {
    const clean = o.text.replace(/^[A-FА-ЕЁa-fа-её]\s*[.)]\s*/, '');
    out.push(`${useMarks && o.emph ? '*' : ''}${LATIN_UP[i]}) ${clean}`);
  });
  if (answer) out.push(`Javob: ${answer}`);
  out.push('');
}

export interface DocxExtraction {
  text: string;
  tables: number;
  emphasisUsed: boolean;
}

export async function extractDocxText(buffer: Buffer): Promise<DocxExtraction> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error("Bu haqiqiy .docx fayl emas (word/document.xml yo'q)");
  const xml = await docFile.async('string');
  const numbering = parseNumbering(zip.file('word/numbering.xml') ? await zip.file('word/numbering.xml')!.async('string') : null);
  const counters = new Map<string, number[]>();

  const out: string[] = [];
  let tables = 0;
  let emphasisUsed = false;
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const segments = body.split(/(<w:tbl>[\s\S]*?<\/w:tbl>)/);

  for (const seg of segments) {
    if (seg.startsWith('<w:tbl>')) {
      tables++;
      let rowNo = 0;
      for (const tr of seg.matchAll(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g)) {
        const cells: Para[][] = [];
        for (const tc of tr[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)) {
          const ps: Para[] = [];
          for (const p of tc[1].matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) ps.push(paragraphOf(p[1], numbering, counters));
          cells.push(ps);
        }
        rowNo++;
        rowToText(cells, out, rowNo);
      }
      continue;
    }
    const paras: Para[] = [];
    for (const p of seg.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
      const para = paragraphOf(p[1], numbering, counters);
      paras.push(para);
    }
    flushParas(paras, out);
  }
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  emphasisUsed = /^\*[A-FА-Е]\)/m.test(text);
  return { text, tables, emphasisUsed };
}
