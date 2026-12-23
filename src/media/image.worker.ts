import { resizeImage, type ResizeIn } from './resize';
self.onmessage = async (e: MessageEvent<{ id: string; input: ResizeIn }>) => {
  const { id, input } = e.data;
  try {
    self.postMessage({ id, result: await resizeImage(input) });
  } catch (err) {
    self.postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
self.postMessage({ ready: true });
