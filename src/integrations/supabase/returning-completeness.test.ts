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

import { adminPhase2ReturningAnalyticsV2 } from "./phase2-returning-analytics-v2";

type Report = { totals: { uniqueVisitors: number; returningVisitors: number }; rawEventCount: number; historicalEventCount: number };
const returning = (days = 90) =>
  (adminPhase2ReturningAnalyticsV2 as unknown as (a: { data: unknown }) => Promise<Report>)({
    data: { accessToken: "x".repeat(20), days },
  });

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T16:30:00.000Z");
let n = 0;
const event = (visitor: string, session: string, at: number): FakeRow => ({
  event_id: `e${String(n++).padStart(7, "0")}`, event_name: "human_signal", occurred_at: new Date(at).toISOString(), path: "/",
  visitor_id: visitor, session_id: session, device_type: "mobile", source_group: "Direct", referrer_host: null,
  user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband", city: "Passaic",
  region: "New Jersey", country: "US", metadata: {},
});

let db: ReturnType<typeof fakeAnalyticsDb>;
const use = (events: FakeRow[]) => {
  db = fakeAnalyticsDb({ analytics_events: events });
  state.client = db.client;
};

describe("returning-visitor report completeness", () => {
  beforeEach(() => {
    n = 0;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
  });
  afterEach(() => vi.useRealTimers());

  it("includes the newest visitors past the old 100,000 limit", async () => {
    const events: FakeRow[] = [];
    for (let i = 0; i < 100_000; i++) events.push(event(`v${i % 500}`, `s${i % 500}`, NOW - 10 * DAY + i));
    events.push(event("newest", "s-newest", NOW - DAY));
    use(events);
    const report = await returning();
    expect(report.rawEventCount).toBe(100_001);
    expect(report.totals.uniqueVisitors).toBe(501);
  }, 60_000);

  it("reads every earlier visit of the active visitors", async () => {
    const events: FakeRow[] = [];
    for (let i = 0; i < 1_500; i++) events.push(event("heavy", "old", NOW - 100 * DAY + i));
    events.push(event("light", "older", NOW - 99 * DAY));
    events.push(event("heavy", "now-1", NOW - DAY), event("light", "now-2", NOW - DAY));
    use(events);
    const report = await returning();
    expect(report.historicalEventCount).toBe(1_501);
    expect(report.totals.returningVisitors).toBe(2);
  });

  it("shows an error instead of a partial report when a later page fails", async () => {
    use(Array.from({ length: 2_500 }, (_, i) => event(`v${i}`, `s${i}`, NOW - DAY + i)));
    db.fail = (query) => (query.from === 2000 ? { message: "statement timeout" } : null);
    await expect(returning()).rejects.toThrow("statement timeout");
  });

  it("orders pages by time and event id so none can overlap", async () => {
    use([event("a", "s", NOW - DAY)]);
    await returning();
    expect(db.queries[0]!.orders).toEqual([["occurred_at", true], ["event_id", true]]);
  });
});
