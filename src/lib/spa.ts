/**
 * F0.1 / F0.2 — Production'da frontend (dist/) ni berish.
 *  - esbuild bundle `dist/server.js` ichida `__dirname` allaqachon `dist/` (DEC-018).
 *  - Server bundle'lari (`server.js`, `extract.worker.js`, `nightly-backup.js`) dist/ ichida turadi — ular statik sifatida BERILMAYDI.
 *    Sayt fayllari faqat /assets/ da, shuning uchun dist/ ildizidagi har qanday .js yopiq.
 *  - Mavjud bo'lmagan `/assets/*` 404 qaytaradi (HTML ni JS deb yuklab, oq ekran bo'lmasligi uchun).
 *  - `/api/*` hech qachon SPA'ga tushmaydi (bu marshrutlar oldinroq JSON 404 bilan yopiladi).
 *  - Sarlavha va OG teglarini server har sahifaga moslab qo'yadi (src/lib/seo.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { injectMeta } from './seo.ts';

export function resolveDistPath(dirname: string): string {
  return path.basename(dirname) === 'dist' ? dirname : path.join(dirname, 'dist');
}

/** express.static manzilni o'zi ochadi (%2e, //, /x/../): tekshiruv ham ochilgan manzilda bo'lishi shart. */
function isServerFile(reqPath: string): boolean {
  let p: string;
  try { p = decodeURIComponent(reqPath); } catch { return false; } // buzuq manzilga express.static 400 beradi
  return /^\/+[^/]+\.[cm]?js(\.map)?$/i.test(path.posix.normalize(p.replace(/\\/g, '/')));
}

export function mountSpa(app: express.Express, distPath: string): void {
  const indexFile = path.join(distPath, 'index.html');
  let template: string | null = null; // dist/ server ishlab turganda o'zgarmaydi
  const sendIndex = (req: express.Request, res: express.Response) => {
    template ??= fs.readFileSync(indexFile, 'utf8');
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(injectMeta(template, req.path));
  };

  app.use((req, res, next) => (isServerFile(req.path) ? sendIndex(req, res) : next()));
  app.use(express.static(distPath, {
    index: false,
    dotfiles: 'ignore', // sukutda /.vite/manifest.json kabi nuqtali papka ichidagi fayl berilardi
    setHeaders(res, filePath) {
      // Vite assets nomida hash bor — abadiy keshlanadi
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));
  app.use('/assets', (_req, res) => res.status(404).type('text/plain').send('Not found'));
  app.get('*', (req, res, next) => (req.path.startsWith('/api/') ? next() : sendIndex(req, res)));
}
