const CACHE_NAME = "quran-aligner-model-v0.1";

export async function fetchCached(url: string): Promise<Response> {
  if (!("caches" in globalThis)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    return response;
  }

  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(url);
  if (cached) return cached;

  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  await cache.put(url, response.clone());
  return response;
}

export async function fetchJson<T>(url: string): Promise<T> {
  return (await (await fetchCached(url)).json()) as T;
}

export async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  return await (await fetchCached(url)).arrayBuffer();
}
