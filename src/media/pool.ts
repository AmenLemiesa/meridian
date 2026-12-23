// A small worker pool with priorities, a ready handshake, per-job timeouts and a main-thread fallback.
export type Job<I, O> = { input: I; priority: number; key?: string; resolve: (o: O) => void; reject: (e: unknown) => void; transfer?: Transferable[]; tries: number };

type Slot = { w?: Worker; busy: boolean; uses: number; ready: Promise<boolean>; ok?: boolean };

export type PoolOptions = {
  name: string;
  recycleAfter?: number;
  readyMs?: number;
  /** Longest a job may run in a worker before the worker is replaced and the job tried once more. */
  jobMs?: number;
  /** Whether a job whose worker crashed may be retried on the main thread (not for memory-hungry work). */
  retryLocal?: boolean;
};

export class Pool<I, O> {
  private queue: Job<I, O>[] = [];
  private slots: Slot[] = [];
  private fallback = false;
  private disposed = false;
  private everReady = false;
  constructor(
    private make: () => Worker,
    size: number,
    private local: (input: I) => Promise<O>,
    private opts: PoolOptions = { name: 'pool' },
  ) {
    for (let i = 0; i < size; i++) this.slots.push(this.spawn());
  }

  private spawn(): Slot {
    const slot: Slot = { busy: false, uses: 0, ready: Promise.resolve(false) };
    if (this.fallback || this.disposed) return slot;
    try {
      const w = this.make();
      slot.w = w;
      slot.ready = new Promise<boolean>((res) => {
        const t = setTimeout(() => res(false), this.opts.readyMs ?? 5000);
        const onMsg = (e: MessageEvent) => { if (e.data?.ready) { clearTimeout(t); w.removeEventListener('message', onMsg); res(true); } };
        w.addEventListener('message', onMsg);
        w.addEventListener('error', () => { clearTimeout(t); res(false); }, { once: true });
      });
      slot.ready.then((ok) => {
        slot.ok = ok;
        if (ok) this.everReady = true;
        else {
          w.terminate(); slot.w = undefined;
          // Only give up on workers when none of them ever started; otherwise drop this one.
          if (!this.everReady && this.slots.every((s) => s.ok === false || !s.w)) this.toLocal();
          else if (!this.fallback && this.slots.length > 1) this.slots = this.slots.filter((s) => s !== slot);
        }
      });
    } catch {
      if (!this.everReady) this.toLocal();
    }
    return slot;
  }

  /** Workers are not available here: run every job on the main thread, one at a time. */
  private toLocal() {
    if (this.fallback) return;
    this.fallback = true;
    console.info(`[meridian] ${this.opts.name}: running on the main thread`);
    for (const s of this.slots) if (!s.busy) { s.w?.terminate(); s.w = undefined; }
    this.slots = this.slots.filter((s) => s.busy);
    this.slots.push({ busy: false, uses: 0, ready: Promise.resolve(false) });
    this.pump();
  }

  get onMainThread() { return this.fallback; }

  run(input: I, priority = 0, key?: string, transfer?: Transferable[]): Promise<O> {
    if (this.disposed) return Promise.reject(new DOMException('disposed', 'AbortError'));
    return new Promise<O>((resolve, reject) => {
      this.queue.push({ input, priority, key, resolve, reject, transfer, tries: 0 });
      this.pump();
    });
  }

  /** Raises or lowers the priority of queued jobs, e.g. when the viewer jumps somewhere new. */
  reprioritize(f: (key: string | undefined, p: number) => number) {
    for (const j of this.queue) j.priority = f(j.key, j.priority);
  }

  cancel(pred: (key?: string) => boolean) {
    this.queue = this.queue.filter((j) => {
      if (pred(j.key)) { j.reject(new DOMException('cancelled', 'AbortError')); return false; }
      return true;
    });
  }

  dispose() {
    this.disposed = true;
    this.cancel(() => true);
    for (const s of this.slots) s.w?.terminate();
    this.slots = [];
  }

  get pending() { return this.queue.length; }

  private pump() {
    if (this.disposed) return;
    for (const slot of this.slots) {
      if (slot.busy || !this.queue.length) continue;
      this.queue.sort((a, b) => a.priority - b.priority);
      const job = this.queue.shift()!;
      slot.busy = true;
      this.exec(slot, job).finally(() => {
        slot.busy = false;
        slot.uses++;
        if (slot.w && this.opts.recycleAfter && slot.uses >= this.opts.recycleAfter) this.replace(slot);
        if (this.fallback && slot.w) { slot.w.terminate(); slot.w = undefined; }
        queueMicrotask(() => this.pump());
      });
    }
  }

  private replace(slot: Slot) {
    slot.w?.terminate();
    const i = this.slots.indexOf(slot);
    if (i >= 0) this.slots[i] = this.spawn();
  }

  private async runLocal(job: Job<I, O>) {
    try { job.resolve(await this.local(job.input)); } catch (e) { job.reject(e); }
  }

  private async exec(slot: Slot, job: Job<I, O>) {
    const ok = slot.w ? await slot.ready : false;
    if (!ok || !slot.w) {
      if (this.fallback || !this.slots.some((s) => s.w)) return this.runLocal(job);
      // This worker failed to start but others work: hand the job back and retire the slot.
      this.slots = this.slots.filter((s) => s !== slot);
      this.queue.push(job);
      return;
    }
    const w = slot.w;
    await new Promise<void>((done) => {
      const id = Math.random().toString(36).slice(2);
      let settled = false;
      const finish = () => { settled = true; clearTimeout(timer); w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); done(); };
      const onMsg = (e: MessageEvent) => {
        if (e.data?.id !== id) return;
        if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.result as O);
        finish();
      };
      const crashed = (why: string) => {
        if (settled) return;
        finish();
        this.replace(slot);
        // A worker that died (often out of memory on a huge photo) gets one more try in a fresh worker.
        if (job.tries < 1 && !this.disposed) { job.tries++; this.queue.push(job); }
        else if (this.opts.retryLocal) this.runLocal(job);
        else job.reject(new Error(why));
      };
      const onErr = (e: ErrorEvent) => { e.preventDefault?.(); crashed('worker error'); };
      const timer = setTimeout(() => crashed('timed out'), this.opts.jobMs ?? 60000);
      w.addEventListener('message', onMsg);
      w.addEventListener('error', onErr);
      w.postMessage({ id, input: job.input }, job.transfer ?? []);
    });
  }
}
