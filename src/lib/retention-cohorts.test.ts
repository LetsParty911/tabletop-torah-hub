import { describe, expect, it } from "vitest";
import {
  computeCohorts,
  loadCompleteRetentionRows,
  RETENTION_MAX_ROWS,
  RETENTION_PAGE_SIZE,
  qualifiedRetentionTimelines,
  computeWeeklyLoyalty,
  DAY_MS,
  weekKey,
  type VisitorTimeline,
} from "./retention-cohorts";

const NOW = Date.parse("2026-03-01T12:00:00.000Z");
const OBSERVATION_START = NOW - 90 * DAY_MS;

function visitor(
  id: string,
  firstSessionDaysAgo: number,
  returnDaysAfter: number[] = [],
  hasPriorHistory = false,
): VisitorTimeline {
  const firstSession = NOW - firstSessionDaysAgo * DAY_MS;
  return {
    visitorId: id,
    firstSession,
    sessionStarts: [firstSession, ...returnDaysAfter.map((days) => firstSession + days * DAY_MS)],
    hasPriorHistory,
  };
}

const at = (window: "D1" | "D7" | "D30", timelines: VisitorTimeline[]) =>
  computeCohorts(timelines, OBSERVATION_START, NOW).find((c) => c.window === window)!;

describe("computeCohorts", () => {
  it("does not count extra events inside the same session as a return", () => {
    // Only one distinct session start, despite a heartbeat minutes later.
    const sameSession: VisitorTimeline = {
      visitorId: "same",
      firstSession: NOW - 40 * DAY_MS,
      sessionStarts: [NOW - 40 * DAY_MS],
    };
    expect(at("D1", [sameSession]).returned).toBe(0);
    expect(at("D7", [sameSession]).returned).toBe(0);
    expect(at("D30", [sameSession]).returned).toBe(0);
  });

  it("counts a day-2 return inside the cumulative 7-day window", () => {
    const d7 = at("D7", [visitor("a", 40, [2])]);
    expect(d7.eligible).toBe(1);
    expect(d7.returned).toBe(1);
  });

  it("does not count a day-8 return in the 7-day window", () => {
    const d7 = at("D7", [visitor("b", 40, [8])]);
    expect(d7.eligible).toBe(1);
    expect(d7.returned).toBe(0);
  });

  it("counts a day-10 return in the cumulative 30-day window", () => {
    const d30 = at("D30", [visitor("c", 40, [10])]);
    expect(d30.eligible).toBe(1);
    expect(d30.returned).toBe(1);
  });

  it("excludes immature visitors from the denominator", () => {
    const d7 = at("D7", [visitor("fresh", 2)]);
    expect(d7.eligible).toBe(0);
    expect(d7.immature).toBe(1);
  });

  it("excludes left-censored visitors with history before the observation period", () => {
    const flagged = visitor("flagged", 40, [2], true);
    const beforeWindow = { ...visitor("old", 40, [2]), firstSession: OBSERVATION_START - DAY_MS };
    const result = at("D7", [flagged, beforeWindow]);
    expect(result.eligible).toBe(0);
    expect(result.returned).toBe(0);
    expect(result.leftCensored).toBe(2);
  });

  it("suppresses the percentage under ten eligible visitors", () => {
    expect(at("D1", [visitor("a", 40, [1]), visitor("b", 40, [1])]).rate).toBeNull();

    const many = Array.from({ length: 12 }, (_, i) => visitor(`v${i}`, 40, i < 6 ? [1] : []));
    const rated = at("D1", many);
    expect(rated.eligible).toBe(12);
    expect(rated.rate).toBeCloseTo(0.5);
  });
});

describe("weekly loyalty", () => {
  it("counts distinct weeks of session activity", () => {
    const spread: VisitorTimeline = {
      visitorId: "spread",
      firstSession: NOW - 28 * DAY_MS,
      sessionStarts: [NOW - 28 * DAY_MS, NOW - 21 * DAY_MS, NOW - 14 * DAY_MS, NOW - 7 * DAY_MS],
    };
    const loyalty = computeWeeklyLoyalty([spread, visitor("once", 3)]);
    expect(loyalty.twoPlusWeeks).toBe(1);
    expect(loyalty.fourPlusWeeks).toBe(1);
    expect(loyalty.visitorsConsidered).toBe(2);
  });

  it("uses a stable Monday-based week key", () => {
    expect(weekKey(Date.parse("2026-03-01T12:00:00.000Z"))).toBe(
      weekKey(Date.parse("2026-02-23T00:00:00.000Z")),
    );
  });
});

