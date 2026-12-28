// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ client: null as null | { from: (table: string) => unknown } }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (x: unknown) => x;
    const api = {
      inputValidator(v: (x: unknown) => unknown) { validate = v; return api; },
      handler(fn: (a: unknown) => unknown) { return async (a: { data: unknown }) => fn({ data: validate(a.data) }); },
    };
    return api;
  },
}));
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.client }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: "owner@example.test" } }, error: null }) } }),
}));

import { publishingWeekStart } from "@/lib/newcomer-data.server";
import { adminNewcomerCohorts } from "./admin-analytics-canonical";

type Week = { weekStart: string; weekEnd: string | null; rawNew: number; qualifiedNew: number; returningLater: number; withPdfClick: number };
const card = () =>
  (adminNewcomerCohorts as unknown as (a: { data: unknown }) => Promise<{ weeks: Week[] }>)({
    data: { accessToken: "x".repeat(20) },
  });

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T16:30:00.000Z");
// Weeks start Thursday 6pm in New York (23:00 UTC in December).
const WEEK = Date.parse("2026-12-24T23:00:00.000Z");
const weekStart = (back: number) => WEEK - back * 7 * DAY;
const iso = (ms: number) => new Date(ms).toISOString();

const identity = (visitor: string, weeksBack: number, firstSeen = weekStart(weeksBack) + 3_600_000): FakeRow => ({
  visitor_id: visitor, first_seen_at: iso(firstSeen), week_start_at: iso(weekStart(weeksBack)),
  week_end_at: iso(weekStart(weeksBack) + 7 * DAY), first_source_group: "Direct", first_utm_source: null,
  first_device: "mobile", first_city: "Passaic", first_region: "New Jersey",
});
let n = 0;
const event = (visitor: string, session: string, at: number, extra: Record<string, unknown> = {}): FakeRow => ({
  event_id: `e${String(n++).padStart(6, "0")}`, event_name: "human_signal", occurred_at: iso(at), path: "/",
  visitor_id: visitor, session_id: session, device_type: "mobile", source_group: "Direct", referrer_host: null,
  user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband", city: "Passaic",
  region: "New Jersey", country: "US", metadata: {}, ...extra,
});

let db: ReturnType<typeof fakeAnalyticsDb>;
const use = (identities: FakeRow[], events: FakeRow[]) => {
  db = fakeAnalyticsDb({ analytics_newcomer_cohorts_v1: identities, analytics_events: events });
  state.client = db.client;
};
const eventReads = () => db.queries.filter((q) => q.table === "analytics_events");

