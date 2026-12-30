import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CLASSIFIER_COLUMNS,
  classifySessions,
  hasOpenPdfBurst,
  withClassifierColumns,
  type SessionEventRow,
} from "./human-sessions";
import { qualifyNewcomers, type NewcomerIdentity } from "./newcomer-qualification";
import { openPdfClicksForReport } from "./open-pdf-clicks";

const T0 = Date.parse("2026-12-10T15:00:00.000Z");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Extra = Partial<SessionEventRow> & { ms?: number; sid?: string; vid?: string };
function ev(event_name: string, { ms = 0, sid = "s1", vid = "v1", ...rest }: Extra = {}): SessionEventRow {
  return {
    event_name, occurred_at: new Date(T0 + ms).toISOString(), path: "/", visitor_id: vid, session_id: sid,
    device_type: "desktop", source_group: "Direct", referrer_host: null, user_agent: "Mozilla/5.0",
    is_internal: false, as_organization: "Example Broadband", city: "Passaic", region: "New Jersey",
    country: "US", metadata: {}, ...rest,
  };
}
const tap = (n: number, ms: number, extra: Extra = {}) =>
  ev("publication_click", { ms, metadata: { action: "open_pdf", action_id: uuid(n) }, ...extra });
const taps = (count: number, gapMs: number, extra: Extra = {}) =>
  Array.from({ length: count }, (_, i) => tap(i, i * gapMs, extra));
const label = (rows: SessionEventRow[], sid = "s1") => classifySessions(rows).confidence.get(sid);
const counted = (rows: SessionEventRow[], sid = "s1") => classifySessions(rows).humanIds.has(sid);

describe("Open PDF burst rule", () => {
  it("sets aside 10 different taps in one second with no human signal", () => {
    const rows = taps(25, 80);
    expect(label(rows)).toBe("uncertain");
    expect(classifySessions(rows).openPdfBursts.has("s1")).toBe(true);
    expect(openPdfClicksForReport(rows as never, classifySessions(rows).humanIds)).toMatchObject({ total: 0 });
  });
  it("treats the one-second window as inclusive", () => {
    expect(hasOpenPdfBurst([0, 1, 2, 3, 4, 5, 6, 7, 8, 1000])).toBe(true);
    expect(hasOpenPdfBurst([0, 1, 2, 3, 4, 5, 6, 7, 8, 1001])).toBe(false);
  });
  it("keeps 9 taps, slower taps, long visits and visits with a human signal", () => {
    expect(counted(taps(9, 50))).toBe(true);
    expect(counted(taps(12, 150))).toBe(true);
    expect(counted([...taps(12, 50), ev("heartbeat", { ms: 20_000 })])).toBe(true);
    expect(counted([...taps(12, 50), ev("human_signal", { ms: 10 })])).toBe(true);
  });
  it("ignores taps without a valid action ID", () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      ev("publication_click", { ms: i, metadata: { action: "open_pdf", action_id: i % 2 ? "" : `not-an-id-${i}` } }));
    expect(counted(rows)).toBe(true);
  });
  it("rounds the visit length to whole seconds at the 3 second limit", () => {
    const until = (ms: number) => [...taps(10, 20), ev("page_view", { ms })];
    expect(counted(until(3_499))).toBe(false);
    expect(counted(until(3_500))).toBe(true);
  });
  it("counts a repeated delivery of one tap once", () => {
    expect(counted(Array.from({ length: 30 }, (_, i) => tap(1, i * 10)))).toBe(true);
  });
  it("does not add two visitors together", () => {
    const rows = [...taps(5, 20), ...Array.from({ length: 5 }, (_, i) => tap(100 + i, i * 20, { vid: "v2" }))];
    expect(counted(rows)).toBe(true);
  });
  it("affects only the burst visit, not the same browser's other visits", () => {
    const rows = [...taps(15, 50), ev("page_view", { sid: "s2", ms: 3_600_000 }), ev("human_signal", { sid: "s2", ms: 3_601_000 })];
    expect(counted(rows, "s1")).toBe(false);
    expect(counted(rows, "s2")).toBe(true);
  });
  it("still applies when a report treats extra events as deliberate", () => {
    const rows = [...taps(15, 50), ev("song_play_click", { ms: 900 })];
    expect(classifySessions(rows, { extraIntent: new Set(["song_play_click"]) }).humanIds.has("s1")).toBe(false);
  });
});

