/**
 * Rasmning turi va o'lchami, faqat baytlaridan: fayl nomiga ham, brauzer aytgan turga ham ishonilmaydi.
 * PNG, JPEG, GIF va WebP taniladi, qolgani (SVG, EMF, WMF, BMP) null. SVG ichida skript bo'lishi mumkin, EMF va WMF'ni brauzer chizmaydi.
 */
export interface ImageInfo { ext: 'png' | 'jpg' | 'gif' | 'webp'; w: number; h: number }

/** Bir necha kilobaytlik rasm ochilganda telefon xotirasini to'ldirmasin */
const MAX_SIDE = 10_000;
const MAX_PIXELS = 40_000_000;

export function imageInfo(b: Buffer): ImageInfo | null {
  let info: ImageInfo | null = null;
  try {
    info = png(b) ?? jpeg(b) ?? gif(b) ?? webp(b);
  } catch { /* fayl o'rtasidan uzilgan */ }
  return info && info.w > 0 && info.h > 0 && Math.max(info.w, info.h) <= MAX_SIDE && info.w * info.h <= MAX_PIXELS ? info : null;
}

const ascii = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to);

const png = (b: Buffer): ImageInfo | null =>
  (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n' && ascii(b, 12, 16) === 'IHDR' ? { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null);

const gif = (b: Buffer): ImageInfo | null =>
  (/^GIF8[79]a$/.test(ascii(b, 0, 6)) ? { ext: 'gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8) } : null);

function webp(b: Buffer): ImageInfo | null {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 12) !== 'WEBP') return null;
  const kind = ascii(b, 12, 16);
  if (kind === 'VP8X') return { ext: 'webp', w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return { ext: 'webp', w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return kind === 'VP8 ' && b.readUIntBE(23, 3) === 0x9d012a ? { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null;
}

function jpeg(b: Buffer): ImageInfo | null {
  if (b.readUIntBE(0, 3) !== 0xffd8ff) return null;
  let turned = false;
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xe1) turned ||= isSideways(b.subarray(at + 4, at + 2 + b.readUInt16BE(at + 2)));
    // SOF: C0–CF, shulardan C4, C8 va CC boshqa narsa
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const [h, w] = [b.readUInt16BE(at + 5), b.readUInt16BE(at + 7)];
      return turned ? { ext: 'jpg', w: h, h: w } : { ext: 'jpg', w, h };
    }
    if (marker === 0xda || marker === 0xd9) return null;
    at += 2 + b.readUInt16BE(at + 2);
  }
  return null;
}

/** Telefon yonboshlab olgan surat: EXIF'da "burib ko'rsat" deyilgan, brauzer shunday chizadi. Eni va bo'yi almashadi */
function isSideways(app1: Buffer): boolean {
  if (ascii(app1, 0, 6) !== 'Exif\0\0') return false;
  const tiff = app1.subarray(6);
  const little = ascii(tiff, 0, 2) === 'II';
  const u16 = (at: number) => (at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const ifd = tiff.length < 8 ? 0 : little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < Math.min(u16(ifd), 200); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8) >= 5;
  }
  return false;
}