describe("newcomer card loading", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
    n = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("reads no events when there are no newcomers", async () => {
    use([], [event("old", "old-visit", NOW - DAY)]);
    expect((await card()).weeks.map((w) => [w.weekStart, w.rawNew])).toEqual([[iso(weekStart(0)), 0]]);
    expect(eventReads()).toHaveLength(0);
  });

  it("shows the week now running, empty, before its first newcomer", async () => {
    const firstShown = weekStart(2) + 3_600_000;
    use(
      [identity("w1", 1), identity("w2", 2, firstShown), identity("w3", 3)],
      [event("w1", "b", weekStart(1) + 3_700_000), event("w3", "d", weekStart(3) + 3_700_000)],
    );
    const { weeks } = await card();
    expect(weeks.map((w) => [w.weekStart, w.weekEnd, w.rawNew, w.qualifiedNew])).toEqual([
      [iso(weekStart(0)), iso(weekStart(0) + 7 * DAY), 0, 0],
      [iso(weekStart(1)), iso(weekStart(0)), 1, 1],
      [iso(weekStart(2)), iso(weekStart(1)), 1, 0],
    ]);
    // The week that dropped off the card is not read for.
    expect(eventReads()[0]!.filters).toContainEqual(["gte", "occurred_at", iso(firstShown - DAY)]);
  });

  it.each([
    ["Thursday just before 6pm", "2026-12-31T22:59:59.999Z", "2026-12-24T23:00:00.000Z"],
    ["Thursday at 6pm", "2026-12-31T23:00:00.000Z", "2026-12-31T23:00:00.000Z"],
    ["a week the clocks spring forward in", "2027-03-16T12:00:00.000Z", "2027-03-11T23:00:00.000Z"],
    ["the week after that", "2027-03-18T22:00:00.000Z", "2027-03-18T22:00:00.000Z"],
    ["after the clocks fall back", "2026-11-05T23:00:00.000Z", "2026-11-05T23:00:00.000Z"],
  ])("starts the publishing week at 6pm New York time: %s", (_name, now, start) => {
    expect(iso(publishingWeekStart(Date.parse(now)))).toBe(start);
  });

  it("shows the three newest weeks and reads from a day before their first newcomer", async () => {
    const firstShown = weekStart(2) + 3_600_000;
    use(
      [identity("w0", 0), identity("w1", 1), identity("w2", 2, firstShown), identity("w3", 3)],
      [
        event("w0", "a", weekStart(0) + 3_700_000),
        event("w1", "b", weekStart(1) + 3_700_000),
        event("w1", "b-later", weekStart(0) + DAY),
        // A visit that began before the newcomer's first counted event: judged as a whole.
        event("w2", "c", firstShown - 3_600_000, { is_internal: true }),
        event("w2", "c", firstShown),
        event("w3", "d", weekStart(3) + 3_700_000),
      ],
    );
    const { weeks } = await card();
    expect(weeks.map((w) => [w.weekStart, w.rawNew, w.qualifiedNew, w.returningLater])).toEqual([
      [iso(weekStart(0)), 1, 1, 0],
      [iso(weekStart(1)), 1, 1, 1],
      [iso(weekStart(2)), 1, 0, 0], // the internal event sets the whole visit aside
    ]);
    expect(eventReads()[0]!.filters).toContainEqual(["gte", "occurred_at", iso(firstShown - DAY)]);
  });

  it("never reads further back than 25 days", async () => {
    use([identity("a", 0), identity("b", 1), identity("c", 3, NOW - 24.5 * DAY)], []);
    await card();
    expect(eventReads()[0]!.filters).toContainEqual(["gte", "occurred_at", iso(NOW - 25 * DAY)]);
  });

  it("lists each newcomer once when another arrives between identity pages", async () => {
    const list = Array.from({ length: 1_500 }, (_, i) => identity(`v${i}`, 0, weekStart(0) + 1000 + i));
    use(list, []);
    db.fail = (q) => {
      if (q.table === "analytics_newcomer_cohorts_v1" && q.from === 1000)
        db.tables["analytics_newcomer_cohorts_v1"]!.push(identity("late", 0, NOW - 1000));
      return null;
    };
    const { weeks } = await card();
    expect(weeks[0]!.rawNew).toBe(1_500);
  });

  it.each(["analytics_newcomer_cohorts_v1", "analytics_events"])("shows an error, not part of the card, when %s fails", async (table) => {
    use([identity("a", 0)], [event("a", "a-visit", weekStart(0) + 3_700_000)]);
    db.fail = (q) => (q.table === table ? { message: "connection lost" } : null);
    await expect(card()).rejects.toThrow("connection lost");
    db.fail = null;
    expect((await card()).weeks[0]!.qualifiedNew).toBe(1);
  });

  it("fails instead of silently cutting the newcomer list", async () => {
    let requests = 0;
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "gte", "order"]) chain[name] = () => chain;
    chain["range"] = (from: number) => {
      requests++;
      return Promise.resolve({ error: null, data: Array.from({ length: 1000 }, (_, i) => identity(`v${from + i}`, 0)) });
    };
    state.client = {
      from: () => chain,
      rpc: async () => ({ data: null, error: { code: "PGRST202", message: "function not found" } }),
    } as never;
    await expect(card()).rejects.toThrow("Newcomer list exceeds");
    expect(requests).toBe(12);
  });
});
