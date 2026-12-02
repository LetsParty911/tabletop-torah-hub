import { parseArchiveSearch, type ResolvedArchiveSearch } from "@/lib/archive-search";

export const WEEKLY_COLLECTION_ANCHOR = "this-weeks-collection";
export const WEEKLY_COLLECTION_REQUEST = "tftt:weekly-collection";

export function requestWeeklyCollection(): void {
  document.dispatchEvent(new Event(WEEKLY_COLLECTION_REQUEST));
}

export function isWeeklyCollectionHash(hash: string): boolean {
  return hash.replace(/^#/, "") === WEEKLY_COLLECTION_ANCHOR;
}

/** Called after React commits the expanded choices, never before they exist. */
export function scrollToWeeklyCollection(): void {
  const target = document.getElementById(WEEKLY_COLLECTION_ANCHOR);
  if (!target) return;
  target.scrollIntoView?.({
    block: "start",
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth",
  });
  target.focus({ preventScroll: true });
}
/** The weekly page's filters belong to its actual browser history entry, not
 * to a reader URL or every subsequent homepage visit. Keep a tab-local
 * snapshot for reloads and a small memory fallback when storage is disabled. */
export type WeeklyReturnSnapshot = Pick<ResolvedArchiveSearch, "audience" | "length" | "type" | "pub"> & {
  readingKey: string;
  filtersOpen: boolean;
  scrollY: number;
};
const weeklyReturns = new Map<string, WeeklyReturnSnapshot>();
const WEEKLY_RETURN_PREFIX = "tftt:weekly-return:v1:";

function weeklyEntryKey(): string | null {
  if (typeof window === "undefined") return null;
  const state = window.history.state;
  const key = state?.__TSR_key ?? state?.key;
  return typeof key === "string" && key ? WEEKLY_RETURN_PREFIX + key : null;
}

export function saveWeeklyReturn(snapshot: WeeklyReturnSnapshot): void {
  const key = weeklyEntryKey();
  if (!key) return;
  weeklyReturns.delete(key);
  weeklyReturns.set(key, snapshot);
  if (weeklyReturns.size > 20) weeklyReturns.delete(weeklyReturns.keys().next().value!);
  try { window.sessionStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* Memory fallback. */ }
}

export function readWeeklyReturn(readingKey: string): WeeklyReturnSnapshot | null {
  const key = weeklyEntryKey();
  if (!key) return null;
  let candidate: unknown = weeklyReturns.get(key);
  if (!candidate) {
    try { candidate = JSON.parse(window.sessionStorage.getItem(key) ?? "null"); } catch { return null; }
  }
  if (!candidate || typeof candidate !== "object") return null;
  const value = candidate as Record<string, unknown>;
  if (value.readingKey !== readingKey || typeof value.scrollY !== "number" ||
      !Number.isFinite(value.scrollY) || value.scrollY < 0) return null;
  const { audience, length, type, pub } = parseArchiveSearch(value);
  return { readingKey, audience, length, type, pub, filtersOpen: value.filtersOpen === true, scrollY: value.scrollY };
}
