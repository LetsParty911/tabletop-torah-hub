import { failureKind, type FailureKind } from "@/lib/weekly-reliability";

/**
 * Browser-side recovery for the homepage's weekly list.
 *
 * Server reads already retry inside the Worker. These helpers cover the other
 * leg, between the reader's browser and the site, where one dropped request on
 * a mobile connection used to replace the whole homepage with an error.
 */

/** Two more attempts after the first. Nothing is retried forever. */
const RETRY_DELAYS_MS = [500, 1500];
/** Do not start another attempt once a reader has already waited this long. */
const RETRY_BUDGET_MS = 8000;
/** A request that never answers counts as dropped, so it cannot hang the page. */
export const ATTEMPT_TIMEOUT_MS = 7000;
/** How long a list already loaded in this tab may stand in for a failed reload. */
export const LAST_LOADED_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export class WeeklyLoadError extends Error {
  constructor(
    public readonly failure: FailureKind,
    public readonly attempts: number,
  ) {
    super("Weekly collection temporarily unavailable");
    this.name = "WeeklyLoadError";
  }
}

type RetryOptions = {
  delays?: number[];
  budgetMs?: number;
  timeoutMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

/** Repeat an idempotent read a bounded number of times before giving up. */
export async function withClientRetry<T>(
  read: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  // During server rendering the Worker's own retry budget already applies.
  const delays = options.delays ?? (typeof window === "undefined" ? [] : RETRY_DELAYS_MS);
  const budgetMs = options.budgetMs ?? RETRY_BUDGET_MS;
  const timeoutMs = options.timeoutMs ?? (typeof window === "undefined" ? 0 : ATTEMPT_TIMEOUT_MS);
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const started = now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await (timeoutMs ? withTimeout(read(), timeoutMs) : read());
    } catch (error) {
      const failure = failureKind(error);
      const delay = delays[attempt - 1];
      const hopeless = failure === "authorization" || failure === "quota" || failure === "schema";
      if (delay === undefined || hopeless || now() - started + delay > budgetMs) {
        throw new WeeklyLoadError(failure, attempt);
      }
      await sleep(delay);
    }
  }
}

/**
 * A proxy, captive portal or half-finished response can resolve without being a
 * list at all. Treat that as a failed request so it is retried, never rendered.
 */
export function readWeek<T>(value: T): T {
  const week = value as { resources?: unknown; isFallback?: unknown } | null | undefined;
  if (!week || !Array.isArray(week.resources) || typeof week.isFallback !== "boolean") {
    throw new TypeError("Failed to fetch: malformed weekly list response");
  }
  return value;
}

function withTimeout<T>(pending: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Object.assign(new Error("Request timed out"), { name: "TimeoutError" })),
      ms,
    );
    pending.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

type Week = { parshaKey: string | null; renderedAt?: number };

// Memory only: never written to storage, and gone when the tab closes.
let lastLoaded: { week: Week; savedAt: number } | null = null;

/** Keep the newest list this tab has actually loaded. No-op on the server. */
export function rememberWeek<T extends Week>(week: T, now = Date.now()): void {
  if (typeof window === "undefined") return;
  if (lastLoaded && lastLoaded.week.renderedAt === week.renderedAt) return;
  lastLoaded = { week, savedAt: now };
}

/**
 * The list to keep showing when a reload fails. Returns null when this tab has
 * none, when it belongs to a different reading, or when it is too old.
 */
export function recallWeek<T extends Week>(parshaKey: string | null, now = Date.now()): T | null {
  if (typeof window === "undefined" || !lastLoaded) return null;
  if (parshaKey && lastLoaded.week.parshaKey !== parshaKey) return null;
  if (now - lastLoaded.savedAt > LAST_LOADED_MAX_AGE_MS) return null;
  return lastLoaded.week as T;
}

export function forgetWeekForTests(): void {
  lastLoaded = null;
}
