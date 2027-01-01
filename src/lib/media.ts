/**
 * v6/F2 — Savollardagi rasmlar: DATA_DIR/media.
 *
 * Nom tasodifiy (128 bit). Rasmni ko'rish huquqi shu nomni bilishning o'zi: nom faqat savol bilan birga beriladi, savolni esa huquqi
 * bor odam oladi. <img> kirish kalitini yubora olmaydi, Telegram Web ichida cookie ham yo'q. Nomda savol, variant va javob haqida hech narsa yo'q.
 * Bir xil rasm (sha256) bir marta saqlanadi. Qaysi savolda turgani `question_media` da (db.ts).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase } from './db.ts';
import { imageInfo } from './image-info.ts';
import { inTransaction } from './entitlements.ts';
import { reportError } from './error-report.ts';
import { MAX_IMAGE_BYTES, type Img } from '../../shared/media.ts';

const HOUR = 3600_000;
/** Tarif emas, serverni himoya qiladigan chegaralar */
export const MEDIA_LIMITS = {
  imageBytes: MAX_IMAGE_BYTES,
  perFile: 200,
  totalBytes: 3 * 1024 ** 3,
  /** Bir odamning hali testga kirmagan rasmlari: qoralamalar bilan diskni to'ldirib bo'lmasin */
  unsavedBytes: 100 * 1024 ** 2,
};
/** Qoralamadagi va muharrirda hozirgina olib tashlangan rasm shuncha vaqt turadi */
const HOLD_MS = 24 * HOUR;

const EXT = 'png|jpg|gif|webp';
const NAME = new RegExp(`^[0-9a-f]{32}\\.(?:${EXT})$`);
export const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export const mediaDir = () => path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data'), 'media');
/** Worker o'qigan rasmlar shu yerda ro'yxatga olinishini kutadi */
export const stagingDir = () => path.join(mediaDir(), 'new');
/** Diskdagi yo'l. Nom bizniki emas yoki fayl yo'q bo'lsa null */
export function mediaPath(file: string): string | null {
  const full = path.join(mediaDir(), file);
  return NAME.test(file) && fs.existsSync(full) ? full : null;
}

/** Worker qaytargan rasm. temp: stagingDir ichidagi nomi */
export interface StagedImage { temp: string; sha256: string; ext: string; w: number; h: number; bytes: number }

const one = (sql: string, ...values: any[]) => Number((getDatabase().prepare(sql).get(...values) as any).n);
/** Savolda ham, "Loyiha haqida" sahifasida ham (v6/F9.2) turmagan rasm */
const UNUSED = "NOT EXISTS (SELECT 1 FROM question_media m WHERE m.file = f.file) AND f.file IS NOT (SELECT json_extract(value, '$.photo') FROM app_settings WHERE key = 'about')";
export const mediaBytes = () => one('SELECT COALESCE(SUM(bytes), 0) AS n FROM media_files');

let onFull: ((bytes: number) => void) | null = null;
/** Serverdagi umumiy joy to'lganda bir marta chaqiriladi (kuniga ko'pi bilan bir marta) */
export const onMediaFull = (fn: (bytes: number) => void) => { onFull = fn; };
let warnedAt = 0;

/** Shu odam yana qancha bayt rasm saqlay oladi */
export function mediaRoom(userId: string): number {
  const used = mediaBytes();
  const room = MEDIA_LIMITS.totalBytes - used;
  // Bitta rasm ham sig'maydigan bo'lsa, to'lgan hisoblanadi
  if (room < MEDIA_LIMITS.imageBytes && Date.now() - warnedAt > 24 * HOUR) {
    warnedAt = Date.now();
    onFull?.(used);
  }
  return Math.min(room, MEDIA_LIMITS.unsavedBytes - one(`SELECT COALESCE(SUM(bytes), 0) AS n FROM media_files f WHERE uploaded_by = ? AND ${UNUSED}`, userId));
}

