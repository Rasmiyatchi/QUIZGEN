/**
 * .docx → HEMIS matni (OOXML ni to'g'ridan-to'g'ri o'qiydi; mammoth rang va avtoraqamlashni yo'qotadi).
 *
 * Qo'llab-quvvatlanadi:
 *  - qalin / rangli (to'yingan rang) / belgilangan (highlight) / tagiga chizilgan variant  → to'g'ri javob (`*A) …`)
 *  - Word avtoraqamlashi (1. 2. 3. savollar, a) b) c) variantlar) — numbering.xml bo'yicha matnga aylantiriladi
 *  - jadval: [№ | Savol | A | B | C | D | Javob], yoki bitta katakda savol+variantlar
 *  - daraja va indeks: 10⁵, H₂O (marks.ts); formula: bir qatorli matn (omml.ts), aylantirib bo'lmasa [formula]
 *  - rasm va chizilgan shakl o'rnida [rasm] qoladi; matnli ramkaning matni o'zi turgan abzatsdan keyin keladi
 *  - `withImages`: rasm o'rnida raqami turadi ([rasm:0]), rasmning o'zini `readImage` beradi. Chizilgan shakl, diagramma va
 *    tashqi havoladagi rasm raqamsiz qoladi
 * Qoida: agar savolning BARCHA variantlari bir xil ta'kidlangan bo'lsa (masalan hammasi qalin) — bu belgi emas, e'tiborga olinmaydi.
 */
import JSZip from 'jszip';
import { FORMULA_MARK, IMAGE_MARK, imageLast, imageRef, joinMarks, joinPieces, withoutMarks, type Piece } from './marks.ts';
import { decodeXml, mathText } from './omml.ts';

interface Para {
  text: string;
  emph: boolean;
}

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

// ---------------- rasm, shakl, matnli ramka ----------------
const OBJECT_TAG = /<(\/?)(?:mc:AlternateContent|w:drawing|w:pict|w:object)(?:\s[^>]*)?>/g;
const HAS_OBJECT = /<w:(?:drawing|pict|object)[\s>]/;

export interface DocxImage {
  /** Arxivdagi joyi: word/media/image1.png */
  path: string;
  /** Word'da qirqilgan, burilgan yoki ustiga shakl chizilgan: faylning ichidagi asl rasm hujjatda ko'ringanidan boshqacha */
  altered: boolean;
}
/** links: hujjatdagi rId -> arxivdagi joyi */
interface Pictures { links: Map<string, string>; found: DocxImage[] }

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

