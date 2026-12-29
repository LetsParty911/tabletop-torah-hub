// R3 (local candidate): collection windows and the matched comparison window.
//
// A collection starts at its first upload. The same parsha comes back every
// year, so a collection is identified by parsha AND Jewish year, never by the
// parsha name alone. Windows are ordered by first upload, so a late correction
// to an older collection does not make it the current one.
//
// The comparison for a collection is the previous collection measured over the
// same elapsed time since ITS first upload (capped at both windows). With no
// previous collection, or no elapsed time, the comparison is unavailable,
// never zero.

export type CollectionUpload = {
  parsha_key: string | null;
  created_at: string | null;
  jewish_year?: number | string | null;
};

export type CollectionWindowR3 = {
  /** Display label: the parsha key as stored. */
  parsha: string;
  /** Year-safe identity, e.g. "shemos:5787". */
  key: string;
  jewishYear: string | null;
  /** First upload (inclusive). */
  start: string;
  /** Exclusive end: the next collection's first upload, or now + 1 minute for the newest. */
  end: string;
  /** True for the newest collection, which is still running. */
  open: boolean;
};

/** Uploads of one parsha more than this far apart belong to different years. */
export const SAME_COLLECTION_GAP_MS = 150 * 86_400_000;

const hebrewYear = new Intl.DateTimeFormat("en-u-ca-hebrew", {
  year: "numeric",
  timeZone: "America/New_York",
});

/** Jewish year (as digits) of an instant, read in New York time. */
export function jewishYearOf(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const digits = hebrewYear.format(new Date(t)).replace(/\D/g, "");
  return digits || null;
}

const yearText = (value: number | string | null | undefined) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return /^\d{4}$/.test(text) ? text : null;
};

export function buildCollectionWindowsR3(
  rows: readonly CollectionUpload[],
  now: Date = new Date(),
): CollectionWindowR3[] {
  const byParsha = new Map<string, Array<{ at: string; t: number; year: string | null }>>();
  for (const row of rows) {
    const parsha = row.parsha_key?.trim() ?? "";
    const at = row.created_at ?? "";
    const t = Date.parse(at);
    if (!parsha || !at || Number.isNaN(t)) continue;
    const list = byParsha.get(parsha) ?? [];
    list.push({ at: new Date(t).toISOString(), t, year: yearText(row.jewish_year) });
    byParsha.set(parsha, list);
  }

  const instances: Array<{ parsha: string; start: string; t: number; year: string | null }> = [];
  for (const [parsha, list] of byParsha) {
    list.sort((a, b) => a.t - b.t);
    let cluster: typeof list = [];
    const flush = () => {
      if (!cluster.length) return;
      const first = cluster[0]!;
      const year = cluster.find((u) => u.year)?.year ?? jewishYearOf(first.at);
      instances.push({ parsha, start: first.at, t: first.t, year });
      cluster = [];
    };
    for (const upload of list) {
      const last = cluster[cluster.length - 1];
      const yearBreak = Boolean(last && last.year && upload.year && last.year !== upload.year);
      if (last && (upload.t - last.t > SAME_COLLECTION_GAP_MS || yearBreak)) flush();
      cluster.push(upload);
    }
    flush();
  }

  // Newest first by first upload; ties broken by parsha so the order is stable.
  instances.sort((a, b) => b.t - a.t || a.parsha.localeCompare(b.parsha));

  const used = new Map<string, number>();
  const openEnd = new Date(now.getTime() + 60_000).toISOString();
  return instances.map((instance, index) => {
    const base = `${instance.parsha}:${instance.year ?? "unknown"}`;
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    return {
      parsha: instance.parsha,
      key: seen ? `${base}#${seen + 1}` : base,
      jewishYear: instance.year,
      start: instance.start,
      end: index === 0 ? openEnd : instances[index - 1]!.start,
      open: index === 0,
    };
  });
}

/** Pick a window by year-safe key, or by parsha label (newest of that name). */
export function findCollectionIndex(
  windows: readonly CollectionWindowR3[],
  requested: string | null | undefined,
): number {
  if (!requested) return windows.length ? 0 : -1;
  const byKey = windows.findIndex((w) => w.key === requested);
  if (byKey >= 0) return byKey;
  return windows.findIndex((w) => w.parsha === requested);
}

export type MatchedComparison =
  | {
      available: true;
      basis: "matched_elapsed_since_first_upload";
      baselineKey: string;
      baselineParsha: string;
      /** Previous collection, same elapsed time since its own first upload. */
      prior: { start: string; end: string };
      /** Current collection over the same elapsed time (differs from the full window only when capped). */
      current: { start: string; end: string };
      commonElapsedMs: number;
      /** True when the previous collection was shorter than the time elapsed so far. */
      capped: boolean;
    }
  | {
      available: false;
      basis: "matched_elapsed_since_first_upload";
      reason: "no_previous_collection" | "no_elapsed_time" | "unknown_collection";
    }
  | {
      available: false;
      basis: "matched_elapsed_since_first_upload";
      /** The two collections share less than MIN_SHARED_TIME_MS: no numbers are shown. */
      reason: "shared_time_below_minimum";
      baselineKey: string;
      baselineParsha: string;
      commonElapsedMs: number;
      minimumMs: number;
    };

/**
 * Owner decision 29 Dec 2026: a matched comparison needs at least 6 hours of
 * shared time. Below that (e.g. collections uploaded minutes apart) the
 * comparison is "not available" and no previous numbers are shown.
 * Exactly 6 hours is enough.
 */
export const MIN_SHARED_TIME_MS = 6 * 60 * 60 * 1000;

/** Owner-facing text for an unavailable comparison, or null when available. */
export function comparisonUnavailableText(
  basis: { available: boolean; reason?: string; baselineParsha?: string } | null | undefined,
): string | null {
  if (!basis || basis.available) return null;
  if (basis.reason === "shared_time_below_minimum") {
    const prev = basis.baselineParsha ? ` with ${basis.baselineParsha}` : "";
    return `Comparison not available: less than 6 hours of shared time${prev}.`;
  }
  return null;
}

export function matchedCollectionComparison(
  windows: readonly CollectionWindowR3[],
  index: number,
  now: Date = new Date(),
): MatchedComparison {
  const basis = "matched_elapsed_since_first_upload" as const;
  const current = windows[index];
  if (!current) return { available: false, basis, reason: "unknown_collection" };
  const prior = windows[index + 1];
  if (!prior) return { available: false, basis, reason: "no_previous_collection" };
  const cStart = Date.parse(current.start);
  const cEnd = Math.min(now.getTime(), Date.parse(current.end));
  const pStart = Date.parse(prior.start);
  const pEnd = Date.parse(prior.end);
  const elapsed = cEnd - cStart;
  const common = Math.min(elapsed, pEnd - pStart);
  if (!(common > 0)) return { available: false, basis, reason: "no_elapsed_time" };
  if (common < MIN_SHARED_TIME_MS) {
    return {
      available: false,
      basis,
      reason: "shared_time_below_minimum",
      baselineKey: prior.key,
      baselineParsha: prior.parsha,
      commonElapsedMs: common,
      minimumMs: MIN_SHARED_TIME_MS,
    };
  }
  return {
    available: true,
    basis,
    baselineKey: prior.key,
    baselineParsha: prior.parsha,
    prior: { start: prior.start, end: new Date(pStart + common).toISOString() },
    current: { start: current.start, end: new Date(cStart + common).toISOString() },
    commonElapsedMs: common,
    capped: common < elapsed,
  };
}