/** Rasmni ro'yxatga oladi. `place` uni diskdagi nomiga qo'yadi: worker faylini ko'chiradi yoki buferni yozadi */
function register(im: Omit<StagedImage, 'temp'>, userId: string, place: (target: string) => void): Img {
  const db = getDatabase();
  const known = db.prepare('SELECT file FROM media_files WHERE sha256 = ?').get(im.sha256) as { file: string } | undefined;
  const file = known?.file ?? `${crypto.randomBytes(16).toString('hex')}.${im.ext}`;
  // Zaxiradan tiklangan bazada rasmning yozuvi bor, fayli yo'q bo'lishi mumkin: qayta yuklansa, o'z joyiga tushadi
  if (!mediaPath(file)) place(path.join(mediaDir(), file));
  if (known) hold([file], userId);
  else {
    db.prepare('INSERT INTO media_files (file, sha256, mime, width, height, bytes, held_until, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(file, im.sha256, MEDIA_TYPES[im.ext], im.w, im.h, im.bytes, Date.now() + HOLD_MS, userId, Date.now());
  }
  return { file, w: im.w, h: im.h };
}

/** Fayldan o'qilgan rasmlar. Disk yoki baza xatosida joylanmagani null: savollarning matni baribir saqlanadi */
export async function registerImages(staged: (StagedImage | null)[], userId: string): Promise<(Img | null)[]> {
  const out: (Img | null)[] = staged.map(() => null);
  const STEP = 20;
  try {
    for (let i = 0; i < staged.length; i += STEP) {
      // 200 ta faylni birdan ko'chirish boshqa so'rovlarni kuttirib qo'yadi
      if (i) await new Promise((r) => setImmediate(r));
      const part = staged.slice(i, i + STEP);
      inTransaction(() => part.map((im) => im && register(im, userId, (target) => fs.renameSync(path.join(stagingDir(), im.temp), target))))
        .forEach((im, k) => { out[i + k] = im; });
    }
  } catch (e: any) {
    reportError('Rasmlarni joylash', e);
  } finally {
    // Ko'chirilganlari allaqachon yo'q: faqat takror yoki joylanmagan rasmlar qoladi
    for (const im of staged) if (im) fs.rmSync(path.join(stagingDir(), im.temp), { force: true });
  }
  return out;
}

/** Muharrirdan yuklangan bitta rasm */
export function saveImage(buffer: Buffer, userId: string): { image: Img } | { error: 'type' | 'full' } {
  const info = imageInfo(buffer);
  if (!info) return { error: 'type' };
  if (mediaRoom(userId) < buffer.length) return { error: 'full' };
  fs.mkdirSync(mediaDir(), { recursive: true });
  const image = register({ ...info, sha256: crypto.createHash('sha256').update(buffer).digest('hex'), bytes: buffer.length }, userId, (target) => {
    // Yozish yarmida uzilsa, chala rasm o'z nomi bilan qolib ketmasin
    fs.writeFileSync(`${target}.tmp`, buffer);
    fs.renameSync(`${target}.tmp`, target);
  });
  return { image };
}

/** Qoralamadagi rasmlar ushlab turiladi, eng oxirgi olgan odam hisobiga */
export function hold(files: string[], userId: string): void {
  getDatabase().prepare('UPDATE media_files SET held_until = ?, uploaded_by = ? WHERE file IN (SELECT value FROM json_each(?))')
    .run(Date.now() + HOLD_MS, userId, JSON.stringify(files));
}

/** Qoralama testga aylandi: rasmlar endi savollar bilan yashaydi va ular bilan birga o'chadi */
export function release(files: string[], userId: string): void {
  getDatabase().prepare('UPDATE media_files SET held_until = 0 WHERE uploaded_by = ? AND file IN (SELECT value FROM json_each(?))').run(userId, JSON.stringify(files));
}

/** Ro'yxatda bor rasmlar: nomi -> o'lchami bilan */
export function knownImages(files: string[]): Map<string, Img> {
  const rows = getDatabase().prepare('SELECT file, width AS w, height AS h FROM media_files WHERE file IN (SELECT value FROM json_each(?))').all(JSON.stringify(files)) as unknown as Img[];
  return new Map(rows.map((r) => [r.file, { ...r }]));
}

/**
 * Hech qayerda turmagan va ushlab turish muddati o'tgan rasmlarni o'chiradi. Test o'chirilganda va davriy ishda chaqiriladi.
 * `media/` dagi ro'yxatda yo'q faylga tegilmaydi: baza eski nusxadan tiklangan bo'lishi mumkin.
 */
export function sweepMedia(now = Date.now()): number {
  const db = getDatabase();
  const gone = db.prepare(`SELECT file FROM media_files f WHERE held_until <= ? AND ${UNUSED}`).all(now) as { file: string }[];
  if (gone.length) {
    const drop = db.prepare('DELETE FROM media_files WHERE file = ?');
    inTransaction(() => gone.forEach(({ file }) => drop.run(file)));
    for (const { file } of gone) fs.rmSync(path.join(mediaDir(), file), { force: true });
  }
  return gone.length;
}

/** Worker yarim yo'lda to'xtaganda qolib ketgan vaqtinchalik fayllar */
export function sweepStaging(now = Date.now()): void {
  const dir = stagingDir();
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (now - fs.statSync(file).mtimeMs > HOUR) fs.rmSync(file, { force: true });
  }
}
