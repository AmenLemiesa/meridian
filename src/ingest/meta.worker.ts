import { readMeta } from './metadata';
self.onmessage = async (e: MessageEvent<{ id: string; input: File }>) => {
  const { id, input } = e.data;
  try {
    self.postMessage({ id, result: await readMeta(input) });
  } catch (err) {
    self.postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
self.postMessage({ ready: true });
