import { isSupabaseQuotaRestricted } from "./supabase-quota";

export type FailureKind = "transient" | "timeout" | "authorization" | "quota" | "schema" | "permanent" | "cooldown";
export class CatalogueFailure extends Error {
  constructor(public readonly kind: FailureKind) {
    // Only the message survives the trip to the browser, so it carries the kind.
    super(`Published catalogue temporarily unavailable [${kind}]`);
    this.name = "CatalogueFailure";
  }
}

export function failureKind(error: unknown, status?: number): FailureKind {
  if (error instanceof CatalogueFailure) return error.kind;
  const e = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const code = String(e.code ?? "");
  const message = String(e.message ?? "");
  const tagged = /\[(transient|timeout|authorization|quota|schema|permanent|cooldown)\]$/.exec(message);
  if (tagged) return tagged[1] as FailureKind;
  const http = status ?? Number(e.status ?? e.statusCode);
  if (isSupabaseQuotaRestricted(error) || http === 402) return "quota";
  if (http === 401 || http === 403 || code === "42501" || code === "PGRST301" || code === "PGRST302" || code === "PGRST303") return "authorization";
  if (e.name === "AbortError" || e.name === "TimeoutError" || code === "57014" || /^(?:AbortError|TimeoutError):|statement timeout/i.test(message)) return "timeout";
  if (code === "42703" || code === "PGRST204") return "schema";
  if (http === 0 || http === 408 || http === 429 || http === 500 || http === 502 || http === 503 || http === 504 ||
      ["08000", "08001", "08003", "08006", "53300", "57P01", "57P02", "57P03", "PGRST000", "PGRST001", "PGRST002", "PGRST003"].includes(code) ||
      (error instanceof TypeError && /fetch|network|load failed/i.test(message))) return "transient";
  return "permanent";
}

export const canRetry = (kind: FailureKind) => kind === "transient" || kind === "timeout";
export const canFallback = (kind: FailureKind) => canRetry(kind) || kind === "cooldown";

/** Full jitter, narrowly bounded; no retries for quota, auth, schema or unknown errors. */
export function retryDelay(attempt: number, random = Math.random) {
  return Math.round(200 * 2 ** Math.max(0, Math.min(2, attempt - 1)) * (0.5 + random() * 0.5));
}

export async function retryRead<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  report: (event: "retry" | "failure" | "recovered", kind: FailureKind, attempt: number) => void,
  options: { timeoutMs?: number; attempts?: number; budgetMs?: number } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 3500;
  const attempts = options.attempts ?? 3;
  const deadline = Date.now() + (options.budgetMs ?? 9000);
  let previous: FailureKind = "transient";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new CatalogueFailure(previous);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining));
    try {
      // The caller must forward the signal to the actual request. A race
      // also bounds a runtime/SDK that does not settle after cancellation.
      const timeout = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new CatalogueFailure("timeout")), { once: true });
      });
      const value = await Promise.race([operation(controller.signal), timeout]);
      if (attempt > 1) report("recovered", previous, attempt);
      return value;
    } catch (error) {
      previous = failureKind(error);
      if (!canRetry(previous) || attempt === attempts || deadline - Date.now() <= 250) {
        report("failure", previous, attempt);
        throw new CatalogueFailure(previous);
      }
      report("retry", previous, attempt);
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, retryDelay(attempt)));
  }
  throw new CatalogueFailure(previous);
}

/** Optional reads can never hold up an otherwise valid collection. */
export async function optionalRead<T>(promise: Promise<T>, fallback: T, ms = 1500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise.catch(() => fallback), new Promise<T>(resolve => {
      timer = setTimeout(() => resolve(fallback), ms);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The parts of a PostgREST query builder that a retried read touches. */
type ReadQuery = PromiseLike<{ data?: unknown; error?: unknown; status?: number }> & {
  retry?: (enabled: boolean) => ReadQuery;
  abortSignal?: (signal: AbortSignal) => ReadQuery;
};

/** Read-only PostgREST lookup. Each attempt constructs a fresh query and
 * forwards cancellation. An API error is never a successful empty result. */
export async function retryPublicQuery<T>(
  build: () => unknown,
  report: (event: "retry" | "failure" | "recovered", kind: FailureKind, attempt: number) => void,
  options: { timeoutMs?: number; attempts?: number; budgetMs?: number } = {},
): Promise<T | null> {
  return retryRead(async signal => {
    let query = build() as ReadQuery;
    if (typeof query.retry === "function") query = query.retry(false);
    if (typeof query.abortSignal === "function") query = query.abortSignal(signal);
    const result = await query;
    if (result.error) throw new CatalogueFailure(failureKind(result.error, result.status));
    return (result.data ?? null) as T | null;
  }, report, options);
}