describe("owner-excluded network location", () => {
  const dsm = { city: "Des Moines", region: "Iowa", country: "US", as_organization: "Microsoft Corporation" };
  it("is set aside even with a tap, and an owner device still reads as internal", () => {
    expect(label([tap(1, 0, dsm), ev("human_signal", dsm)])).toBe("suspected_automation");
    expect(label([tap(1, 0, { ...dsm, is_internal: true })])).toBe("internal_test");
  });
  it("needs all four values to match", () => {
    expect(counted([tap(1, 0, { ...dsm, as_organization: "Mediacom" })])).toBe(true);
    expect(counted([tap(1, 0, { ...dsm, city: "Boydton", region: "Virginia" })])).toBe(true);
    expect(counted([tap(1, 0, { ...dsm, country: "CA" })])).toBe(true);
  });
});

describe("mobile, VPN and relay readers", () => {
  const relay = { device_type: "mobile", as_organization: "Cloudflare, Inc." };
  const reading = (extra: Extra) => [
    ev("page_view", extra), ev("page_view", { ...extra, path: "/archive", ms: 20_000 }),
    ev("human_signal", { ...extra, ms: 1_000 }), ev("scroll_depth", { ...extra, ms: 5_000 }),
    ev("heartbeat", { ...extra, ms: 35_000 }),
  ];
  it("counts a phone behind a privacy relay that shows full reading activity", () => {
    expect(label(reading(relay))).toBe("likely_human");
  });
  it("does not count it on a thinner signal or on a computer", () => {
    expect(counted(reading(relay).filter((r) => r.event_name !== "scroll_depth"))).toBe(false);
    expect(counted(reading({ ...relay, device_type: "desktop" }))).toBe(false);
  });
  it("counts ordinary phone and VPN visits with a human signal", () => {
    for (const org of ["T-Mobile USA", "Verizon Wireless", "NordVPN", "M247 Europe"])
      expect(counted([ev("page_view", { as_organization: org, device_type: "mobile" }), ev("human_signal", { as_organization: org, device_type: "mobile" })])).toBe(true);
  });
  it("counts an Alibaba Cloud visit only when something deliberate was done", () => {
    const org = { as_organization: "Alibaba Cloud - US" };
    const passive = [ev("page_view", org), ev("human_signal", { ...org, ms: 10 }), ev("scroll_depth", { ...org, ms: 20 })];
    expect(counted(passive)).toBe(false);
    expect(counted([...passive, ev("download", { ...org, ms: 30 })])).toBe(true);
  });
  it("treats Alibaba Cloud as cloud hosting", () => {
    expect(label([ev("page_view", { as_organization: "Alibaba Cloud LLC" })])).toBe("suspected_automation");
  });
});

describe("newcomer card", () => {
  const cohort = (visitor_id: string): NewcomerIdentity => ({
    visitor_id, first_seen_at: new Date(T0).toISOString(), week_start_at: new Date(T0 - 86_400_000).toISOString(),
    week_end_at: new Date(T0 + 6 * 86_400_000).toISOString(), first_source_group: "Direct", first_utm_source: null,
    first_device: "desktop", first_city: null, first_region: null,
  });
  it("uses the shared rule for visits and actions", () => {
    const week = 7 * 86_400_000;
    const rows = [
      ...taps(15, 50, { sid: "burst", vid: "bot" }),
      tap(200, 0, { sid: "first", vid: "reader" }),
      ev("download", { sid: "first", vid: "reader", ms: 1_000 }),
      ev("download", { sid: "first", vid: "reader", ms: 2_000, is_internal: false }),
      ev("human_signal", { sid: "later", vid: "reader", ms: week }),
    ];
    const [bot, reader] = qualifyNewcomers([cohort("bot"), cohort("reader")], rows);
    expect(bot).toMatchObject({ qualified_in_first_week: false, open_pdf_clicks: 0, publication_clicks: 0 });
    expect(reader).toMatchObject({
      qualified_in_first_week: true, qualified_first_week_sessions: 1, qualified_later_week_sessions: 1,
      publication_clicks: 1, open_pdf_clicks: 1, download_requests: 2,
    });
  });
});

