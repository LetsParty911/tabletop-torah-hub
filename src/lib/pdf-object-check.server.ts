/**
 * What the check in front of a PDF redirect found about the stored file.
 *
 * The PDF routes redirect to the storage CDN, which is another origin, so the
 * reader page cannot see a storage error: a missing file looked like a
 * successful load. One HEAD request before the redirect makes that case our own
 * 404. Anything uncertain (timeout, network error, 401, 403, 405, 429, 5xx)
 * is "unknown" and is still delivered, so a storage hiccup never blocks a file
 * that would open. Only "missing" stops delivery.
 *
 * The state and reason are recorded for diagnostics. "present" means storage
 * answered the check, not that the reader received or opened the file.
 */
const GONE = new Set([400, 404, 410]); // Supabase Storage answers 400 for a missing object
const TIMEOUT_MS = 1500;
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 500;

export type StorageProbeState = "present_cached" | "present_live" | "missing" | "unknown";

/** Fixed list, so a report can group on it. Never holds a URL or an error message. */
export type StorageProbeReason =
  | "cache_hit"
  | "ok"
  | "not_found"
  | "auth_refused"
  | "method_not_allowed"
  | "rate_limited"
  | "server_error"
  | "other_status"
  | "timeout"
  | "network_error";

export type StorageProbe = { state: StorageProbeState; reason: StorageProbeReason };

function uncertainReason(status: number): StorageProbeReason {
  if (status === 401 || status === 403) return "auth_refused";
  if (status === 405) return "method_not_allowed";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return "other_status";
}

// Completed results only: a Worker must never share an in-flight promise between requests.
const seenUntil = new Map<string, number>();

export async function probeStoredFile(url: string, now = Date.now()): Promise<StorageProbe> {
  if ((seenUntil.get(url) ?? 0) > now) return { state: "present_cached", reason: "cache_hit" };
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (GONE.has(response.status)) return { state: "missing", reason: "not_found" };
    if (!response.ok) return { state: "unknown", reason: uncertainReason(response.status) };
    if (seenUntil.size >= MAX_ENTRIES) seenUntil.clear();
    seenUntil.set(url, now + TTL_MS);
    return { state: "present_live", reason: "ok" };
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    return { state: "unknown", reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network_error" };
  }
}

export function resetStoredFileCheckForTests(): void {
  seenUntil.clear();
}
