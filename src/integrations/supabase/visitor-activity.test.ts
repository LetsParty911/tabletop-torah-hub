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

import { adminVisitorActivity } from "./admin-analytics-canonical";

type Activity = {
  totals: Record<string, number>;
  visitors: Array<{ visitorId: string; pageviews: number; latestAcceptLanguage: string | null; ipVisitorIdCount: number; sessions: Array<{ confidence: string; timeline: unknown[] }> }>;
};
const activity = (range = "30d") =>
  (adminVisitorActivity as unknown as (a: { data: unknown }) => Promise<Activity>)({
    data: { accessToken: "x".repeat(20), range },
  });

const NOW = Date.parse("2026-12-28T16:30:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
let n = 0;
const event = (visitor: string, session: string, at: number, extra: Record<string, unknown> = {}): FakeRow => ({
  event_id: `e${String(n++).padStart(7, "0")}`, event_name: "page_view", occurred_at: iso(at), path: "/",
  visitor_id: visitor, session_id: session, device_type: "mobile", source_group: "Direct", referrer_host: null,
  user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband", city: "Passaic",
  region: "New Jersey", country: "US", metadata: {}, ip_address: "203.0.113.7", accept_language: "en-US",
  publication_id: null, publication_title: null, ...extra,
});

/** 150 visitors, newest first by number, plus one signup at the very oldest end. */
function history(total: number): FakeRow[] {
  const rows = [event("oldest", "s-oldest", NOW - 29 * 86_400_000, { event_name: "signup" })];
  for (let i = 0; rows.length < total; i++) {
    const visitor = i % 150;
    rows.push(event(`v${visitor}`, `s${visitor}`, NOW - 3_600_000 - visitor * 3_600_000 - Math.floor(i / 150) * 1000));
  }
  return rows;
}

let db: ReturnType<typeof fakeAnalyticsDb>;
const use = (events: FakeRow[]) => {
  db = fakeAnalyticsDb({ analytics_events: events, visitor_fingerprints: [] });
  state.client = db.client;
};

describe("Visitor Activity", () => {
  beforeEach(() => {
    n = 0;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
  });
  afterEach(() => vi.useRealTimers());

  it("counts every event in the range, past the old 40,000 limit", async () => {
    use(history(41_500));
    const report = await activity();
    expect(report.totals.eventsScanned).toBe(41_500);
    expect(report.totals.pageviews).toBe(41_499);
    expect(report.totals.signups).toBe(1);
    expect(report.totals.visitors).toBe(151);
    expect(report.totals.sessions).toBe(151);
    expect(report.visitors).toHaveLength(100);
    expect(report.visitors[0]!.visitorId).toBe("v0");
    expect(report.visitors.at(-1)!.visitorId).toBe("v99");
  }, 60_000);

  it("shows the full details of the visitors it lists, with addresses counted across everyone", async () => {
    use(history(3_000));
    const report = await activity();
    const first = report.visitors[0]!;
    expect(first.pageviews).toBeGreaterThan(1);
    expect(first.latestAcceptLanguage).toBe("en-US");
    expect(first.ipVisitorIdCount).toBe(151);
    expect(first.sessions[0]!.timeline).toHaveLength(first.pageviews);
    expect(report.visitors.reduce((sum, v) => sum + v.pageviews, 0)).toBeLessThan(report.totals.pageviews!);
  });

  it("counts an event once when new arrivals shift the pages during the load", async () => {
    use(history(2_500));
    let arrived = false;
    db.fail = (query) => {
      if (!arrived && query.table === "analytics_events" && query.from === 1000) {
        arrived = true;
        db.tables.analytics_events!.push(event("late", "s-late", NOW - 1000));
      }
      return null;
    };
    const report = await activity();
    expect(report.totals.eventsScanned).toBe(2_500);
  });

  it("shows an error instead of part of the range when a later page fails", async () => {
    use(history(2_500));
    db.fail = (query) => (query.from === 1000 ? { message: "statement timeout" } : null);
    await expect(activity()).rejects.toThrow("statement timeout");
  });

  it("reads each event once, newest first, when events sit where the range is cut", async () => {
    // 30 days in 6 parts: a cut near every 5 days, including both edges of the start.
    const rows: FakeRow[] = [];
    for (let part = 0; part < 6; part++)
      for (const offset of [0, 1, -1, 20_000]) {
        const at = NOW - 30 * 86_400_000 + part * (30 * 86_400_000 + 60_000) / 6 + offset;
        if (at >= NOW - 30 * 86_400_000) rows.push(event(`v${rows.length}`, `s${rows.length}`, at));
      }
    use(rows);
    const report = await activity();
    expect(report.totals.eventsScanned).toBe(rows.length);
    const newestFirst = [...rows].sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
    expect(report.visitors.map((v) => v.visitorId)).toEqual(newestFirst.map((r) => r.visitor_id));
  });

  it("still loads when the optional location columns are missing", async () => {
    use(history(50));
    db.missingColumns.add("geo_provider");
    const report = await activity("7d");
    expect(report.visitors.length).toBeGreaterThan(0);
  });
});
