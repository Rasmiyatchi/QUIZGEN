/**
 * Testlarni izolyatsiyalangan vaqtinchalik bazada (DATA_DIR) ishga tushiradi —
 * ishlab chiqish bazasi (data/quizgen.db) testlar tomonidan o'zgartirilmaydi.
 * Foydalanish: npm test [-- tests/fayl.test.ts]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-unit-'));
const args = process.argv.slice(2);
const files = args.length ? args : fs.readdirSync('tests').filter((f) => f.endsWith('.test.ts')).map((f) => path.join('tests', f));

const res = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dataDir },
});

try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
process.exit(res.status ?? 1);
