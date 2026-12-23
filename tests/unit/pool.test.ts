import { describe, it, expect } from 'vitest';
import { Pool } from '../../src/media/pool';

// A fake Worker that answers like ours, with knobs for slow starts, crashes and silence.
class FakeWorker extends EventTarget {
  constructor(private mode: 'ok' | 'slow' | 'crash' | 'silent' | 'never') {
    super();
    if (mode !== 'never') setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { ready: true } })), mode === 'slow' ? 80 : 1);
  }
  postMessage(m: { id: string; input: number }) {
    if (this.mode === 'crash') { setTimeout(() => this.dispatchEvent(Object.assign(new Event('error'), { preventDefault() {} })), 5); return; }
    if (this.mode === 'silent') return;
    setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id: m.id, result: m.input * 2 } })), 2);
  }
  terminate() {}
}

const mk = (modes: FakeWorker['mode'][]) => { let i = 0; return () => new FakeWorker(modes[Math.min(i++, modes.length - 1)]) as unknown as Worker; };

describe('pool', () => {
  it('runs jobs in workers', async () => {
    const p = new Pool<number, number>(mk(['ok']), 2, async (x) => -x, { name: 't' });
    expect(await Promise.all([1, 2, 3].map((x) => p.run(x)))).toEqual([2, 4, 6]);
  });
  it('falls back to the main thread when no worker starts', async () => {
    const p = new Pool<number, number>(mk(['never']), 2, async (x) => -x, { name: 't', readyMs: 30 });
    expect(await Promise.all([1, 2, 3].map((x) => p.run(x)))).toEqual([-1, -2, -3]);
  });
  it('keeps going when one worker never starts', async () => {
    const p = new Pool<number, number>(mk(['never', 'ok', 'ok']), 2, async (x) => -x, { name: 't', readyMs: 30 });
    const r = await Promise.race([Promise.all([1, 2, 3, 4].map((x) => p.run(x))), new Promise((res) => setTimeout(() => res('hang'), 2000))]);
    expect(r).toEqual([2, 4, 6, 8]);
  });
  it('retries crashed jobs and times out silent workers', async () => {
    const p = new Pool<number, number>(mk(['crash', 'ok']), 1, async (x) => -x, { name: 't' });
    expect(await p.run(5)).toBe(10);
    const q = new Pool<number, number>(mk(['silent', 'silent']), 1, async (x) => -x, { name: 't', jobMs: 30, retryLocal: true });
    expect(await q.run(5)).toBe(-5);
  });
});
