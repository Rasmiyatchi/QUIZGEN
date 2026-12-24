/**
 * Testlarni izolyatsiyalangan vaqtinchalik bazada ishga tushiradi: HAR BIR test fayli o'z DATA_DIR iga ega
 * (parallel jarayonlar bir SQLite faylini bo'lishib migratsiya paytida to'qnashmasligi uchun) —
 * ishlab chiqish bazasi (data/quizgen.db) testlar tomonidan o'zgartirilmaydi.
 * Foydalanish: npm test [-- tests/fayl.test.ts ...]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const files = args.length
  ? args
  : fs.readdirSync('tests').filter((f) => f.endsWith('.test.ts')).sort().map((f) => path.join('tests', f));

function runOne(file: string): Promise<{ file: string; code: number; out: string }> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizgen-unit-'));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--test', file], {
      env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dataDir },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
      resolve({ file, code: code ?? 1, out });
    });
  });
}

// Ko'p fayl o'z HTTP serverini ochadi: hammasi birdan ishga tushsa serverlar vaqtida javob bermay qoladi
const results: Awaited<ReturnType<typeof runOne>>[] = [];
let next = 0;
await Promise.all(Array.from({ length: Math.max(2, Math.min(5, os.availableParallelism() - 2)) }, async () => {
  while (next < files.length) { const i = next++; results[i] = await runOne(files[i]); }
}));
let tests = 0, pass = 0, fail = 0;
for (const r of results) {
  process.stdout.write(`\n===== ${r.file} =====\n${r.out}`);
  const num = (k: string) => Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(r.out)?.[1] || 0);
  tests += num('tests');
  pass += num('pass');
  fail += num('fail');
}
console.log(`\n# tests ${tests}\n# pass ${pass}\n# fail ${fail}`);
process.exit(results.some((r) => r.code !== 0) || fail > 0 ? 1 : 0);
