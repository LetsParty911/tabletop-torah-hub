// @vitest-environment node
/**
 * Every report that applies the visit rules must reach the same verdict on the
 * same visit. Each report runs against one set of visits; the verdicts it
 * reaches with the rows and columns it loads itself are recorded and compared.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({
  client: null as null | { from: (table: string) => unknown },
  calls: [] as Array<{ humans: Set<string>; seen: Set<string> }>,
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
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.client }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: "owner@example.test" } }, error: null }) } }),
}));
vi.mock("@/lib/human-sessions", async (original) => {
  const real = await original<typeof import("@/lib/human-sessions")>();
  return {
    ...real,
    classifySessions: (...args: Parameters<typeof real.classifySessions>) => {
      const result = real.classifySessions(...args);
      state.calls.push({ humans: result.humanIds, seen: new Set(result.confidence.keys()) });
      return result;
    },
  };
});

const NOW = Date.parse("2026-12-28T16:30:00.000Z");
const START = NOW - 2 * 3_600_000;
let n = 0;
const rows: FakeRow[] = [];
function visit(name: string, extra: Record<string, unknown>, events: Array<[string, Record<string, unknown>?]>) {
  // Every visit also saw a song card, so the song report loads all of them.
  [...events, ["song_impression"] as [string]].forEach(([event_name, more]: [string, Record<string, unknown>?], i) => {
    rows.push({
      event_id: `e${String(n++).padStart(4, "0")}`, event_name, occurred_at: new Date(START + i * 20).toISOString(),
      path: `/${i % 2 ? "archive" : ""}`, visitor_id: `v-${name}`, session_id: name, device_type: "mobile",
      source_group: "WhatsApp", referrer_host: null, user_agent: "Mozilla/5.0", is_internal: false,
      as_organization: "Example Broadband", city: "Passaic", region: "New Jersey", country: "US",
      utm_source: "whatsapp", utm_content: "st", metadata: {}, ...extra, ...more,
    });
  });
}
const tap = (i: number): [string, Record<string, unknown>] => [
  "publication_click", { metadata: { action: "open_pdf", action_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` } },
];
visit("reader", {}, [["page_view"], ["human_signal"]]);
visit("owner-device", { is_internal: true }, [["page_view"], ["human_signal"], ["download"]]);
visit("des-moines", { as_organization: "Microsoft Corporation", city: "Des Moines", region: "Iowa" }, [["page_view"], ["human_signal"], tap(900)]);
visit("burst", { device_type: "desktop" }, [["page_view"], ...Array.from({ length: 12 }, (_, i) => tap(i))]);
visit("alibaba-passive", { as_organization: "Alibaba Cloud - US" }, [["page_view"], ["human_signal"], ["scroll_depth"]]);
visit("alibaba-download", { as_organization: "Alibaba Cloud - US" }, [["page_view"], ["download"]]);
visit("relay-reader", { as_organization: "Cloudflare, Inc." }, [
  ["page_view"], ["page_view", { path: "/archive", occurred_at: new Date(START + 20_000).toISOString() }], ["human_signal"],
  ["scroll_depth"], ["heartbeat", { occurred_at: new Date(START + 35_000).toISOString() }],
]);
visit("builder-check", { as_organization: "Lovable Sandbox" }, [["page_view"], ["human_signal"]]);
// The one intended difference: playing a song is a deliberate action for the song report only.
visit("song-only", {}, [["page_view"], ["song_play_click"]]);

const COUNTED = ["alibaba-download", "reader", "relay-reader"];
const ALL = [...new Set(rows.map((r) => r["session_id"] as string))].sort();
const token = { accessToken: "x".repeat(20) };

const tables = () => ({
  analytics_events: rows.map((r) => ({ ...r })),
  // Two collections, so the collection reports have a finished window to read.
  pdfs: [
    { parsha_key: "vayigash", created_at: new Date(START - 86_400_000).toISOString() },
    { parsha_key: "vayechi", created_at: new Date(START + 86_400_000).toISOString() },
  ],
  analytics_newcomer_cohorts_v1: ALL.map((s) => ({
    visitor_id: `v-${s}`, first_seen_at: new Date(START).toISOString(), week_start_at: "2026-12-24T23:00:00.000Z",
    week_end_at: "2026-12-31T23:00:00.000Z", first_source_group: "WhatsApp", first_utm_source: "whatsapp",
    first_device: "mobile", first_city: "Passaic", first_region: "New Jersey",
  })),
  whatsapp_group_link_hits: [],
  notification_schedule_state: [{ key: "engaged_ingest_cursor", value: new Date(START - 1000).toISOString() }],
  engaged_visitor_alert_queue: ALL.map((s) => ({ session_id: s, created_at: new Date(START).toISOString(), trigger_event_name: "human_signal" })),
  notification_outbox: [] as FakeRow[],
});

const canonical = () => import("./admin-analytics-canonical") as Promise<Record<string, any>>;
// Some reports only read finished periods, so they run a few days later.
const LATER: Record<string, number> = { "daily report": 1, "collection traffic": 4, "collection report": 4, engagement: 4 };
const reports: Array<[string, () => Promise<unknown>]> = [
  ["dashboard", async () => (await canonical())["adminAnalyticsReport"]({ data: { ...token, range: "7d" } })],
  ["collection traffic", async () => (await canonical())["adminCanonicalCollectionTraffic"]({ data: token })],
  ["since last", async () => (await canonical())["adminCanonicalSinceLast"]({ data: { ...token, since: new Date(START - 1000).toISOString() } })],
  ["visitor activity", async () => (await canonical())["adminVisitorActivity"]({ data: { ...token, range: "24h" } })],
  ["daily report", async () => (await canonical())["adminDailyReport"]({ data: token })],
  ["collection report", async () => (await canonical())["adminCollectionReport"]({ data: token })],
  ["retention", async () => (await canonical())["adminRetentionCohorts"]({ data: token })],
  ["seven-week audience", async () => (await canonical())["adminSevenWeekAudience"]({ data: token })],
  ["tracking health", async () => (await canonical())["adminAnalyticsHealth"]({ data: token })],
  ["newcomers", async () => (await canonical())["adminNewcomerCohorts"]({ data: token })],
  ["engagement", async () => (await canonical())["adminEngagementReport"]({ data: token })],
  ["phase 1", async () => ((await import("./phase1-dashboard-v2")) as any).adminPhase1DashboardV2({ data: token })],
  ["phase 2", async () => ((await import("./phase2-returning-analytics-v2")) as any).adminPhase2ReturningAnalyticsV2({ data: token })],
  ["songs", async () => ((await import("./song-analytics")) as any).adminSongAnalytics({ data: token })],
  ["WhatsApp links", async () => ((await import("./whatsapp-link-analytics")) as any).adminWhatsAppLinkAnalytics({
    data: { ...token, start: new Date(START - 1000).toISOString(), end: new Date(NOW).toISOString() } })],
  ["alert qualification", async () => (await import("@/lib/notifications/dispatch.server")).ingestEngaged()],
];

describe("one visit, one verdict, in every report", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    process.env.SUPABASE_URL = "http://cloud.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    process.env.ADMIN_EMAILS = "owner@example.test";
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")));
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(reports)("%s", async (name, run) => {
    vi.setSystemTime(NOW + (LATER[name] ?? 0) * 86_400_000);
    state.client = fakeAnalyticsDb(tables()).client;
    state.calls.length = 0;
    await run();
    const seen = new Set(state.calls.flatMap((c) => [...c.seen]));
    expect([...seen].sort()).toEqual(ALL);
    const counted = name === "songs" ? [...COUNTED, "song-only"] : COUNTED;
    for (const call of state.calls)
      expect([...call.humans].sort()).toEqual([...call.seen].filter((s) => counted.includes(s)).sort());
  });
});
