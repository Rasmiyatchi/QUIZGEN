/** Word formulasi (OMML, `m:oMath`) → bir qatorli matn: (1)/(2)+x, √(x+1), ∑ᵢ₌₁ⁿ i². Aylantirib bo'lmasa: [formula]. */
import { FORMULA_MARK, subscript, superscript } from './marks.ts';

interface Node { tag: string; val?: string; kids: Node[]; text: string }

export const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function parseXml(xml: string): Node {
  const top: Node = { tag: '', kids: [], text: '' };
  const open = [top];
  for (const [, close, tag, attrs, empty, text] of xml.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const parent = open.at(-1)!;
    if (text !== undefined) { parent.text += decodeXml(text); continue; }
    if (close) { if (open.length > 1) open.pop(); continue; }
    const val = /\sm:val="([^"]*)"/.exec(attrs)?.[1];
    const node: Node = { tag, kids: [], text: '', val: val === undefined ? undefined : decodeXml(val) };
    parent.kids.push(node);
    if (!empty) open.push(node);
  }
  return top;
}

class Unsupported extends Error {}
const fail = (): never => { throw new Unsupported(); };

const child = (n: Node, tag: string) => n.kids.find((k) => k.tag === tag);
const inside = (n: Node) => n.kids.map(textOf).join('');
const part = (n: Node, tag: string) => { const k = child(n, tag); return k ? inside(k).trim() : ''; };
const need = (text: string) => text || fail();
/** Xossa: <m:naryPr><m:chr m:val="∑"/></m:naryPr> */
const prop = (n: Node, name: string) => child(child(n, `${n.tag}Pr`) ?? n, `m:${name}`);
/** Daraja oldidagi qism o'zi murakkab bo'lsa (kasr, ildiz), qavsga olinadi: ((1)/(2))² */
const SIMPLE = new Set(['m:r', 'm:d', 'm:sSub', 'm:acc', 'm:bar']);
function base(n: Node): string {
  const text = part(n, 'm:e');
  return child(n, 'm:e')?.kids.every((k) => SIMPLE.has(k.tag) || k.tag.endsWith('Pr')) ? text : `(${text})`;
}
const tight = (text: string) => text.replace(/\s*([-+−=])\s*/g, '$1');
const sup = (n: Node, tag = 'm:sup') => superscript(tight(part(n, tag)));
const sub = (n: Node, tag = 'm:sub') => subscript(tight(part(n, tag)));
/** Ustidagi belgi faqat bitta harfga qo'yiladi: x̄ */
const over = (n: Node, sign: string) => { const e = part(n, 'm:e'); return [...e].length === 1 ? e + sign : fail(); };
const isOff = (n?: Node) => !n || ['0', 'off', 'false'].includes(n.val ?? '1');

function textOf(n: Node): string {
  switch (n.tag) {
    case 'm:t': case 'w:t': return n.text;
    case 'w:br': case 'w:tab': return ' ';
    case 'm:f': return ['bar', 'lin', 'skw'].includes(prop(n, 'type')?.val ?? 'bar') ? `(${need(part(n, 'm:num'))})/(${need(part(n, 'm:den'))})` : fail();
    case 'm:sSup': return base(n) + sup(n);
    case 'm:sSub': return base(n) + sub(n);
    case 'm:sSubSup': return base(n) + sub(n) + sup(n);
    case 'm:sPre': return ` ${sup(n)}${sub(n)}${part(n, 'm:e')}`;
    case 'm:rad': {
      const e = need(part(n, 'm:e'));
      const degree = isOff(prop(n, 'degHide')) ? part(n, 'm:deg') : '';
      const sign = { '': '√', '2': '√', '3': '∛', '4': '∜' }[degree];
      // Qavssiz "2⁵√(x)" ikkining beshinchi darajasiga o'xshab qolardi
      return sign ? `${sign}(${e})` : `(${superscript(degree)}√(${e}))`;
    }
    case 'm:nary': return `${prop(n, 'chr')?.val ?? '∫'}${isOff(prop(n, 'subHide')) ? sub(n) : ''}${isOff(prop(n, 'supHide')) ? sup(n) : ''} ${part(n, 'm:e')}`;
    case 'm:d': {
      const items = n.kids.filter((k) => k.tag === 'm:e').map((e) => inside(e).trim());
      return (prop(n, 'begChr')?.val ?? '(') + items.join(prop(n, 'sepChr')?.val || '|') + (prop(n, 'endChr')?.val ?? ')');
    }
    case 'm:func': { const e = part(n, 'm:e'); return `${part(n, 'm:fName')}${e.startsWith('(') ? '' : ' '}${e}`; }
    case 'm:limLow': return base(n) + sub(n, 'm:lim');
    case 'm:limUpp': return base(n) + sup(n, 'm:lim');
    case 'm:acc': return over(n, prop(n, 'chr')?.val ?? '\u0302');
    case 'm:bar': return prop(n, 'pos')?.val === 'top' ? over(n, '\u0304') : fail();
    case 'm:oMath': case 'm:r': case 'm:e': case 'm:box': case 'm:borderBox': return inside(n);
    case 'w:del': return '';
    default:
      if (n.tag.endsWith('Pr')) return '';
      return n.tag.startsWith('m:') ? fail() : inside(n); // matritsa, tenglamalar sistemasi va notanish belgilar
  }
}

/** @param inner `<m:oMath>` ning ichi. Bo'sh formula: '' */
export function mathText(inner: string): string {
  try {
    return inside(parseXml(inner))
      .replace(/[\u2061-\u2064\u200b]/g, '') // ko'rinmaydigan ko'paytirish va funksiya belgilari
      .replace(/[\u{1d400}-\u{1d7ff}]/gu, (c) => c.normalize('NFKC')) // 𝑥 → x
      .replace(/\s+/g, ' ').trim();
  } catch (e) {
    if (e instanceof Unsupported || e instanceof RangeError) return ` ${FORMULA_MARK} `; // RangeError: haddan tashqari chuqur formula
    throw e;
  }
}
