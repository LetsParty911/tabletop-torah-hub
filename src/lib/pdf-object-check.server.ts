/**
 * Whether the stored file behind a publication is definitely gone.
 *
 * The PDF routes redirect to the storage CDN, which is another origin, so the
 * reader page cannot see a storage error: a missing file looked like a
 * successful load. One HEAD request before the redirect makes that case our own
 * 404. Anything uncertain (timeout, network error, 401, 403, 405, 429, 5xx)
 * counts as present, so a storage hiccup never blocks a file that would open.
 */
const GONE = new Set([400, 404, 410]); // Supabase Storage answers 400 for a missing object
const TIMEOUT_MS = 1500;
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 500;

// Completed results only: a Worker must never share an in-flight promise between requests.
const seenUntil = new Map<string, number>();

export async function storedFileIsMissing(url: string, now = Date.now()): Promise<boolean> {
  if ((seenUntil.get(url) ?? 0) > now) return false;
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (GONE.has(response.status)) return true;
    if (response.ok) {
      if (seenUntil.size >= MAX_ENTRIES) seenUntil.clear();
      seenUntil.set(url, now + TTL_MS);
    }
    return false;
  } catch {
    return false;
  }
}

export function resetStoredFileCheckForTests(): void {
  seenUntil.clear();
}
