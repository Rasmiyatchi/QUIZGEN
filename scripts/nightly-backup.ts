/**
 * v5/F3 — Tungi zaxira: VACUUM INTO nusxa -> gzip -> Telegram'dagi yopiq kanal (BACKUP_CHAT_ID). 14 kun saqlanadi.
 *
 * Serverda uni quizgen-backup.timer chaqiradi (alohida, qisqa jarayon: sayt sekinlashmaydi).
 *   node dist/nightly-backup.js            to'liq
 *   node dist/nightly-backup.js --local    kanalga yubormaydi (yangi versiya chiqarishdan oldin)
 *
 * Kanalga yuborilmasa ham nusxa serverda qoladi, adminga xabar boradi va jarayon xato kodi bilan tugaydi.
 *
 * v6/F2, F7.1 — Haftada bir marta savol rasmlari (media/) va to'lov cheklari (proofs/): faqat hali yuborilmagan fayllar.
 */
import 'dotenv/config';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGunzip, createGzip } from 'node:zlib';
import { env } from '../src/lib/env.ts';
import { createDatabaseBackup } from './backup.ts';

/** Bot 50 MB gacha fayl yubora oladi (core.telegram.org/bots/api). Kattasi bo'laklab ketadi. */
const PART_BYTES = 45 * 1024 * 1024;
/** Diskda shundan kam joy qolsa adminga aytiladi */
const LOW_DISK_BYTES = 2 * 1024 ** 3;
const DAY_MS = 86_400_000;
const FILE_DIRS = ['media', 'proofs'];
/** Bir kechada ko'pi bilan shuncha arxiv: qolgani ertasi kuni ketadi */
const ARCHIVES_PER_NIGHT = 20;
const mb = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);

export interface NightlyOptions {
  dataDir: string;
  local?: boolean;
  botToken?: string;
  chatId?: string;
  adminIds?: string[];
  retentionDays?: number;
  partBytes?: number;
  lowDiskBytes?: number;
  archivesPerNight?: number;
  /** Qayta urinishlar orasidagi kutish (testda 0) */
  retryMs?: number;
}

async function telegram(token: string, method: string, body: FormData | object, retryMs: number): Promise<void> {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, retryMs * attempt));
    try {
      const form = body instanceof FormData;
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        body: form ? body : JSON.stringify(body),
        headers: form ? undefined : { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(300_000),
      });
      const json: any = await res.json();
      if (json.ok) return;
      last = `${json.error_code} ${json.description}`;
      if (json.error_code === 429) await new Promise((r) => setTimeout(r, Math.min(json.parameters?.retry_after ?? 5, 60) * (retryMs ? 1000 : 0)));
      else if (json.error_code < 500) break; // kanal yoki huquq xato: qayta urinish foydasiz
    } catch (e: any) {
      last = e?.name === 'TimeoutError' ? 'javob kelmadi' : e?.message || String(e);
    }
  }
  throw new Error(last);
}

/** Siqadi va siqilgan faylni qayta o'qib tekshiradi: buzuq arxiv zaxira hisoblanmaydi. */
async function gzipFile(source: string): Promise<string> {
  const target = `${source}.gz`;
  const tmp = `${target}.tmp`;
  try {
    await pipeline(fs.createReadStream(source), createGzip(), fs.createWriteStream(tmp));
    let bytes = 0;
    await pipeline(fs.createReadStream(tmp), createGunzip(), new Writable({ write(chunk, _enc, done) { bytes += chunk.length; done(); } }));
    if (bytes !== fs.statSync(source).size) throw new Error('siqilgan nusxa asliga mos emas');
    fs.renameSync(tmp, target);
    return target;
  } finally {
    fs.rmSync(tmp, { force: true });
    fs.rmSync(source, { force: true });
  }
}

