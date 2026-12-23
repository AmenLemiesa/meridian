import { decodeHeic, type HeicIn } from './heicDecode';
self.onmessage = async (e: MessageEvent<{ id: string; input: HeicIn }>) => {
  const { id, input } = e.data;
  try {
    self.postMessage({ id, result: await decodeHeic(input) });
  } catch (err) {
    self.postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
self.postMessage({ ready: true });
