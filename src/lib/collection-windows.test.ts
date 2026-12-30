import { describe, expect, it } from "vitest";
import {
  buildCollectionWindowsR3,
  findCollectionIndex,
  jewishYearOf,
  matchedCollectionComparison,
  MIN_SHARED_TIME_MS,
  comparisonUnavailableText,
} from "./collection-windows";

// Upload times from the read-only DB summary in the R3 checkpoint.
const uploads = [
  { parsha_key: "vayigash", created_at: "2026-12-15T15:39:42Z" },
  { parsha_key: "vayechi", created_at: "2026-12-23T10:10:55Z" },
  { parsha_key: "vayechi", created_at: "2026-12-24T09:00:00Z" },
  { parsha_key: "shemos", created_at: "2026-12-29T06:35:55Z" },
];
const now = new Date("2026-12-29T15:00:00Z");

describe("R3 collection windows", () => {
  it("reads the Jewish year in New York time", () => {
    expect(jewishYearOf("2026-12-29T06:35:55Z")).toBe("5787");
    expect(jewishYearOf("2025-12-29T06:35:55Z")).toBe("5786");
    expect(jewishYearOf("not a date")).toBeNull();
  });

  it("starts each collection at its first upload and ends it at the next one", () => {
    const w = buildCollectionWindowsR3(uploads, now);
    expect(w.map((x) => x.key)).toEqual(["shemos:5787", "vayechi:5787", "vayigash:5787"]);
    expect(w[0]).toMatchObject({ start: "2026-12-29T06:35:55.000Z", open: true });
    expect(w[1]).toMatchObject({
      start: "2026-12-23T10:10:55.000Z",
      end: "2026-12-29T06:35:55.000Z",
      open: false,
    });
    expect(w[2]!.end).toBe("2026-12-23T10:10:55.000Z");
  });

  it("keeps the same parsha in two years as two collections", () => {
    const w = buildCollectionWindowsR3(
      [...uploads, { parsha_key: "shemos", created_at: "2026-01-06T12:00:00Z" }],
      now,
    );
    expect(w.map((x) => x.key)).toEqual([
      "shemos:5787",
      "vayechi:5787",
      "vayigash:5787",
      "shemos:5786",
    ]);
    expect(w[3]!.end).toBe("2026-12-15T15:39:42.000Z");
  });

  it("uses a stored jewish_year when the catalogue has one", () => {
    const w = buildCollectionWindowsR3(
      [
        { parsha_key: "bereishis", created_at: "2026-10-10T12:00:00Z", jewish_year: 5787 },
        { parsha_key: "bereishis", created_at: "2026-10-11T12:00:00Z", jewish_year: "5787" },
      ],
      now,
    );
    expect(w).toHaveLength(1);
    expect(w[0]!.key).toBe("bereishis:5787");
  });

  it("does not let a late correction to an older collection become the current one", () => {
    const w = buildCollectionWindowsR3(
      [...uploads, { parsha_key: "vayigash", created_at: "2026-12-29T14:00:00Z" }],
      now,
    );
    expect(w[0]!.key).toBe("shemos:5787");
    expect(w[2]).toMatchObject({ key: "vayigash:5787", start: "2026-12-15T15:39:42.000Z" });
  });

  it("finds a collection by key or by parsha label", () => {
    const w = buildCollectionWindowsR3(
      [...uploads, { parsha_key: "shemos", created_at: "2026-01-06T12:00:00Z" }],
      now,
    );
    expect(findCollectionIndex(w, "shemos:5786")).toBe(3);
    expect(findCollectionIndex(w, "shemos")).toBe(0);
    expect(findCollectionIndex(w, null)).toBe(0);
    expect(findCollectionIndex([], null)).toBe(-1);
  });
});

describe("R3 matched collection comparison", () => {
  it("compares the same elapsed time since each collection's first upload", () => {
    const w = buildCollectionWindowsR3(uploads, now);
    const c = matchedCollectionComparison(w, 0, now);
    expect(c.available).toBe(true);
    if (!c.available) return;
    const elapsed = now.getTime() - Date.parse("2026-12-29T06:35:55Z");
    expect(c.commonElapsedMs).toBe(elapsed);
    expect(c.prior).toEqual({
      start: "2026-12-23T10:10:55.000Z",
      end: new Date(Date.parse("2026-12-23T10:10:55Z") + elapsed).toISOString(),
    });
    expect(c.capped).toBe(false);
    expect(c.baselineKey).toBe("vayechi:5787");
  });

  it("is not the immediately preceding interval", () => {
    const w = buildCollectionWindowsR3(uploads, now);
    const c = matchedCollectionComparison(w, 0, now);
    if (!c.available) throw new Error("expected a baseline");
    expect(c.prior.end).not.toBe(w[0]!.start);
  });

  it("caps at the previous collection's length and says so", () => {
    const short = [
      { parsha_key: "a", created_at: "2026-12-01T00:00:00Z" },
      { parsha_key: "b", created_at: "2026-12-03T00:00:00Z" },
      { parsha_key: "c", created_at: "2026-12-04T00:00:00Z" },
    ];
    const at = new Date("2026-12-04T00:00:00Z");
    const w = buildCollectionWindowsR3(short, at);
    // "b" ran 1 day; after 2 days of "b"... use index 1 ("b") against "a" (2 days long): not capped.
    const mid = matchedCollectionComparison(w, 1, at);
    expect(mid.available && mid.capped).toBe(false);
    const later = new Date("2026-12-06T00:00:00Z");
    const w2 = buildCollectionWindowsR3(short, later);
    const c = matchedCollectionComparison(w2, 0, later);
    if (!c.available) throw new Error("expected a baseline");
    expect(c.commonElapsedMs).toBe(86_400_000);
    expect(c.capped).toBe(true);
    expect(c.current).toEqual({
      start: "2026-12-04T00:00:00.000Z",
      end: "2026-12-05T00:00:00.000Z",
    });
  });

  it("reports unavailable, never zero, when there is no baseline", () => {
    const w = buildCollectionWindowsR3(
      [{ parsha_key: "only", created_at: "2026-12-29T06:00:00Z" }],
      now,
    );
    expect(matchedCollectionComparison(w, 0, now)).toEqual({
      available: false,
      basis: "matched_elapsed_since_first_upload",
      reason: "no_previous_collection",
    });
    expect(matchedCollectionComparison(w, 5, now)).toMatchObject({
      available: false,
      reason: "unknown_collection",
    });
    const early = new Date("2026-12-29T06:00:00Z");
    const w2 = buildCollectionWindowsR3(uploads, early);
    expect(matchedCollectionComparison(w2, 0, early)).toMatchObject({
      available: false,
      reason: "no_elapsed_time",
    });
  });
});

