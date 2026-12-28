import { failureKind, type FailureKind } from "@/lib/weekly-reliability";
import { isPastReading, upcomingShabbosDate } from "@/lib/hebcal";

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
/**
 * A ceiling for a request that never answers, so it cannot hang the page. Kept
 * far above the server's own retry budget: a slow answer is still an answer.
 */
export const ATTEMPT_TIMEOUT_MS = 30_000;
/** A silent request is joined by a second one after this long. First answer wins. */
const HEDGE_AFTER_MS = 8000;
/** How long a list already loaded in this tab may stand in for a failed reload. */
export const LAST_LOADED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export class WeeklyLoadError extends Error {
  constructor(
    public readonly failure: FailureKind,
    public readonly attempts: number,
  ) {
    super(`Weekly collection temporarily unavailable [${failure}]`);
    this.name = "WeeklyLoadError";
  }
}

type RetryOptions = {
  delays?: number[];
  budgetMs?: number;
  timeoutMs?: number;
  hedgeMs?: number;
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
  const hedgeMs = options.hedgeMs ?? HEDGE_AFTER_MS;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const started = now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await (timeoutMs ? hedged(read, hedgeMs, timeoutMs) : read());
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

/**
 * One attempt with a ceiling. A request lost on a mobile connection often never
 * fails, so while it stays silent a second identical read is started beside it.
 * Only for idempotent reads; never more than two requests.
 */
function hedged<T>(read: () => Promise<T>, hedgeMs: number, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let running = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const finish = (done: () => void) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      done();
    };
    const start = () => {
      running++;
      read().then(
        (value) => finish(() => resolve(value)),
        // A failure counts only once nothing else is still in flight.
        (error) => { if (--running === 0) finish(() => reject(error)); },
      );
    };
    timers.push(setTimeout(
      () => finish(() => reject(Object.assign(new Error("Request timed out"), { name: "TimeoutError" }))),
      timeoutMs,
    ));
    if (hedgeMs < timeoutMs) timers.push(setTimeout(start, hedgeMs));
    start();
  });
}

/** Same guard for the override check: an unreadable reply means unknown, not "off". */
export function readOverride<T>(value: T): T {
  const reply = value as { isActive?: unknown; unknown?: unknown } | null | undefined;
  if (typeof reply?.isActive !== "boolean") {
    throw new TypeError("Failed to fetch: malformed override response");
  }
  // The server could not check either: that is not the same as "no override".
  if (reply.unknown === true) throw new TypeError("Failed to fetch: override state unknown");
  return value;
}

type Week = { parshaKey: string | null; renderedAt?: number; readingDate?: string | null };

/**
 * The Shabbos a saved list belongs to. The calendar can be unreachable from a
 * browser, so without a date use the Shabbos that was coming when it loaded.
 */
export function shabbosOf(week: Week): string | null {
  return week.readingDate ?? (week.renderedAt ? upcomingShabbosDate(new Date(week.renderedAt)) : null);
}

// Memory only: never written to storage, and gone when the tab closes.
let lastLoaded: { week: Week; savedAt: number } | null = null;
// Loads already stored, so older data the router replays cannot replace a newer list.
const remembered = new Set<number>();

/** Keep the newest list this tab has actually loaded. No-op on the server. */
export function rememberWeek<T extends Week>(week: T, now = Date.now()): void {
  if (typeof window === "undefined") return;
  if (week.renderedAt !== undefined) {
    if (remembered.has(week.renderedAt)) return;
    remembered.add(week.renderedAt);
  }
  lastLoaded = { week, savedAt: now };
}

/**
 * The list to keep showing when a reload fails. Returns null when this tab has
 * none, when it belongs to a different reading, or when it is too old.
 */
export function recallWeek<T extends Week>(parshaKey: string | null, now = Date.now()): T | null {
  if (typeof window === "undefined" || !lastLoaded) return null;
  if (parshaKey && lastLoaded.week.parshaKey !== parshaKey) return null;
  // With the week unknown, only a reading that has not passed may stand in.
  if (!parshaKey && isPastReading(shabbosOf(lastLoaded.week), new Date(now))) return null;
  if (now - lastLoaded.savedAt > LAST_LOADED_MAX_AGE_MS) return null;
  return lastLoaded.week as T;
}

/** The newest list this tab holds, whatever its week. Null on the server. */
export function latestWeek<T extends Week>(now = Date.now()): T | null {
  if (typeof window === "undefined" || !lastLoaded || now - lastLoaded.savedAt > LAST_LOADED_MAX_AGE_MS) return null;
  return lastLoaded.week as T;
}

export function forgetWeekForTests(): void {
  remembered.clear();
  lastLoaded = null;
}
