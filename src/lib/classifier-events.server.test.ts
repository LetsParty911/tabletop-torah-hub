// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeError, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ client: null as null | { from: (table: string) => unknown } }));
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.client }));

import { loadEventsSince } from "./classifier-events.server";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T16:30:00.000Z");
const SINCE = new Date(NOW - 25 * DAY).toISOString();
const id = (n: number) => `e${String(n).padStart(7, "0")}`;
const row = (n: number, at: number): FakeRow => ({
  event_id: id(n), event_name: "page_view", occurred_at: new Date(at).toISOString(),
  visitor_id: `v${n % 7}`, session_id: `s${n % 31}`,
});
const timeout: FakeError = { code: "57014", message: "canceling statement due to statement timeout" };

let db: ReturnType<typeof fakeAnalyticsDb>;
const use = (rows: FakeRow[]) => {
  db = fakeAnalyticsDb({ analytics_events: rows });
  state.client = db.client;
};
/** What one sequential read of the whole range would return. */
const expected = (rows: FakeRow[]) =>
  rows
    .filter((r) => Date.parse(r["occurred_at"] as string) >= Date.parse(SINCE))
    .sort((a, b) =>
      Date.parse(a["occurred_at"] as string) - Date.parse(b["occurred_at"] as string) ||
      (a["event_id"] as string).localeCompare(b["event_id"] as string))
    .map((r) => r["event_id"]);
const loaded = async () => (await loadEventsSince(SINCE, NOW)).map((r) => r.event_id);

describe("loadEventsSince", () => {
  beforeEach(() => use([]));

  it("returns nothing for an empty range", async () => {
    expect(await loaded()).toEqual([]);
  });

  it("keeps every row once, in order, across slice and page edges", async () => {
    const start = Date.parse(SINCE);
    const rows: FakeRow[] = [];
    let n = 0;
    const add = (at: number) => rows.push(row(n++, at));
    add(start - 1); // before the range
    add(start); // first instant of the range
    for (let day = 1; day < 25; day += 3) for (const edge of [-1, 0, 1]) add(start + day * DAY + edge);
    for (let i = 0; i < 2_500; i++) add(start + 5 * DAY + 1234); // one instant, three pages
    for (let i = 0; i < 4_100; i++) add(NOW - 3 * DAY + (i % 900) * 7); // one very busy day
    add(NOW + 2 * DAY); // client clocks can run ahead
    use(rows);
    expect(await loaded()).toEqual(expected(rows));
  });

  it("reads at most three slices at once", async () => {
    use(Array.from({ length: 500 }, (_, i) => row(i, NOW - (i % 25) * DAY - 1000)));
    db.delayMs = 2;
    await loaded();
    expect(db.maxInFlight).toBe(3);
  });

  it("neither loses nor repeats a row when an older one arrives mid-load", async () => {
    const day = Date.parse(SINCE) + 4 * DAY;
    const rows = Array.from({ length: 2_400 }, (_, i) => row(i, day + 10_000 + i));
    use(rows);
    const original = expected(rows);
    let inserted = false;
    db.fail = (q) => {
      // Before the second page of the busy slice, a delayed event lands at its start.
      if (!inserted && q.from === 1000) {
        inserted = true;
        db.tables["analytics_events"]!.push(row(9_999, day + 1));
      }
      return null;
    };
    const got = await loaded();
    expect(inserted).toBe(true);
    expect(got).toEqual(original);
  });

  it("rejects the whole load when any page fails, stops asking, and works next time", async () => {
    use(Array.from({ length: 300 }, (_, i) => row(i, NOW - (i % 25) * DAY - 1000)));
    db.delayMs = 1;
    db.fail = (_q, index) => (index === 4 ? timeout : null);
    await expect(loadEventsSince(SINCE, NOW)).rejects.toThrow("statement timeout");
    await new Promise((r) => setTimeout(r, 20));
    expect(db.queries.length).toBeLessThanOrEqual(7);
    db.fail = null;
    expect(await loaded()).toHaveLength(300);
  });

  it("fails rather than returning part of an oversized history", async () => {
    let requests = 0;
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "gte", "lt", "order"]) chain[name] = () => chain;
    chain["range"] = () => {
      const n = requests++;
      return Promise.resolve({ error: null, data: Array.from({ length: 1000 }, (_, i) => row(n * 1000 + i, NOW - DAY)) });
    };
    state.client = { from: () => chain };
    await expect(loadEventsSince(SINCE, NOW)).rejects.toThrow("exceeds the supported report size");
    expect(requests).toBeLessThanOrEqual(253);
  });
});
