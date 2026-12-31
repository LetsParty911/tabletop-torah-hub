// File size shown next to the page count on publication cards ("2 pages · 380 KB").
// Read from the public PDF's Content-Length; nothing is stored or tracked.
export function formatPdfSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function withPdfSize(pages: string | null, bytes: number | null | undefined): string | null {
  const size = formatPdfSize(bytes);
  if (!pages) return size;
  return size ? `${pages} · ${size}` : pages;
}

const SIZE_TTL_MS = 6 * 60 * 60 * 1000;
const sizeCache = new Map<string, { bytes: number | null; at: number }>();

/** HEAD the public object once per server instance; a slow answer never holds the page back. */
export async function publicPdfSize(url: string, timeoutMs = 400, fetcher: typeof fetch = fetch): Promise<number | null> {
  const hit = sizeCache.get(url);
  if (hit && Date.now() - hit.at < SIZE_TTL_MS) return hit.bytes;
  const ask = (async () => {
    try {
      const res = await fetcher(url, { method: "HEAD" });
      const len = Number(res.headers.get("content-length"));
      const bytes = res.ok && Number.isFinite(len) && len > 0 ? len : null;
      sizeCache.set(url, { bytes, at: Date.now() });
      return bytes;
    } catch {
      return null;
    }
  })();
  return Promise.race([ask, new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs))]);
}

export function clearPdfSizeCache() { sizeCache.clear(); }
