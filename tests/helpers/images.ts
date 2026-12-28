/** Test uchun haqiqiy rasmlar: PNG brauzerda ham ochiladi, qolganlari faqat sarlavhasi bilan */
import { crc32, deflateSync } from 'node:zlib';

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
  return out;
}

/** Bir rangli rasm. `extra`: fayl oxiriga qo'shiladigan baytlar (hajmini oshirish uchun) */
export function png(w: number, h: number, [r, g, b] = [40, 80, 160], extra = 0): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([r, g, b]))]);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0)), Buffer.alloc(extra, 7),
  ]);
}

/** orientation: EXIF'dagi burilish, 6 — telefon yonboshlab olingan */
export function jpeg(w: number, h: number, orientation?: number): Buffer {
  const segment = (marker: number, data: Buffer) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(data.length + 2, 2); return Buffer.concat([head, data]); };
  const tiff = Buffer.alloc(26);
  tiff.write('II*\0', 0, 'latin1');
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation ?? 1, 18);
  const size = Buffer.alloc(15);
  size[0] = 8;
  size.writeUInt16BE(h, 1);
  size.writeUInt16BE(w, 3);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0'.padEnd(14, '\0'), 'latin1')), ...(orientation ? [segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]))] : []), segment(0xc0, size), Buffer.from([0xff, 0xd9])]);
}

export function gif(w: number, h: number): Buffer {
  const b = Buffer.from('GIF89a\0\0\0\0\0\0\0;', 'latin1');
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  return b;
}

export function webp(kind: 'VP8 ' | 'VP8L' | 'VP8X', w: number, h: number): Buffer {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.write(`WEBP${kind}`, 8, 'latin1');
  if (kind === 'VP8X') { b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); }
  if (kind === 'VP8L') { b[20] = 0x2f; b.writeUInt32LE(((w - 1) | ((h - 1) << 14)) >>> 0, 21); }
  if (kind === 'VP8 ') { b.set([0x9d, 0x01, 0x2a], 23); b.writeUInt16LE(w, 26); b.writeUInt16LE(h, 28); }
  return b;
}
