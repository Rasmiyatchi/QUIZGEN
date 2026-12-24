/**
 * Test bazasini ./data dan ajratadi. BIRINCHI import bo'lishi shart: db.ts DATA_DIR ni yuklanish paytida o'qiydi.
 * `npm test` har faylga DATA_DIR beradi; `npx tsx --test` bermaydi, shunda haqiqiy bazadagi yozuvlar o'chib ketardi.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.DATA_DIR) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-unit-'));
  process.env.DATA_DIR = dir;
  // Windows'da ochiq baza fayli o'chmasligi mumkin: u holda tizim vaqtinchalik papkani o'zi tozalaydi
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
}
