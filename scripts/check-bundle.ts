/**
 * Mehmon bosh sahifani birinchi marta ochganda yuklanadigan JS va CSS hajmi (gzip). Chegaradan oshsa CI to'xtaydi.
 * Avval `npm run build`. Hisob Vite manifestidan: kirish fayli, landing sahifasi va ikkalasi import qiladigan bo'laklar.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

export const JS_LIMIT_KB = 110;
export const CSS_LIMIT_KB = 20;

interface Chunk { file: string; css?: string[]; imports?: string[]; isEntry?: boolean }
type Manifest = Record<string, Chunk>;

/** Berilgan sahifa ochilishi uchun yuklanadigan hamma fayl (keyin kerak bo'lganda yuklanadiganlari kirmaydi). */
export function filesFor(manifest: Manifest, page: string): { js: string[]; css: string[] } {
  const entry = Object.keys(manifest).find((k) => manifest[k].isEntry);
  if (!entry) throw new Error('Manifestda kirish fayli topilmadi');
  if (!manifest[page]) throw new Error(`Manifestda ${page} yo'q: sahifa alohida bo'lakka ajratilmagan`);
  const seen = new Set<string>();
  const visit = (k: string) => {
    if (seen.has(k)) return;
    seen.add(k);
    manifest[k].imports?.forEach(visit);
  };
  visit(entry);
  visit(page);
  const chunks = [...seen].map((k) => manifest[k]);
  return { js: [...new Set(chunks.map((c) => c.file))], css: [...new Set(chunks.flatMap((c) => c.css ?? []))] };
}

function main() {
  const dist = 'dist';
  const manifestPath = path.join(dist, '.vite/manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('dist/.vite/manifest.json yo\'q: avval npm run build');
  const manifest: Manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const kb = (f: string) => gzipSync(fs.readFileSync(path.join(dist, f))).length / 1000;
  const sum = (files: string[]) => files.reduce((n, f) => n + kb(f), 0);

  console.log("Sahifa birinchi ochilganda yuklanadigan JS (gzip):");
  for (const page of Object.keys(manifest).filter((k) => /^src\/pages\//.test(k)).sort()) {
    console.log(`${sum(filesFor(manifest, page).js).toFixed(1).padStart(7)} KB  ${page.replace('src/pages/', '')}`);
  }
  const landing = filesFor(manifest, 'src/pages/Landing.tsx');
  const js = sum(landing.js);
  const css = sum(landing.css);
  console.log(`\nLanding JS:  ${js.toFixed(1)} KB, chegara ${JS_LIMIT_KB} KB`);
  console.log(`Landing CSS: ${css.toFixed(1)} KB, chegara ${CSS_LIMIT_KB} KB`);
  if (js > JS_LIMIT_KB || css > CSS_LIMIT_KB) {
    console.error('Chegaradan oshdi.');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