describe("human-qualified retention timelines", () => {
  const row = (visitor_id: string, session_id: string, day: number, event_name = "publication_click", extra = {}) => ({
    visitor_id, session_id, event_name, occurred_at: new Date(NOW - (40 - day) * DAY_MS).toISOString(),
    device_type: "desktop", source_group: "Direct", ...extra,
  });

  it("counts real separate visits and excludes uncertain, automated and internal sessions", () => {
    const rows = [
      row("reader", "first", 0),
      row("reader", "first", 1, "heartbeat"),
      row("reader", "uncertain-return", 1, "page_view"),
      row("reader", "cloud-return", 2, "page_view", { as_organization: "Google Cloud" }),
      row("reader", "internal-return", 3),
      row("reader", "internal-return", 3, "heartbeat", { is_internal: true }),
      row("real-return", "initial", 0),
      row("real-return", "return", 1, "human_signal"),
      row("bot-only", "bot", 0, "page_view", { as_organization: "Microsoft Azure" }),
      row("uncertain-only", "uncertain", 0, "page_view"),
      row("qa-only", "qa", 0, "publication_click", { is_internal: true }),
    ];
    const snapshot = JSON.stringify(rows);
    const { timelines, trafficQuality } = qualifiedRetentionTimelines(rows);
    expect(timelines.map(t => t.visitorId).sort()).toEqual(["reader", "real-return"]);
    expect(timelines.find(t => t.visitorId === "reader")?.sessionStarts).toEqual([NOW - 40 * DAY_MS]);
    for (const window of ["D1", "D7", "D30"] as const) {
      expect(at(window, timelines).eligible).toBe(2);
      expect(at(window, timelines).returned).toBe(1);
      expect(at(window, timelines).rate).toBeNull();
    }
    expect(trafficQuality.suspected_automation).toBe(2);
    expect(trafficQuality.uncertain).toBe(2);
    expect(trafficQuality.internal_test).toBe(2);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  it("uses first qualified session, retains real corporate readers, and counts distinct weeks", () => {
    const { timelines } = qualifiedRetentionTimelines([
      row("corporate-reader", "passive", -2, "page_view", { as_organization: "Google Cloud" }),
      row("corporate-reader", "first", 0, "publication_click", { as_organization: "Google Cloud" }),
      row("corporate-reader", "return", 7, "publication_click", { as_organization: "Google Cloud" }),
      row("corporate-reader", "excluded", 14, "publication_click", { referrer_host: "lovable.dev" }),
    ]);
    expect(timelines).toEqual([{ visitorId: "corporate-reader", firstSession: NOW - 40 * DAY_MS,
      sessionStarts: [NOW - 40 * DAY_MS, NOW - 33 * DAY_MS] }]);
    expect(computeWeeklyLoyalty(timelines).twoPlusWeeks).toBe(1);
  });

  it("keeps legitimate multi-route browsing eligible when path evidence is available", () => {
    const { timelines } = qualifiedRetentionTimelines([
      row("browser", "navigation", 0, "page_view", { path: "/" }),
      row("browser", "navigation", 0.0002, "page_view", { path: "/archive" }),
      row("browser", "navigation", 0.0004, "page_view", { path: "/publications" }),
    ]);
    expect(timelines).toHaveLength(1);
    expect(timelines[0]?.sessionStarts).toHaveLength(1);
  });
});

describe("complete retention event window", () => {
  const generatePage = async (offset: number, limit: number) =>
    Array.from({ length: limit }, (_, i) => ({ event_id: String(offset + i) }));

  it("loads recent records beyond the former 60,000-row ceiling", async () => {
    const expected = 135_619;
    const rows = await loadCompleteRetentionRows(async () => expected, generatePage);
    expect(rows).toHaveLength(expected);
    expect(rows[0]?.event_id).toBe("0");
    expect(rows[60_000]?.event_id).toBe("60000");
    expect(rows[expected - 1]?.event_id).toBe(String(expected - 1));
  });

  it("returns a verified empty report without requesting pages", async () => {
    let requested = false;
    const rows = await loadCompleteRetentionRows(async () => 0, async () => {
      requested = true;
      return [];
    });
    expect(rows).toEqual([]);
    expect(requested).toBe(false);
  });

  it("rejects missing pages instead of showing a partial report", async () => {
    await expect(loadCompleteRetentionRows(async () => RETENTION_PAGE_SIZE + 2, async (offset, limit) =>
      generatePage(offset, offset === RETENTION_PAGE_SIZE ? limit - 1 : limit),
    )).rejects.toThrow("incomplete event page");
  });

  it("rejects duplicate event identities across pages", async () => {
    await expect(loadCompleteRetentionRows(async () => RETENTION_PAGE_SIZE + 1, async (offset, limit) =>
      generatePage(offset === RETENTION_PAGE_SIZE ? 0 : offset, limit),
    )).rejects.toThrow("inconsistent event pagination");
  });

  it("rejects an event without an identity", async () => {
    await expect(loadCompleteRetentionRows(async () => 1, async () => [{ event_id: "" }]))
      .rejects.toThrow("inconsistent event pagination");
  });

  it("rejects a changing count during loading", async () => {
    let calls = 0;
    await expect(loadCompleteRetentionRows(async () => ++calls, generatePage))
      .rejects.toThrow("history changed");
  });

  it("refuses an oversized window without loading misleading partial results", async () => {
    let requested = false;
    await expect(loadCompleteRetentionRows(async () => RETENTION_MAX_ROWS + 1, async () => {
      requested = true;
      return [];
    })).rejects.toThrow("safe processing capacity");
    expect(requested).toBe(false);
  });

  it("rejects unavailable or invalid counts", async () => {
    for (const count of [NaN, -1, 1.5]) {
      await expect(loadCompleteRetentionRows(async () => count, generatePage))
        .rejects.toThrow("full event count");
    }
  });

  it("propagates database page errors rather than returning partial records", async () => {
    await expect(loadCompleteRetentionRows(async () => RETENTION_PAGE_SIZE + 1, async (offset, limit) => {
      if (offset !== 0) throw new Error("database read failed");
      return generatePage(offset, limit);
    })).rejects.toThrow("database read failed");
  });
});
