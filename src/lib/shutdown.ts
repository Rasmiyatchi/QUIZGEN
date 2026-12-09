/**
 * F0.8 — Graceful shutdown.
 * Tartib: (1) yangi ish manbalarini to'xtatish (bot polling, cron) → (2) HTTP server yangi ulanish qabul qilmaydi,
 * jarayondagi so'rovlar tugashini kutadi → (3) resurslarni yopish (worker'lar, DB) → exit(0).
 * `timeoutMs` ichida tugamasa majburan exit(1) (systemd/docker qayta ishga tushiradi).
 */
import type { Server } from 'node:http';

export interface ShutdownStep {
  name: string;
  run: () => unknown | Promise<unknown>;
}

export interface ShutdownOptions {
  server: Server | null;
  /** HTTP yopilishidan OLDIN: yangi ish keltiradigan manbalar (bot, cron) */
  before?: ShutdownStep[];
  /** HTTP yopilgandan KEYIN: worker'lar, DB */
  after?: ShutdownStep[];
  timeoutMs?: number;
  exit?: (code: number) => void;
  log?: (msg: string) => void;
}

export function createShutdown(opts: ShutdownOptions): (reason: string) => Promise<void> {
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const log = opts.log ?? ((m: string) => console.log(m));
  let running: Promise<void> | null = null;

  const runSteps = async (steps: ShutdownStep[] = []) => {
    for (const s of steps) {
      try {
        await s.run();
      } catch (e: any) {
        log(`[shutdown] ${s.name}: ${e?.message || e}`);
      }
    }
  };

  return (reason: string) => {
    if (running) return running;
    running = (async () => {
      log(`[shutdown] ${reason}: to'xtatilmoqda...`);
      const force = setTimeout(() => {
        log(`[shutdown] ${opts.timeoutMs ?? 10_000} ms ichida tugamadi — majburan to'xtatiladi`);
        exit(1);
      }, opts.timeoutMs ?? 10_000);
      force.unref();

      await runSteps(opts.before);

      const server = opts.server;
      if (server) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          // Keep-alive ulanishlari javobdan keyin bo'sh qoladi — ularni ham yopib boramiz
          server.closeIdleConnections?.();
          const t = setInterval(() => server.closeIdleConnections?.(), 100);
          t.unref();
          server.once('close', () => clearInterval(t));
        });
      }

      await runSteps(opts.after);
      clearTimeout(force);
      log('[shutdown] tayyor');
      exit(0);
    })();
    return running;
  };
}
