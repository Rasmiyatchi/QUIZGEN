/**
 * Worker thread: fayldan matn ajratadi. Xabar: { id, payload: { buffer: Uint8Array, kind } } → { id, result } | { id, error }.
 * Production'da esbuild buni alohida `dist/extract.worker.js` qilib yig'adi.
 */
import { parentPort } from 'node:worker_threads';
import { extractTextByKind, type FileKind } from './file-extract.ts';

parentPort?.on('message', async (msg: { id: number; payload: { buffer: Uint8Array; kind: FileKind } }) => {
  try {
    const { buffer, kind } = msg.payload;
    const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const text = await extractTextByKind(buf, kind);
    parentPort!.postMessage({ id: msg.id, result: text });
  } catch (e: any) {
    parentPort!.postMessage({ id: msg.id, error: String(e?.message || e) });
  }
});
