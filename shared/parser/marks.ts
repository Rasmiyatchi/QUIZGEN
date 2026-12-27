/** Matnda ko'rinmaydigan narsalar: rasm va formula belgisi, daraja va indeks (v6/F0). */
import type { DraftQuestion, ReviewReason } from '../draft.ts';

export const IMAGE_MARK = '[rasm]';
export const FORMULA_MARK = '[formula]';

/** Savolning o'zida yoki variantlarida matnga o'tmagan narsa bormi */
export function mediaReason(q: Pick<DraftQuestion, 'question' | 'options'>): Extract<ReviewReason, 'image' | 'formula'> | null {
  const text = [q.question, ...q.options].join('\n');
  return text.includes(IMAGE_MARK) ? 'image' : text.includes(FORMULA_MARK) ? 'formula' : null;
}

/** Suzib turgan rasm Word'da abzats boshiga yoziladi: "[rasm] 1. Savol" raqamni yashirmasligi uchun belgi oxiriga o'tadi */
export const imageLast = (text: string) => text.replace(/^(?:\[rasm\]\s*)+(?!\[rasm\])(\S[\s\S]*)$/, `$1 ${IMAGE_MARK}`);

export const withoutMarks = (text: string) => text.replaceAll(IMAGE_MARK, '').replaceAll(FORMULA_MARK, '');

const pairs = (from: string, to: string) => { const glyphs = [...to]; return [...from].map((c, i): [string, string] => [c, glyphs[i]]); };
const SUPERSCRIPT = new Map([
  ...pairs('0123456789+-−–=()', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻⁼⁽⁾'),
  ...pairs('abcdefghijklmnoprstuvwxyz', 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ'),
  ...pairs('ABDEGHIJKLMNOPRTUVW', 'ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ'),
  // O'zi yuqorida turadigan belgilar
  ...pairs('°′″\'*²³¹', '°′″\'*²³¹'),
]);
const SUBSCRIPT = new Map([
  ...pairs('0123456789+-−–=()', '₀₁₂₃₄₅₆₇₈₉₊₋₋₋₌₍₎'),
  ...pairs('aehijklmnoprstuvx', 'ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'),
]);

/** Hammasining Unicode belgisi bo'lsa shu (10⁵), bittasiniki bo'lmasa ham butunicha qavsda: e^(x/2) */
function script(text: string, glyphs: Map<string, string>, sign: string): string {
  const core = text.trim();
  if (!core) return text;
  const out = [...core].map((c) => glyphs.get(c));
  return text.replace(core, () => (out.every(Boolean) ? out.join('') : `${sign}(${core})`));
}
export const superscript = (text: string) => script(text, SUPERSCRIPT, '^');
export const subscript = (text: string) => script(text, SUBSCRIPT, '_');

export type Align = 'sup' | 'sub' | '';
export interface Piece { text: string; align: Align }

/** Abzats boshidagi belgi (#, *, "A)", "1.") daraja qilib qo'yilgan bo'lsa ham belgi bo'lib qoladi */
const LEADING_MARK = /^\s*[#*+]*\s*(?:(?:[A-Ja-jА-ЕЁСа-еёс]|\d{1,4})\s*[.)])?\s*/;
const isMark = (text: string) => /^[\s#*]*$/.test(text) || /[+=]{4,}|\(\+\)/.test(text);

/** Abzats bo'laklaridan bitta matn. Butun abzats daraja qilib qo'yilgan bo'lsa, bu shunchaki bezak. */
export function joinPieces(pieces: Piece[]): string {
  const merged: Piece[] = [];
  for (const p of pieces) {
    const last = merged.at(-1);
    if (last?.align === p.align) last.text += p.text;
    else merged.push({ ...p });
  }
  if (!merged.some((p) => !p.align && p.text.trim())) return merged.map((p) => p.text).join('');
  let out = '';
  for (const { text, align } of merged) {
    if (!align || isMark(text)) { out += text; continue; }
    const mark = out.trim() ? '' : LEADING_MARK.exec(text)![0];
    out += mark + (align === 'sup' ? superscript : subscript)(text.slice(mark.length));
  }
  return out;
}