function parseLinks(xml: string | null): Map<string, string> {
  const links = new Map<string, string>();
  for (const [tag] of (xml || '').matchAll(/<Relationship\s[^>]*>/g)) {
    const id = attr(tag, 'Id');
    const target = attr(tag, 'Target');
    if (!id || !target || attr(tag, 'TargetMode') === 'External') continue;
    const parts = target.startsWith('/') ? [] : ['word'];
    for (const p of decodeXml(target).split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    links.set(id, parts.join('/'));
  }
  return links;
}

/** Chetidan 3 foizdan ko'p qirqilgan (qiymatlar foizning mingdan birida). Kichigi hech narsani yashirmaydi */
const isCropped = (xml: string) => [...xml.matchAll(/<a:srcRect\s([^>]*)>/g)].some(([, a]) => [...a.matchAll(/"(-?\d+)"/g)].some(([, v]) => Number(v) >= 3000))
  || /<v:imagedata\s[^>]*\scrop(?:top|left|right|bottom)=/.test(xml);
/** 45 darajadan ko'p burilgan yoki ko'zguga aylantirilgan (daraja × 60000) */
const isTurned = (xml: string) => [...xml.matchAll(/<a:xfrm\s([^>]*)>/g)].some(([, a]) => {
  const degrees = Math.abs(Number(/rot="(-?\d+)"/.exec(a)?.[1] || 0)) / 60_000 % 360;
  return (degrees > 45 && degrees < 315) || /flip[HV]="(?:1|true)"/.test(a);
});

/** Bitta chizmadagi rasmlar. Guruhda bir nechta bo'lishi mumkin */
function pictureMarks(xml: string, pictures?: Pictures): string {
  const ids = pictures ? [...xml.matchAll(/<a:blip\s[^>]*?r:embed="([^"]+)"|<v:imagedata\s[^>]*?r:id="([^"]+)"/g)].map((m) => m[1] ?? m[2]) : [];
  if (!ids.length) return '<q:rasm/>';
  const altered = isCropped(xml) || isTurned(xml) || /<wps:wsp[\s>]|<v:(?:line|rect|oval|roundrect|polyline)[\s>]/.test(xml);
  return ids.map((id) => {
    const path = pictures!.links.get(id);
    if (!path) return '<q:rasm/>';
    let n = pictures!.found.findIndex((x) => x.path === path && x.altered === altered);
    if (n < 0) n = pictures!.found.push({ path, altered }) - 1;
    return `<q:rasm n="${n}"/>`;
  }).join('');
}

/** Rasm o'rniga <q:rasm/>, MathType formulasi o'rniga <q:formula/>. Matnli ramkaning abzatslari `boxes` ga ko'chadi. */
function objectMark(block: string, boxes: string[], pictures?: Pictures): string {
  if (!HAS_OBJECT.test(block)) return block;
  // Word shaklni ikki marta yozadi: yangi ko'rinishda va eski dasturlar uchun (Fallback)
  const fresh = block.split('<mc:Fallback')[0];
  const own = HAS_OBJECT.test(fresh) ? fresh : block;
  const box = /<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g;
  const written = [...own.matchAll(box)].map((m) => m[1]).join('');
  if (/<w:t[\s>]/.test(written)) {
    boxes.push(markObjects(written, pictures));
    const outside = own.replace(box, '');
    const picture = /<pic:pic[\s>]|<v:imagedata[\s>]/.test(outside);
    return `${picture ? pictureMarks(outside, pictures) : ''}<q:box n="${boxes.length - 1}"/>`;
  }
  if (/\so:hr="t"/.test(own)) return ''; // ajratuvchi chiziq
  return /ProgID="(?:Equation|MathType)/i.test(own) ? '<q:formula/>' : pictureMarks(own, pictures);
}

function markObjects(xml: string, pictures?: Pictures): string {
  if (!HAS_OBJECT.test(xml)) return xml;
  const boxes: string[] = [];
  let out = '';
  let from = 0;
  let start = 0;
  let depth = 0;
  for (const m of xml.matchAll(OBJECT_TAG)) {
    if (m[0].endsWith('/>')) continue;
    if (!m[1]) { if (depth++ === 0) start = m.index; continue; }
    if (depth === 0 || --depth > 0) continue;
    const end = m.index + m[0].length;
    out += xml.slice(from, start) + objectMark(xml.slice(start, end), boxes, pictures);
    from = end;
  }
  out += xml.slice(from);
  // Ramka savol abzatsining ichida yoziladi. O'z joyida qolsa abzatsni bo'lib yuborardi va savol matni yo'qolardi
  return boxes.length
    ? out.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (para) => para + [...para.matchAll(/<q:box n="(\d+)"\/>/g)].map((m) => boxes[Number(m[1])]).join(''))
    : out;
}

// ---------------- paragraflar ----------------
/** "Symbol" shrifti: harflar F020–F0FE kodlarida, matnda ko'rinmaydi. 0x20 dan boshlab, bo'sh joy: belgisi yo'q */
const SYMBOL = [...(
  " !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼" + ' '.repeat(33) +
  " ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…|—↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑"
)];
const symbol = (code: number) => SYMBOL[(code & 0xff) - 0x20]?.trim() || '';

const RUN = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>|<m:oMath(?:\s[^>]*)?>([\s\S]*?)<\/m:oMath>/g;
const RUN_PART = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<m:oMath(?:\s[^>]*)?>([\s\S]*?)<\/m:oMath>|<w:sym\s([^>]*)>|<(w:tab|w:br|w:noBreakHyphen|q:rasm|q:formula)(?:\sn="(\d+)")?\s*\/>|<w:instrText(?:\s[^>]*)?>\s*EQ\s/g;
const MARK: Record<string, string> = { 'w:tab': ' ', 'w:br': ' ', 'w:noBreakHyphen': '-', 'q:rasm': ` ${IMAGE_MARK} `, 'q:formula': ` ${FORMULA_MARK} ` };
const RUN_PROPS = /<w:rPr>([\s\S]*?)<\/w:rPr>/;

