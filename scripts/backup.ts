import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * QUIZGEN — SQLite bazasini xavfsiz zaxiralash (F0.4).
 *
 * `VACUUM INTO` ishlab turgan (WAL) bazadan bir lahzalik, izchil nusxa yaratadi: WAL'dagi commit qilingan
 * o'zgarishlar ham nusxaga kiradi, nusxa bitta mustaqil fayl (-wal/-shm kerak emas). Fayllarni `copyFileSync`
 * bilan nusxalash yozuv paytida buzilgan nusxa berishi mumkin edi.
 * Yaxlitlik NUSXAning o'zida `PRAGMA integrity_check` bilan tekshiriladi; buzilgan nusxa o'chiriladi.
 */
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');

export function createDatabaseBackup(
  dbPath = path.join(DATA_DIR, 'quizgen.db'),
  backupDir = path.join(DATA_DIR, 'backups'),
  retentionDays = 14,
): {
  success: boolean;
  backupFile?: string;
  integrityOk: boolean;
  message: string;
} {
  let target: string | undefined;
  try {
    if (!fs.existsSync(dbPath)) {
      return { success: false, integrityOk: false, message: `Asosiy baza fayli topilmadi: ${dbPath}` };
    }
    fs.mkdirSync(backupDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileName = `quizgen_backup_${timestamp}.db`;
    target = path.join(backupDir, backupFileName);

    // 1. Izchil nusxa (asosiy jarayon yozayotgan bo'lsa ham; busy_timeout — qisqa qulflarni kutish)
    // readOnly emas: WAL bazani read-only ochish -shm fayli bo'lmasa xato beradi. VACUUM INTO manbani o'zgartirmaydi.
    const src = new DatabaseSync(dbPath);
    try {
      src.exec('PRAGMA busy_timeout = 10000;');
      src.prepare('VACUUM INTO ?').run(target);
    } finally {
      src.close();
    }

    // 2. Nusxaning yaxlitligi
    const copy = new DatabaseSync(target, { readOnly: true });
    let rows: any[];
    try {
      rows = copy.prepare('PRAGMA integrity_check').all() as any[];
    } finally {
      copy.close();
    }
    const integrityOk = rows.length === 1 && rows[0].integrity_check === 'ok';
    if (!integrityOk) {
      fs.rmSync(target, { force: true });
      return {
        success: false,
        integrityOk: false,
        message: `Zaxira nusxasi yaxlitlik tekshiruvidan o'tmadi: ${JSON.stringify(rows.slice(0, 5))}`,
      };
    }

    // 3. Eski zaxiralarni tozalash (retention)
    const maxAgeMs = retentionDays * 24 * 60 * 60 * 1000;
    const now = Date.now();
    for (const f of fs.readdirSync(backupDir)) {
      if (!f.startsWith('quizgen_backup_') || !f.endsWith('.db')) continue;
      const filePath = path.join(backupDir, f);
      if (filePath === target) continue;
      if (now - fs.statSync(filePath).mtimeMs > maxAgeMs) {
        fs.rmSync(filePath, { force: true });
        // v3 copyFileSync usulidan qolgan yondosh fayllar
        fs.rmSync(`${filePath}-wal`, { force: true });
        fs.rmSync(`${filePath}-shm`, { force: true });
      }
    }

    return { success: true, backupFile: target, integrityOk: true, message: `Zaxira muvaffaqiyatli yaratildi: ${backupFileName}` };
  } catch (err: any) {
    if (target) try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
    return { success: false, integrityOk: false, message: `Zaxira yaratishda xatolik: ${err.message}` };
  }
}

// CLI orqali to'g'ridan-to'g'ri ishga tushirilganda
if (process.argv[1] && process.argv[1].endsWith('backup.ts')) {
  console.log("Ma'lumotlar bazasini zaxiralash boshlandi...");
  const res = createDatabaseBackup();
  console.log(res.message);
  process.exit(res.success ? 0 : 1);
}