async function sendFile(o: NightlyOptions, file: string, caption: string): Promise<void> {
  const size = fs.statSync(file).size;
  const part = o.partBytes ?? PART_BYTES;
  const count = Math.ceil(size / part);
  const fd = fs.openSync(file, 'r');
  try {
    for (let i = 0; i < count; i++) {
      const chunk = Buffer.alloc(Math.min(part, size - i * part));
      fs.readSync(fd, chunk, 0, chunk.length, i * part);
      const form = new FormData();
      form.append('chat_id', o.chatId!);
      form.append('caption', count > 1 ? `${caption}\n${i + 1}/${count}-bo'lak` : caption);
      form.append('disable_notification', 'true');
      form.append('document', new Blob([chunk]), path.basename(file) + (count > 1 ? `.${String(i + 1).padStart(2, '0')}` : ''));
      await telegram(o.botToken!, 'sendDocument', form, o.retryMs ?? 5000);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Rasm va cheklar. Har arxiv o'zi butun .tar: bittasi yo'qolsa ham qolganlari ochiladi. Siqilmaydi, chunki rasm allaqachon siqilgan.
 * Yuborilgan nomlar ro'yxatda turadi: nom takrorlanmaydi va fayl keyin o'zgarmaydi. Ro'yxat yo'qolsa, hammasi qaytadan ketadi, xolos.
 */
async function sendNewFiles(o: NightlyOptions): Promise<string> {
  const state = path.join(o.dataDir, 'backups', 'yuborilgan-fayllar.txt');
  const done = path.join(o.dataDir, 'backups', 'yuborilgan-fayllar.vaqti');
  // 6.5 kun: timer bir necha daqiqa erta ishlasa ham hafta surilib ketmaydi
  if (fs.existsSync(done) && Date.now() - fs.statSync(done).mtimeMs < 6.5 * DAY_MS) return '';
  const sent = new Set(fs.existsSync(state) ? fs.readFileSync(state, 'utf8').split('\n').filter(Boolean) : []);

  const all: { name: string; size: number }[] = [];
  for (const dir of FILE_DIRS) {
    const full = path.join(o.dataDir, dir);
    if (!fs.existsSync(full)) continue;
    for (const e of fs.readdirSync(full, { withFileTypes: true })) {
      // Hozirgina yozilayotgan fayl keyingi haftaga qoladi. media/new ichiga kirilmaydi
      const st = e.isFile() && !e.name.endsWith('.tmp') ? fs.statSync(path.join(full, e.name), { throwIfNoEntry: false }) : undefined;
      if (st && Date.now() - st.mtimeMs > 600_000) all.push({ name: `${dir}/${e.name}`, size: st.size });
    }
  }

  const groups: string[][] = [];
  let room = 0;
  for (const f of all.filter((x) => !sent.has(x.name))) {
    // tar har faylga 512 baytlik sarlavha qo'shadi va uni 512 gacha to'ldiradi
    const size = f.size + 1024;
    if (!groups.length || room < size) { groups.push([]); room = (o.partBytes ?? PART_BYTES) - 10_240; }
    groups.at(-1)!.push(f.name);
    room -= size;
  }

  const tonight = groups.slice(0, o.archivesPerNight ?? ARCHIVES_PER_NIGHT);
  const day = new Date().toISOString().slice(0, 10);
  for (const [i, names] of tonight.entries()) {
    // Nisbiy yo'l: tar "C:" ni boshqa kompyuter nomi deb tushunadi
    const tar = `backups/quizgen_files_${day}_${String(i + 1).padStart(2, '0')}.tar`;
    const list = `${tar}.txt`;
    // Oldingi arxivlar ketguncha test o'chirilgan bo'lishi mumkin
    const here = names.filter((n) => fs.existsSync(path.join(o.dataDir, n)));
    if (!here.length) continue;
    try {
      fs.writeFileSync(path.join(o.dataDir, list), here.join('\n') + '\n');
      await promisify(execFile)('tar', ['-cf', tar, '-T', list], { cwd: o.dataDir });
      await sendFile(o, path.join(o.dataDir, tar), `Rasm va cheklar, ${i + 1}/${tonight.length}. ${here.length} ta fayl. Tiklash: docs/RUNBOOK.md`);
      fs.appendFileSync(state, names.join('\n') + '\n');
    } finally {
      for (const f of [tar, list]) fs.rmSync(path.join(o.dataDir, f), { force: true });
    }
  }
  if (groups.length > tonight.length) return ` Rasm va cheklar: ${tonight.length} ta arxiv ketdi, yana ${groups.length - tonight.length} tasi ertaga.`;
  // Hammasi yetib bordi. O'chirilgan fayllarning nomi ro'yxatda turishi shart emas
  if (groups.length) {
    const names = new Set([...sent, ...groups.flat()]);
    fs.writeFileSync(state, all.filter((f) => names.has(f.name)).map((f) => f.name + '\n').join(''));
    fs.writeFileSync(done, '');
  }
  return groups.length ? ` Rasm va cheklar: ${groups.flat().length} ta yangi fayl yuborildi.` : '';
}

export async function nightlyBackup(o: NightlyOptions): Promise<{ ok: boolean; file?: string; sent: boolean; message: string }> {
  const dir = path.join(o.dataDir, 'backups');
  const keepDays = o.retentionDays ?? 14;
  const alert = async (text: string) => {
    if (o.local || !o.botToken) return;
    for (const id of o.adminIds ?? []) {
      await telegram(o.botToken, 'sendMessage', { chat_id: id, text }, o.retryMs ?? 5000).catch((e) => console.warn(`[zaxira] admin ${id} ga xabar bormadi: ${e.message}`));
    }
  };

  let file: string;
  try {
    const r = createDatabaseBackup(path.join(o.dataDir, 'quizgen.db'), dir, keepDays);
    if (!r.success || !r.backupFile) throw new Error(r.message);
    file = await gzipFile(r.backupFile);
  } catch (e: any) {
    const message = `Zaxira olinmadi: ${e?.message || e}`;
    await alert(`QUIZGEN: ${message}\nServerda: journalctl -u quizgen-backup`);
    return { ok: false, sent: false, message };
  }

  // Yangi nusxa tayyor bo'lgandan keyingina eskilari o'chiriladi
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (/^quizgen_backup_.+\.db\.gz$/.test(f) && p !== file && Date.now() - fs.statSync(p).mtimeMs > keepDays * DAY_MS) fs.rmSync(p, { force: true });
  }

  const disk = fs.statfsSync(dir);
  const free = disk.bavail * disk.bsize;
  const about = `${path.basename(file)}, ${mb(fs.statSync(file).size)}`;
  if (free < (o.lowDiskBytes ?? LOW_DISK_BYTES)) await alert(`QUIZGEN: serverda ${mb(free)} joy qoldi. Nima qilish: docs/RUNBOOK.md, "Disk to'lganda".`);
  if (o.local) return { ok: true, file, sent: false, message: `Zaxira tayyor: ${about}` };
  if (!o.chatId || !o.botToken) return { ok: true, file, sent: false, message: `Zaxira tayyor: ${about}. BACKUP_CHAT_ID yoki bot tokeni yo'q, faqat shu serverda turibdi.` };

  try {
    await sendFile(o, file, `Zaxira, ${mb(fs.statSync(file).size)}. Diskda ${mb(free)} bo'sh.`);
  } catch (e: any) {
    const message = `Zaxira serverda saqlandi (${about}), lekin kanalga yuborilmadi: ${e?.message || e}`;
    await alert(`QUIZGEN: ${message}`);
    return { ok: false, file, sent: false, message };
  }

  try {
    return { ok: true, file, sent: true, message: `Zaxira tayyor va kanalga yuborildi: ${about}.${await sendNewFiles(o)}` };
  } catch (e: any) {
    // Yetib borgan arxivlar ro'yxatda: ertasi kuni qolgan joyidan davom etadi
    const message = `Baza zaxirasi kanalga yuborildi (${about}), rasm va cheklar esa yuborilmadi: ${e?.message || e}`;
    await alert(`QUIZGEN: ${message}`);
    return { ok: false, file, sent: true, message };
  }
}

if (/^nightly-backup\.(js|ts)$/.test(path.basename(process.argv[1] || ''))) {
  nightlyBackup({
    dataDir: path.resolve(process.env.DATA_DIR || 'data'),
    local: process.argv.includes('--local'),
    botToken: env.TELEGRAM_BOT_TOKEN,
    chatId: env.BACKUP_CHAT_ID,
    adminIds: env.ADMIN_TELEGRAM_IDS,
  }).then((r) => {
    console.log(r.message);
    process.exitCode = r.ok ? 0 : 1;
  });
}