describe("every report loads what the rule reads", () => {
  it("lists every field the classifier touches", () => {
    const seen = new Set<string>();
    const rows = [...taps(3, 10), ...["page_view", "heartbeat", "scroll_depth", "human_signal", "download"].map((n) => ev(n))]
      .map((row) => new Proxy(row, { get: (t, p) => (seen.add(String(p)), Reflect.get(t, p)) }));
    classifySessions(rows);
    // The last two are not database columns: only combined rows carry them.
    const known = [...CLASSIFIER_COLUMNS, "event_count", "last_occurred_at"] as readonly string[];
    expect([...seen].filter((f) => !known.includes(f))).toEqual([]);
  });

  it("adds the classifier columns once to a report's own", () => {
    const list = withClassifierColumns("event_id, path").split(", ");
    expect(list).toEqual([...new Set(list)]);
    for (const c of ["event_id", ...CLASSIFIER_COLUMNS]) expect(list).toContain(c);
  });

  const source = (path: string) => readFileSync(path, "utf8");

  it.each([
    "src/integrations/supabase/song-analytics.ts",
    "src/integrations/supabase/phase1-dashboard-v2.ts",
    "src/integrations/supabase/phase2-returning-analytics-v2.ts",
    "src/lib/classifier-events.server.ts",
  ])("%s builds its event list from the shared columns", (path) => {
    expect(source(path)).toContain("withClassifierColumns(");
  });

  it("the engaged-reader alert loads through the shared session loader", () => {
    const text = source("src/lib/notifications/dispatch.server.ts");
    expect(text).toContain("loadSessionEvents(");
    expect(text).not.toMatch(/from\(\s*["']analytics_events["']/);
  });

  it("the main dashboard's three event loaders include them", () => {
    const text = source("src/integrations/supabase/admin-analytics-canonical.ts");
    const constant = (name: string) => text.match(new RegExp(`const ${name} =\\s*\\n?\\s*"([^"]+)"`))![1]!;
    const main = `${constant("BASE_COLUMNS")}, ${constant("EXTRA_COLUMNS")}`.split(", ");
    for (const c of CLASSIFIER_COLUMNS) expect(main).toContain(c);
    expect(text).toContain('["event_id", ...CLASSIFIER_COLUMNS]');
    expect(text).toContain("const VISITOR_SELECT_BASE = withClassifierColumns(");
  });

  it("no report takes its verdict from the database view", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
      });
    for (const path of files("src"))
      expect(source(path), path).not.toMatch(/from\(\s*["']analytics_sessions_classified["']/);
  });
});


describe("rapid passive start qualification", () => {
  const rapid = (extra: Extra = {}) => [ev("session_start", extra), ev("page_view", {...extra, ms: 1}), ev("human_signal", {...extra, ms: 11}), ev("scroll_depth", {...extra, ms: 14})];
  it("sets aside the observed 14ms pattern without deleting rows", () => {
    const r = classifySessions(rapid());
    expect(r.confidence.get("s1")).toBe("uncertain");
    expect(r.humanIds.has("s1")).toBe(false);
    expect(r.sessions.get("s1")?.events).toBe(4);
  });
  it("protects subsequent deliberate activity, longer reading, and mobile readers", () => {
    expect(counted([...rapid(), ev("publication_click", {ms: 50})])).toBe(true);
    expect(counted([...rapid(), ev("heartbeat", {ms: 30_000})])).toBe(true);
    expect(counted([...rapid(), ev("scroll_depth", {ms: 101})])).toBe(true);
    expect(counted(rapid({device_type: "mobile", as_organization: "T-Mobile USA"}))).toBe(true);
    expect(counted(rapid({source_group: "Email"}))).toBe(true);
    expect(counted(rapid().filter(r => r.event_name !== "session_start"))).toBe(true);
    expect(counted(rapid().filter(r => r.event_name !== "page_view"))).toBe(true);
  });
});