// Owner decision 29 Dec 2026: at least 6 hours of shared time, else not available.
// First-upload times below are the real ones from the read-only history check of
// 29 Dec 2026 (evidence/verify_collections_q1_collections_2026-12-29.csv).
describe("R3 minimum shared time (6 hours)", () => {
  const real = [
    { parsha_key: "Ha'azinu", created_at: "2026-09-17T04:02:46.665Z", jewish_year: 5787 },
    { parsha_key: "Yom Kippur", created_at: "2026-09-17T04:05:00.360Z", jewish_year: 5787 },
    { parsha_key: "Sukkos", created_at: "2026-09-23T22:03:02.445Z", jewish_year: 5787 },
    { parsha_key: "Vayigash", created_at: "2026-12-15T15:39:42.177Z", jewish_year: 5787 },
    { parsha_key: "Vayechi", created_at: "2026-12-23T10:10:55.844Z", jewish_year: 5787 },
    { parsha_key: "Shemos", created_at: "2026-12-29T06:35:55.493Z", jewish_year: 5787 },
  ];
  const at = new Date("2026-12-29T20:30:00Z");

  it("is 6 hours", () => {
    expect(MIN_SHARED_TIME_MS).toBe(21_600_000);
  });

  it("Yom Kippur 5787 vs Ha'azinu 5787 (2 min 14 s shared) is not available, with no numbers", () => {
    const w = buildCollectionWindowsR3(real, at);
    const i = w.findIndex((x) => x.parsha === "Yom Kippur");
    const c = matchedCollectionComparison(w, i, at);
    expect(c).toEqual({
      available: false,
      basis: "matched_elapsed_since_first_upload",
      reason: "shared_time_below_minimum",
      baselineKey: w[i + 1]!.key,
      baselineParsha: "Ha'azinu",
      commonElapsedMs: 133_695,
      minimumMs: MIN_SHARED_TIME_MS,
    });
    expect(c).not.toHaveProperty("prior");
    expect(c).not.toHaveProperty("current");
    expect(comparisonUnavailableText(c)).toBe(
      "Comparison not available: less than 6 hours of shared time with Ha'azinu.",
    );
  });

  it("Shemos 5787 vs Vayechi 5787 (13 h 54 min shared) is shown", () => {
    const w = buildCollectionWindowsR3(real, at);
    const c = matchedCollectionComparison(w, 0, at);
    expect(c.available).toBe(true);
    if (!c.available) return;
    expect(c.baselineParsha).toBe("Vayechi");
    expect(c.commonElapsedMs).toBe(50_044_507);
    expect(Math.floor(c.commonElapsedMs / 60_000)).toBe(13 * 60 + 54);
    expect(comparisonUnavailableText(c)).toBeNull();
  });

  it("exactly 6 hours is shown; 1 ms less is not", () => {
    const start = Date.parse("2026-12-29T06:35:55.493Z");
    const exact = new Date(start + MIN_SHARED_TIME_MS);
    const w = buildCollectionWindowsR3(real, exact);
    const c = matchedCollectionComparison(w, 0, exact);
    expect(c.available).toBe(true);
    if (c.available) expect(c.commonElapsedMs).toBe(MIN_SHARED_TIME_MS);

    const justUnder = new Date(start + MIN_SHARED_TIME_MS - 1);
    const w2 = buildCollectionWindowsR3(real, justUnder);
    expect(matchedCollectionComparison(w2, 0, justUnder)).toMatchObject({
      available: false,
      reason: "shared_time_below_minimum",
      commonElapsedMs: MIN_SHARED_TIME_MS - 1,
    });
  });

  it("other unavailable reasons keep their own wording (helper returns null)", () => {
    expect(comparisonUnavailableText({ available: false, reason: "no_previous_collection" })).toBeNull();
    expect(comparisonUnavailableText(null)).toBeNull();
    expect(comparisonUnavailableText({ available: true })).toBeNull();
  });
});
