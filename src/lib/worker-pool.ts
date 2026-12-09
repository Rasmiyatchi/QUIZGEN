/**
 * Kichik, bog'liqliksiz worker_threads hovuzi (1 vCPU server uchun).
 *  - `size` tadan ko'p vazifa bir vaqtda bajarilmaydi; `maxQueue` tadan ortig'i darhol `PoolBusyError` bilan rad etiladi.
 *  - Har bir vazifaga `timeoutMs`: oshib ketsa worker o'ldiriladi (terminate) va keyingi vazifa uchun yangisi yaratiladi.
 *  - Bo'sh worker `idleMs` dan keyin yopiladi (xotira bo'shaydi).
 */
import { Worker, type ResourceLimits, type Transferable } from 'node:worker_threads';

export class PoolBusyError extends Error {
  code = 'POOL_BUSY' as const;
}
export class PoolTimeoutError extends Error {
  code = 'POOL_TIMEOUT' as const;
}
export class PoolCrashError extends Error {
  code = 'POOL_CRASH' as const;
}
export class PoolClosedError extends Error {
  code = 'POOL_CLOSED' as const;
}

export interface WorkerPoolOptions {
  /** Worker skripti: fayl yo'li/URL yoki (eval: true bo'lsa) JS kodi */
  script: string | URL;
  eval?: boolean;
  execArgv?: string[];
  size: number;
  maxQueue: number;
  timeoutMs: number;
  idleMs?: number;
  resourceLimits?: ResourceLimits;
}

interface Job {
  payload: unknown;
  transfer?: Transferable[];
  resolve: (v: any) => void;
  reject: (e: Error) => void;
}

interface Slot {
  worker: Worker | null;
  job: Job | null;
  jobId: number;
  timer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
}

export class WorkerPool {
  private slots: Slot[];
  private queue: Job[] = [];
  private seq = 0;
  private closed = false;

  constructor(private opts: WorkerPoolOptions) {
    this.slots = Array.from({ length: Math.max(1, opts.size) }, () => ({ worker: null, job: null, jobId: 0, timer: null, idleTimer: null }));
  }

  stats() {
    return {
      busy: this.slots.filter((s) => s.job).length,
      queued: this.queue.length,
      workers: this.slots.filter((s) => s.worker).length,
    };
  }

  run<T = unknown>(payload: unknown, transfer?: Transferable[]): Promise<T> {
    if (this.closed) return Promise.reject(new PoolClosedError('Pool yopilgan'));
    return new Promise<T>((resolve, reject) => {
      const job: Job = { payload, transfer, resolve, reject };
      const free = this.slots.find((s) => !s.job);
      if (free) return this.dispatch(free, job);
      if (this.queue.length >= this.opts.maxQueue) return reject(new PoolBusyError('Navbat to\'la'));
      this.queue.push(job);
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new PoolClosedError('Pool yopildi'));
    await Promise.all(this.slots.map(async (s) => {
      if (s.timer) clearTimeout(s.timer);
      if (s.idleTimer) clearTimeout(s.idleTimer);
      s.job?.reject(new PoolClosedError('Pool yopildi'));
      s.job = null;
      const w = s.worker;
      s.worker = null;
      if (w) await w.terminate().catch(() => {});
    }));
  }

  private spawn(slot: Slot): Worker {
    const w = new Worker(this.opts.script, {
      eval: this.opts.eval,
      execArgv: this.opts.execArgv,
      resourceLimits: this.opts.resourceLimits,
    });
    w.on('message', (msg: { id: number; result?: unknown; error?: string }) => {
      if (slot.worker !== w || !slot.job || msg?.id !== slot.jobId) return;
      const job = slot.job;
      this.finish(slot);
      if (msg.error !== undefined) job.reject(new Error(msg.error));
      else job.resolve(msg.result);
    });
    const onDeath = (err?: Error) => {
      if (slot.worker !== w) return; // ataylab almashtirilgan (timeout/close)
      slot.worker = null;
      if (slot.job) {
        const job = slot.job;
        this.finish(slot);
        job.reject(new PoolCrashError(err?.message || 'Worker kutilmaganda to\'xtadi'));
      }
    };
    w.on('error', onDeath);
    w.on('exit', (code) => onDeath(code ? new Error(`exit ${code}`) : undefined));
    return w;
  }

  private dispatch(slot: Slot, job: Job) {
    if (slot.idleTimer) { clearTimeout(slot.idleTimer); slot.idleTimer = null; }
    if (!slot.worker) slot.worker = this.spawn(slot);
    slot.worker.ref();
    slot.job = job;
    slot.jobId = ++this.seq;
    slot.timer = setTimeout(() => {
      const w = slot.worker;
      slot.worker = null; // onDeath bu workerni e'tiborsiz qoldiradi
      w?.terminate().catch(() => {});
      this.finish(slot);
      job.reject(new PoolTimeoutError('Vaqt tugadi'));
    }, this.opts.timeoutMs);
    try {
      slot.worker.postMessage({ id: slot.jobId, payload: job.payload }, job.transfer);
    } catch (e: any) {
      this.finish(slot);
      job.reject(e);
    }
  }

  /** Slotni bo'shatadi va navbatdagi vazifani boshlaydi. */
  private finish(slot: Slot) {
    if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
    slot.job = null;
    if (this.closed) return;
    const next = this.queue.shift();
    if (next) return this.dispatch(slot, next);
    if (slot.worker) {
      slot.worker.unref();
      const idleMs = this.opts.idleMs ?? 60_000;
      slot.idleTimer = setTimeout(() => {
        const w = slot.worker;
        slot.worker = null;
        slot.idleTimer = null;
        w?.terminate().catch(() => {});
      }, idleMs);
      slot.idleTimer.unref();
    }
  }
}
