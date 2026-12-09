/**
 * F0.1 / F0.2 — Production'da frontend (dist/) ni berish.
 *  - esbuild bundle `dist/server.js` ichida `__dirname` allaqachon `dist/` (DEC-018).
 *  - Server bundle'lari (`server.js`, `extract.worker.js`) dist/ ichida turadi — ular statik sifatida BERILMAYDI.
 *  - Mavjud bo'lmagan `/assets/*` 404 qaytaradi (HTML ni JS deb yuklab, oq ekran bo'lmasligi uchun).
 *  - `/api/*` hech qachon SPA'ga tushmaydi (bu marshrutlar oldinroq JSON 404 bilan yopiladi).
 */
import path from 'node:path';
import express from 'express';

export function resolveDistPath(dirname: string): string {
  return path.basename(dirname) === 'dist' ? dirname : path.join(dirname, 'dist');
}

const SERVER_FILE_RE = /^\/(server|extract\.worker)\.(c|m)?js(\.map)?$/i;

export function mountSpa(app: express.Express, distPath: string): void {
  const indexFile = path.join(distPath, 'index.html');
  const sendIndex = (_req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  };

  app.use((req, res, next) => (SERVER_FILE_RE.test(req.path) ? sendIndex(req, res) : next()));
  app.use(express.static(distPath, {
    index: false,
    setHeaders(res, filePath) {
      // Vite assets nomida hash bor — abadiy keshlanadi
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));
  app.use('/assets', (_req, res) => res.status(404).type('text/plain').send('Not found'));
  app.get('*', (req, res, next) => (req.path.startsWith('/api/') ? next() : sendIndex(req, res)));
}
