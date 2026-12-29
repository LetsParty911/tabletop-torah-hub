// @vitest-environment node
/**
 * Where one reporting period ends and the next begins: New York midnight,
 * clock-change days, adjacent comparison periods, the newcomer week (Thursday
 * 6pm). The newcomer list's 25-day edge is in newcomer-compact.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ client: null as null | unknown }));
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

import { adminAnalyticsReport, adminDailyReport, adminSevenWeekAudience } from "./admin-analytics-canonical";
import { qualifyNewcomers, type NewcomerIdentity } from "@/lib/newcomer-qualification";
import type { SessionEventRow } from "@/lib/human-sessions";

type Call<T> = (a: { data: Record<string, unknown> }) => Promise<T>;
const call = <T,>(fn: unknown, data: Record<string, unknown> = {}) => (fn as Call<T>)({ data: { accessToken: "x".repeat(20), ...data } });

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
let n = 0;
/** One visit of one person, judged human, at a single moment. */
const visit = (who: string, at: string): FakeRow => ({
  event_id: `e${String(n++).padStart(4, "0")}`, event_name: "human_signal", occurred_at: at, path: "/",
  visitor_id: who, session_id: `${who}-${at}`, device_type: "mobile", source_group: "Direct", referrer_host: null,
  user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband", city: "Passaic",
  region: "New Jersey", country: "US", metadata: {},
});

let db: ReturnType<typeof fakeAnalyticsDb>;
const use = (events: FakeRow[], tables: Record<string, FakeRow[]> = {}) => {
  db = fakeAnalyticsDb({ analytics_events: events, pdfs: [], publications: [], ...tables });
  state.client = db.client;
};
const at = (now: string) => vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(now) });

beforeEach(() => {
  process.env.SUPABASE_URL = "http://cloud.invalid";
  process.env.SUPABASE_PUBLISHABLE_KEY = "test";
  process.env.ADMIN_EMAILS = "owner@example.test";
  n = 0;
});
afterEach(() => vi.useRealTimers());

describe("the seven-week audience begins at New York midnight", () => {
  it.each([
    // [when the report is opened, midnight of its first Sunday]
    ["an ordinary week", "2026-12-28T16:30:00.000Z", "2026-11-08T05:00:00.000Z"],
    ["the day clocks fall back", "2026-12-21T16:30:00.000Z", "2026-11-01T04:00:00.000Z"],
    ["the day clocks spring forward", "2026-04-28T16:30:00.000Z", "2026-03-08T05:00:00.000Z"],
  ])("%s", async (_, now, midnight) => {
    at(now);
    use([]);
    await call(adminSevenWeekAudience);
    const read = db.queries.find((q) => q.table === "analytics_events" && q.filters.some(([op]) => op === "lt"))!;
    expect(read.filters).toContainEqual(["gte", "occurred_at", midnight]);
  });
});

describe("a daily report holds exactly one New York day", () => {
  it("includes its own midnight and not the next one, on a 25-hour day", async () => {
    at("2026-11-03T17:00:00.000Z");
    use([
      visit("before", "2026-11-01T03:59:59.999Z"),
      visit("first-instant", "2026-11-01T04:00:00.000Z"),
      visit("last-instant", "2026-11-02T04:59:59.999Z"),
      visit("next-day", "2026-11-02T05:00:00.000Z"),
    ]);
    const report = await call<{ metrics: { people: number }; windowStart: string; windowEnd: string }>(adminDailyReport, { dayKey: "2026-11-01" });
    expect([report.windowStart, report.windowEnd]).toEqual(["2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"]);
    expect(report.metrics.people).toBe(2);
  });
});

describe("a period and the one before it", () => {
  it("meet without a gap or an overlap", async () => {
    const now = Date.parse("2026-12-28T16:30:00.000Z");
    at(iso(now));
    const start = now - 7 * DAY;
    use([visit("edge", iso(start)), visit("older", iso(start - 1)), visit("recent", iso(now - DAY))]);
    const result = await call<{
      windowStart: string;
      comparisonWindow: { start: string; end: string };
      report: { metrics: { people: number } };
      comparison: { people: number };
    }>(adminAnalyticsReport, { range: "7d" });
    expect(result.windowStart).toBe(iso(start));
    expect(result.comparisonWindow.end).toBe(iso(start));
    expect(result.report.metrics.people).toBe(2);
    expect(result.comparison.people).toBe(1);
  });
});

const WEEK_END = Date.parse("2026-12-24T23:00:00.000Z"); // Thursday 6pm in New York
const newcomer = (who: string, firstSeen: number): NewcomerIdentity => ({
  visitor_id: who, first_seen_at: iso(firstSeen), week_start_at: iso(WEEK_END - 7 * DAY), week_end_at: iso(WEEK_END),
  first_source_group: "Direct", first_utm_source: null, first_device: "mobile", first_city: null, first_region: null,
});

describe("the newcomer week ends on Thursday at 6pm", () => {
  it("counts a visit starting just before as the first week, and one at 6pm as later", () => {
    const first = WEEK_END - DAY;
    const events = [visit("a", iso(first)), visit("a", iso(WEEK_END - 1)), visit("a", iso(WEEK_END))] as unknown as SessionEventRow[];
    const [result] = qualifyNewcomers([newcomer("a", first)], events);
    expect(result).toMatchObject({ qualified_first_week_sessions: 2, qualified_later_week_sessions: 1 });
  });
});
