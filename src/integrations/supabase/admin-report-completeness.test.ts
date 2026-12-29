// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({
  ext: null as null | { from: (table: string) => unknown },
  cloud: null as null | { from: (table: string) => unknown },
}));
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
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => undefined }));
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.ext, getSupabaseForUser: () => state.ext }));
vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() { return state.cloud; },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: "owner@example.test", id: "u" } }, error: null }) } }),
}));

import * as api from "./api.functions";

const call = <T>(name: string, data: Record<string, unknown> = {}) =>
  (api as unknown as Record<string, (a: { data: unknown }) => Promise<T>>)[name]!({ data: { accessToken: "x".repeat(20), ...data } });

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T16:30:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const downloads = (count: number, at = (i: number) => NOW - 60_000 - i): FakeRow[] =>
  Array.from({ length: count }, (_, i) => ({
    id: i, created_at: iso(at(i)), publication_id: i === count - 1 ? "oldest" : "p1", publication_title: "Issue",
    city: "Passaic", region: "New Jersey", country: "US",
  }));

let ext: ReturnType<typeof fakeAnalyticsDb>;
let cloud: ReturnType<typeof fakeAnalyticsDb>;
function use(extTables: Record<string, FakeRow[]>, cloudTables: Record<string, FakeRow[]> = {}) {
  ext = fakeAnalyticsDb({ pdfs: [], ...extTables });
  cloud = fakeAnalyticsDb(cloudTables);
  state.ext = ext.client;
  state.cloud = cloud.client;
}

describe("admin download and traffic reports read every row", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
  });
  afterEach(() => vi.useRealTimers());

  it("Download analytics", async () => {
    use({ download_events: downloads(2_500), pdfs: [{ id: "oldest", title: "First issue", parsha_key: "Noach", jewish_year: 5787, created_at: iso(NOW - DAY) }] });
    const report = await call<{ total: number; parshas: string[] }>("adminDownloadStats", { days: 30 });
    expect(report.total).toBe(2_500);
    expect(report.parshas).toEqual(["Noach"]);
  });

  it("download feed counts today from midnight in New York", async () => {
    // 9pm Monday in New York, already Tuesday in UTC.
    vi.setSystemTime(Date.parse("2026-12-29T02:00:00.000Z"));
    const times = [
      "2026-12-29T01:00:00.000Z", // Monday 8pm
      "2026-12-28T05:00:00.000Z", // Monday midnight
      "2026-12-28T04:59:59.000Z", // Sunday, a second before
    ];
    use({ download_events: downloads(3, (i) => Date.parse(times[i]!)) });
    const feed = await call<{ totals: { today: number } }>("adminDownloadFeed");
    expect(feed.totals.today).toBe(2);
  });

  it("download audit charts and search", async () => {
    use({ download_events: downloads(2_500) });
    const charts = await call<{ series: Array<{ count: number }> }>("adminDownloadFeed", { days: 30 });
    expect(charts.series.reduce((sum, day) => sum + day.count, 0)).toBe(2_500);
    // The oldest download is the only one of its publication, far past row 1000.
    ext.tables.download_events![2_499]!.city = "Antwerp";
    const found = await call<{ events: unknown[] }>("adminDownloadFeed", { days: 30, search: "antwerp" });
    expect(found.events).toHaveLength(1);
  });

  it("downloads by minute", async () => {
    use({ download_events: downloads(2_500) });
    const report = await call<{ total: number }>("adminDownloadMinutes", { minutes: 60 });
    expect(report.total).toBe(2_500);
  });

  it("traffic sources", async () => {
    const views = Array.from({ length: 2_500 }, (_, i) => ({
      id: String(i).padStart(5, "0"), created_at: iso(NOW - 60_000 - i), session_id: `s${i}`, path: "/", referrer_host: null,
      utm_source: null, utm_medium: null, utm_campaign: null,
    }));
    const attributed = Array.from({ length: 1_500 }, (_, i) => ({
      id: String(i).padStart(5, "0"), created_at: iso(NOW - 60_000 - i), session_id: `s${i}`, referrer_host: null,
      utm_source: null, utm_medium: null, utm_campaign: null, landing_path: "/", source_path: "/",
    }));
    use({ page_views: views }, { download_attribution: attributed });
    const report = await call<{ funnel: { sessions: number; converted: number }; visits: { total: number }; downloads: { total: number } }>("adminTrafficSources", { days: 30 });
    expect(report.funnel).toMatchObject({ sessions: 2_500, converted: 1_500 });
    expect(report.visits.total).toBe(2_500);
    expect(report.downloads.total).toBe(1_500);
  });

  it.each([
    ["adminDownloadStats", "download_events"],
    ["adminDownloadFeed", "download_events"],
    ["adminDownloadMinutes", "download_events"],
    ["adminTrafficSources", "page_views"],
  ])("%s shows an error when a later page fails", async (name, table) => {
    const rows = table === "page_views"
      ? Array.from({ length: 1_500 }, (_, i) => ({ id: String(i), created_at: iso(NOW - 60_000 - i), session_id: `s${i}`, path: "/" }))
      : downloads(1_500);
    use({ [table]: rows }, { download_attribution: [] });
    ext.fail = (query) => (query.table === table && query.from === 1000 ? { message: "statement timeout" } : null);
    await expect(call(name, name === "adminDownloadMinutes" ? { minutes: 60 } : { days: 30 })).rejects.toThrow("statement timeout");
  });
});
