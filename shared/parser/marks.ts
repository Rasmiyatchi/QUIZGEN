/** Matnda ko'rinmaydigan narsalar: rasm va formula belgisi, daraja va indeks (v6/F0). */
import type { DraftQuestion, ReviewReason } from '../draft.ts';
import { IMAGE_MARK } from '../media.ts';

export { IMAGE_MARK };
export const FORMULA_MARK = '[formula]';

/**
 * Fayldan olingan rasm matnda raqami bilan turadi: [rasm:0]. Savollar ajratilgach u rasmning o'ziga almashadi.
 * Olib bo'lmagan rasm raqamsiz [rasm] bo'lib qoladi: bunday savolni egasi tekshiradi.
 */
export const IMAGE_REF = /\[rasm:(\d+)\]/g;
export const imageRef = (n: number) => `[rasm:${n}]`;
/** Yonma-yon turgan bir xil belgi bitta bo'ladi */
export const joinMarks = (text: string) => text.replace(/(\[(?:rasm(?::\d+)?|formula)\])(?: \1)+/g, '$1');

/** Savolning o'zida yoki variantlarida matnga o'tmagan narsa bormi */
export function mediaReason(q: Pick<DraftQuestion, 'question' | 'options'>): Extract<ReviewReason, 'image' | 'formula'> | null {
  const text = [q.question, ...q.options].join('\n');
  return text.includes(IMAGE_MARK) ? 'image' : text.includes(FORMULA_MARK) ? 'formula' : null;
}

/** Suzib turgan rasm Word'da abzats boshiga yoziladi: "[rasm] 1. Savol" raqamni yashirmasligi uchun belgi oxiriga o'tadi */
export const imageLast = (text: string) =>
  text.replace(/^((?:\[rasm(?::\d+)?\]\s*)+)(?!\[rasm[\]:])(\S[\s\S]*)$/, (_, marks: string, rest: string) => `${rest} ${[...new Set(marks.trim().split(/\s+/))].join(' ')}`);

export const withoutMarks = (text: string) => text.replaceAll(IMAGE_MARK, '').replace(IMAGE_REF, '').replaceAll(FORMULA_MARK, '');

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
