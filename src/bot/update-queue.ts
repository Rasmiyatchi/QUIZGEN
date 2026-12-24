/**
 * v5/F1.1 — Bot xabarlari navbati.
 *
 * Har chat uchun alohida navbat: bitta chat ichida tartib saqlanadi, chatlar esa bir-birini kutmaydi.
 * Bir vaqtda ko'pi bilan `concurrency` ta chat ishlanadi. Shu sabab bitta katta fayl boshqa odamlarni to'xtatmaydi.
 */
export interface UpdateQueueOptions {
  concurrency?: number;
  /** Shundan ko'p xabar yig'ilsa, yangilari o'z navbatini kutadi (xotira o'sib ketmasin) */
  maxPending?: number;
  onError?: (e: unknown) => void;
}

export class UpdateQueue {
  private chats = new Map<string, (() => Promise<void>)[]>();
  private ready: string[] = [];
  private running = 0;
  private pending = 0;
  private waiters: (() => void)[] = [];
  private closed = false;
  private readonly concurrency: number;
  private readonly maxPending: number;
  private readonly onError: (e: unknown) => void;

  constructor(opts: UpdateQueueOptions = {}) {
    this.concurrency = opts.concurrency ?? 8;
    this.maxPending = opts.maxPending ?? 500;
    this.onError = opts.onError ?? ((e) => console.error('[Bot]', e));
  }

  /** Ishni navbatga qo'yadi va darhol qaytadi (navbat to'la bo'lsa, joy bo'shashini kutadi). */
  async push(key: string, task: () => Promise<void>): Promise<void> {
    while (this.pending >= this.maxPending && !this.closed) await new Promise<void>((r) => this.waiters.push(r));
    // Server to'xtayapti: xato qaytsa, Telegram webhook xabarini keyin qayta yuboradi
    if (this.closed) throw new Error("Bot to'xtatilmoqda");
    this.pending++;
    const tasks = this.chats.get(key);
    if (tasks) tasks.push(task);
    else {
      this.chats.set(key, [task]);
      this.ready.push(key);
    }
    this.pump();
  }

  private pump() {
    while (this.running < this.concurrency && this.ready.length) {
      const key = this.ready.shift()!;
      this.running++;
      void this.runOne(key);
    }
  }

  private async runOne(key: string) {
    const tasks = this.chats.get(key)!;
    try {
      await tasks[0]();
    } catch (e) {
      this.onError(e);
    }
    tasks.shift();
    this.running--;
    this.pending--;
    // Yana xabari bor chat navbat oxiriga o'tadi: bitta chat hamma joyni egallab olmaydi
    if (tasks.length) this.ready.push(key);
    else this.chats.delete(key);
    this.waiters.splice(0).forEach((r) => r());
    this.pump();
  }

  stats() {
    return { running: this.running, pending: this.pending };
  }

  /** Yangi xabar olinmaydi; boshlanganlari tugashini kutadi. `false`: vaqt yetmadi. */
  async close(timeoutMs = 5000): Promise<boolean> {
    this.closed = true;
    this.waiters.splice(0).forEach((r) => r());
    const until = Date.now() + timeoutMs;
    while (this.pending > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
    return this.pending === 0;
  }
}
