import fs from 'node:fs';

/** Server to'xtagach vaqtinchalik baza o'chadi */
export default function teardown() {
  const dir = process.env.E2E_DATA_DIR;
  if (dir?.includes('quizgen-e2e-')) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows'da fayl hali band bo'lishi mumkin */ }
}
