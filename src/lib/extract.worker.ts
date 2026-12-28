/**
 * Worker thread: fayldan matn va rasmlarni ajratadi. Xabar: { id, payload: { buffer: Uint8Array, kind, images? } } → { id, result: FileContent } | { id, error }.
 * Production'da esbuild buni alohida `dist/extract.worker.js` qilib yig'adi.
 */
import { parentPort } from 'node:worker_threads';
import { extractFile, type FileKind, type ImageOptions } from './file-extract.ts';

parentPort?.on('message', async (msg: { id: number; payload: { buffer: Uint8Array; kind: FileKind; images?: ImageOptions } }) => {
  try {
    const { buffer, kind, images } = msg.payload;
    const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    parentPort!.postMessage({ id: msg.id, result: await extractFile(buf, kind, images) });
  } catch (e: any) {
    parentPort!.postMessage({ id: msg.id, error: String(e?.message || e) });
  }
});