function paragraphOf(pXml: string, numbering: NumFmt, counters: Map<string, number[]>): Para {
  const pieces: Piece[] = [];
  let emphChars = 0;
  let allChars = 0;
  const count = (text: string, rPr: string) => {
    const n = text.replace(/\s/g, '').length;
    allChars += n;
    if (runEmph(rPr)) emphChars += n;
  };
  const addMath = (inner: string) => {
    for (const r of inner.matchAll(/<m:r(?:\s[^>]*)?>([\s\S]*?)<\/m:r>/g)) {
      count([...r[1].matchAll(/<m:t(?:\s[^>]*)?>([\s\S]*?)<\/m:t>/g)].map((t) => t[1]).join(''), RUN_PROPS.exec(r[1])?.[1] || '');
    }
    pieces.push({ text: mathText(inner), align: '' });
  };
  let afterMath = false;
  for (const r of pXml.matchAll(RUN)) {
    if (r[2] !== undefined) {
      if (afterMath) pieces.push({ text: ' ', align: '' }); // yonma-yon ikki formula qo'shilib ketmasin
      addMath(r[2]);
      afterMath = true;
      continue;
    }
    afterMath = false;
    const rPr = RUN_PROPS.exec(r[1])?.[1] || '';
    const position = /<w:vertAlign\s[^>]*w:val="(super|sub)script"/.exec(rPr)?.[1];
    const align = position === 'super' ? 'sup' : position === 'sub' ? 'sub' : '';
    const greek = /<w:rFonts\s[^>]*"Symbol"/.test(rPr);
    for (const [, text, math, sym, mark, number] of r[1].matchAll(RUN_PART)) {
      if (math !== undefined) { addMath(math); continue; }
      if (number !== undefined) { pieces.push({ text: ` ${imageRef(Number(number))} `, align: '' }); continue; }
      if (text === undefined && sym === undefined) { pieces.push({ text: mark ? MARK[mark] : MARK['q:formula'], align: '' }); continue; }
      const out = text === undefined ? (/w:font="Symbol"/.test(sym) ? symbol(parseInt(/w:char="([0-9a-f]+)"/i.exec(sym)?.[1] || '0', 16)) : '')
        : greek ? decodeXml(text).replace(/[\uf020-\uf0fe]/g, (c) => symbol(c.charCodeAt(0)) || c) : decodeXml(text);
      count(out, rPr);
      pieces.push({ text: out, align });
    }
  }
  let text = joinMarks(imageLast(joinPieces(pieces).replace(/\s+/g, ' ').trim()));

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
  const filled = flat.filter((c) => c.text);
  const written = filled.filter((c) => withoutMarks(c.text).trim());
  const pictures = filled.length - written.length;
  if (filled.length <= 1 || !written.length) {
    flushParas(cells.flat(), out);
    out.push('');
    return;
  }
  // yonidagi katakda faqat rasm: u shu qatordagi savolga tegishli
  if (written.length === 1 && pictures && (pictures === 1 || cells.flat().some((p) => OPT.test(p.text)))) {
    const own = cells[flat.indexOf(written[0])];
    const first = own.findIndex((p) => p.text);
    const marks = filled.filter((c) => c !== written[0]).map((c) => c.text);
    flushParas(own.map((p, i) => (i === first ? { ...p, text: [p.text, ...new Set(marks)].join(' ') } : p)), out);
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
  /** Matndagi [rasm:N] uchun N-rasm. `withImages` berilmasa bo'sh */
  images: DocxImage[];
  /** Rasmning o'zi. `maxBytes` dan katta yoki arxivda yo'q bo'lsa null */
  readImage: (path: string, maxBytes: number) => Promise<Buffer | null>;
}

/** Siqilgan hajmiga ishonmaydi: chegaradan oshgan zahoti ochishni to'xtatadi (kichik arxivdan gigabayt chiqishi mumkin) */
function readCapped(file: JSZip.JSZipObject | null, maxBytes: number): Promise<Buffer | null> {
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    // internalStream hujjatda bor, turlarda yo'q: https://stuk.github.io/jszip/documentation/api_zipobject/internal_stream.html
    const stream = (file as any).internalStream('uint8array');
    stream.on('data', (chunk: Uint8Array) => {
      size += chunk.length;
      if (size <= maxBytes) return void chunks.push(chunk);
      stream.pause();
      resolve(null);
    }).on('error', reject).on('end', () => resolve(Buffer.concat(chunks))).resume();
  });
}

export async function extractDocxText(buffer: Buffer, withImages = false): Promise<DocxExtraction> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error("Bu haqiqiy .docx fayl emas (word/document.xml yo'q)");
  const pictures: Pictures | undefined = withImages ? { links: parseLinks(await zip.file('word/_rels/document.xml.rels')?.async('string') ?? null), found: [] } : undefined;
  const xml = markObjects(await docFile.async('string'), pictures);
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
  return { text, tables, emphasisUsed, images: pictures?.found ?? [], readImage: (path, maxBytes) => readCapped(zip.file(path), maxBytes) };
}

/** mammoth formulani tashlab yuboradi: zaxira yo'lidan oldin formulalar oddiy matnga aylantiriladi. */
export async function inlineMath(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml?.includes('<m:oMath')) return buffer;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  zip.file('word/document.xml', xml
    .replace(/<m:oMathParaPr>[\s\S]*?<\/m:oMathParaPr>|<\/?m:oMathPara(?:\s[^>]*)?>/g, '')
    .replace(/<m:oMath(?:\s[^>]*)?>([\s\S]*?)<\/m:oMath>/g, (_, inner) => `<w:r><w:t xml:space="preserve">${esc(mathText(inner))}</w:t></w:r>`));
  return zip.generateAsync({ type: 'nodebuffer' });
}
