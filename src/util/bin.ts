/** Binary data ships as base64 text (the host serves .txt but not .bin). */
export async function fetchBin(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const text = (await (await fetch(url, { signal })).text()).trim();
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}
