/** Saytning birinchi ochilishda yuklanadigan JS hajmi (gzip). Chegaradan oshsa CI to'xtaydi. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

// Hozirgi holat 156 KB, bu chegara faqat o'sib ketishdan saqlaydi. F4 da sahifalar bo'linadi va 110 KB ga tushiriladi (CLAUDE.md).
const LIMIT_KB = 165;

const html = fs.readFileSync('dist/index.html', 'utf8');
const first = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]));
if (!first.size) throw new Error("dist/index.html da JS topilmadi: avval npm run build");

let total = 0;
for (const f of fs.readdirSync('dist/assets').filter((f) => /\.(js|css)$/.test(f)).sort()) {
  const kb = gzipSync(fs.readFileSync(path.join('dist/assets', f))).length / 1000;
  const initial = first.has(`assets/${f}`);
  if (initial) total += kb;
  console.log(`${kb.toFixed(1).padStart(7)} KB  ${f}${initial ? '  (birinchi ochilishda)' : ''}`);
}
console.log(`\nBirinchi ochilishdagi JS: ${total.toFixed(1)} KB gzip, chegara ${LIMIT_KB} KB`);
if (total > LIMIT_KB) {
  console.error('Chegaradan oshdi.');
  process.exit(1);
}
