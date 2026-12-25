/**
 * To'lov cheklari (skrinshotlar) saqlanadigan joy.
 * Fayl nomi randomUUID — buyurtma raqamidan taxmin qilib bo'lmaydi. Faylni faqat buyurtma egasi va admin oladi.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PROOF_URL_PREFIX = '/api/proofs/';
export const PROOF_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

function proofsDir(): string {
  const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
  return path.join(dataDir, 'proofs');
}

/** Rasmni saqlaydi va bazaga yoziladigan manzilni qaytaradi. */
export function saveProof(buffer: Buffer, ext: string): string {
  const dir = proofsDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, fileName), buffer, { flag: 'wx' });
  return PROOF_URL_PREFIX + fileName;
}

/** Rasm izi: bitta chek ikki marta yuborilsa bir xil chiqadi. */
export const proofHash = (buffer: Buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

export function proofUrl(fileName: string): string {
  return PROOF_URL_PREFIX + path.basename(fileName);
}

/** Bazadagi manzil bo'yicha diskdagi yo'l; fayl yo'q bo'lsa null. */
export function proofFilePath(url: string): string | null {
  const file = path.join(proofsDir(), path.basename(url));
  return fs.existsSync(file) ? file : null;
}
