// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeError } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ db: null as null | ReturnType<typeof fakeAnalyticsDb> }));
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
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.db!.client }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: "owner@example.test" } }, error: null }) } }),
}));

const NOW = Date.now();
const row = (n: number, extra: Record<string, unknown>) => ({
  event_id: `e${n}`, event_name: "page_view", occurred_at: new Date(NOW - 3_600_000 + n * 1000).toISOString(),
  visitor_id: "reader", session_id: "reader-visit", path: "/", device_type: "mobile", source_group: "Direct",
  referrer_host: null, user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband",
  city: "Passaic", region: "New Jersey", country: "US", metadata: {}, ...extra,
});
// One reader, and one owner device that only is_internal can tell apart.
const rows = [
  row(1, {}), row(2, { event_name: "human_signal" }),
  row(3, { visitor_id: "owner", session_id: "owner-visit", is_internal: true }),
  row(4, { visitor_id: "owner", session_id: "owner-visit", is_internal: true, event_name: "human_signal" }),
];
const token = { accessToken: "x".repeat(20) };
const timeout: FakeError = { code: "57014", message: "canceling statement due to statement timeout" };
const denied: FakeError = { code: "42501", message: "permission denied for table analytics_events" };

const reports = [
  { name: "Phase 1 dashboard", load: async () => (await import("./phase1-dashboard-v2")).adminPhase1DashboardV2 },
  { name: "Phase 2 returning", load: async () => (await import("./phase2-returning-analytics-v2")).adminPhase2ReturningAnalyticsV2 },
  { name: "main dashboard", load: async () => (await import("./admin-analytics-canonical")).adminAnalyticsReport },
] as const;

describe.each(reports)("$name column handling", ({ load }) => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW }); // identical windows on every call
    vi.resetModules(); // a new worker: nothing cached
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
    state.db = fakeAnalyticsDb({ analytics_events: rows });
  });
  const call = async () => {
    const report = (await load()) as unknown as (a: { data: unknown }) => Promise<unknown>;
    return () => report({ data: token });
  };
  const stable = (value: unknown) => JSON.parse(JSON.stringify(value));
  const eventSelects = () => state.db!.queries.filter((q) => q.table === "analytics_events" && q.columns?.includes("event_name"));

  it("reads every classifier column when all is well", async () => {
    const run = await call();
    await run();
    expect(eventSelects().length).toBeGreaterThan(0);
    for (const q of eventSelects()) expect(q.columns).toEqual(expect.arrayContaining(["is_internal", "as_organization"]));
  });

  it.each([["a timeout", timeout], ["refused access", denied]])(
    "fails visibly on %s, then recovers in the same worker",
    async (_label, error) => {
      const good = stable(await (await call())());
      vi.resetModules();
      const fresh = await call();
      state.db!.fail = (q) => (q.table === "analytics_events" ? error : null);
      await expect(fresh()).rejects.toThrow(error.message);
      state.db!.fail = null;
      state.db!.queries.length = 0;
      expect(stable(await fresh())).toEqual(good);
      for (const q of eventSelects()) expect(q.columns).toContain("is_internal");
    },
  );

  it("shows no counts when a column the classifier needs is missing", async () => {
    state.db!.missingColumns.add("is_internal");
    await expect((await call())()).rejects.toThrow("is_internal does not exist");
  });
});

describe("main dashboard optional columns", () => {
  beforeEach(() => {
    vi.resetModules();
    state.db = fakeAnalyticsDb({ analytics_events: rows });
  });
  it("leaves out a column confirmed missing and keeps every classifier column", async () => {
    state.db!.missingColumns.add("parsha");
    state.db!.missingColumns.add("geo_reliability");
    const { adminAnalyticsReport } = await import("./admin-analytics-canonical");
    await (adminAnalyticsReport as unknown as (a: { data: unknown }) => Promise<unknown>)({ data: token });
    const last = state.db!.queries.filter((q) => q.table === "analytics_events" && q.columns?.includes("event_name")).at(-1)!;
    expect(last.columns).not.toContain("parsha");
    expect(last.columns).not.toContain("geo_reliability");
    expect(last.columns).toEqual(expect.arrayContaining(["is_internal", "as_organization", "user_agent", "referrer_host", "path"]));
  });
});

describe("missingColumnName", () => {
  it("answers only for a confirmed missing column", async () => {
    const { missingColumnName } = await import("@/lib/missing-column");
    expect(missingColumnName({ code: "42703", message: "column analytics_events.parsha does not exist" })).toBe("parsha");
    expect(missingColumnName({ code: "PGRST204", message: "Could not find the 'parsha' column of 'analytics_events' in the schema cache" })).toBe("parsha");
    expect(missingColumnName(timeout)).toBeNull();
    expect(missingColumnName(denied)).toBeNull();
    expect(missingColumnName({ message: "fetch failed" })).toBeNull();
    expect(missingColumnName(null)).toBeNull();
  });
});
