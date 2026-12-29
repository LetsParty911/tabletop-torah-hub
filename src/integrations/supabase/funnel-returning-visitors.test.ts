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

import { adminPhase1DashboardV2 } from "./phase1-dashboard-v2";

type Report = { totals: { uniqueVisitors: number; returningVisitors: number } };
const funnel = () =>
  (adminPhase1DashboardV2 as unknown as (a: { data: unknown }) => Promise<Report>)({
    data: { accessToken: "x".repeat(20), days: 7 },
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
  db = fakeAnalyticsDb({ analytics_events: events, subscribers: [] });
  state.client = db.client;
};

describe("funnel report: who counts as returning", () => {
  beforeEach(() => {
    n = 0;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
  });
  afterEach(() => vi.useRealTimers());

  it("finds a light visitor whose earlier events sit behind a heavy visitor's", async () => {
    const events: FakeRow[] = [];
    for (let i = 0; i < 1_500; i++) events.push(event("heavy", "old", NOW - 30 * DAY + i));
    events.push(event("light", "older", NOW - 29 * DAY));
    events.push(event("heavy", "now-1", NOW - DAY), event("light", "now-2", NOW - DAY), event("new", "now-3", NOW - DAY));
    use(events);
    const report = await funnel();
    expect(report.totals.uniqueVisitors).toBe(3);
    expect(report.totals.returningVisitors).toBe(2);
    // Each request drops the visitors already found, so a heavy visitor is read once.
    expect(db.queries.filter((q) => q.filters.some(([op, field]) => op === "lt" && field === "occurred_at")).length).toBeLessThanOrEqual(3);
  });

  it("shows an error when the earlier-visit check fails", async () => {
    use([event("a", "s", NOW - DAY)]);
    db.fail = (query) => (query.columns?.join() === "visitor_id" ? { message: "statement timeout" } : null);
    await expect(funnel()).rejects.toThrow("statement timeout");
  });
});
