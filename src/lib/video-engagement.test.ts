import { describe, expect, it } from "vitest";
import { applySessionEvidence, buildVideoEngagementReport, evidenceTrafficClass, summarizeVideoEngagement, videoDateRange, type VideoEventRow } from "./video-engagement";

let n = 0;
const row = (session: string, action: string, extra: Partial<VideoEventRow> = {}): VideoEventRow => ({
  event_id: `e${n++}`, occurred_at: "2026-12-23T12:00:00Z", visitor_id: `browser-${session[0]}`, session_id: session,
  action, placement: "homepage", device_type: "mobile", watched_seconds: null, ...extra,
});

describe("video engagement summary", () => {
  it("counts each step once per session and browsers separately from sessions", () => {
    const rows = [
      row("a1", "impression"), row("a1", "click"), row("a1", "start"), row("a1", "progress_25"), row("a1", "complete"),
      row("a2", "impression"), row("a2", "click"), row("a2", "start"), // same browser, second session
      row("b1", "impression"),
    ];
    const s = summarizeVideoEngagement(rows);
    expect(s.sessions).toMatchObject({ impression: 3, click: 2, start: 2, progress_25: 1, complete: 1 });
    expect(s.browsers).toMatchObject({ impression: 2, start: 1 });
    expect(s.completionRate).toBe(0.5);
    expect(s.clickRate).toBeCloseTo(2 / 3);
  });

  it("ignores retried records and repeated milestones in one session", () => {
    const start = row("a1", "start");
    const s = summarizeVideoEngagement([start, { ...start }, row("a1", "start"), row("a1", "progress_50"), row("a1", "progress_50")]);
    expect(s.sessions.start).toBe(1);
    expect(s.sessions.progress_50).toBe(1);
    expect(s.duplicateRecordsIgnored).toBe(3);
  });

  it("averages only seconds actually watched, per measured session", () => {
    const s = summarizeVideoEngagement([
      row("a1", "start"), row("a1", "watch_time", { watched_seconds: 30 }), row("a1", "watch_time", { watched_seconds: 15.5 }),
      row("b1", "start"), row("b1", "watch_time", { watched_seconds: 90 }),
      row("c1", "start"), row("c1", "watch_time", { watched_seconds: 0 }), row("c1", "watch_time", { watched_seconds: Number.NaN }),
    ]);
    expect(s.watch).toEqual({ sessionsMeasured: 2, totalSeconds: 135.5, averageSeconds: 67.8 });
  });

  it("shows no click rate when button views were not recorded, and never above 100%", () => {
    expect(summarizeVideoEngagement([row("a1", "click"), row("a1", "start")]).clickRate).toBeNull();
    expect(summarizeVideoEngagement([row("a1", "complete")]).completionRate).toBeNull();
  });

  it("splits by placement and ignores unknown actions", () => {
    const s = summarizeVideoEngagement([row("a1", "start"), row("b1", "start", { placement: "about" }), row("b1", "bogus")]);
    expect(s.byPlacement.map((p) => [p.placement, p.starts])).toEqual([["about", 1], ["homepage", 1]]);
    expect(s.recordsRead).toBe(3);
  });
});

describe("viewers, attempts, repeat plays and errors", () => {
  it("separates browsers, sessions, playback attempts and repeat plays", () => {
    const s = summarizeVideoEngagement([
      row("a1", "click", { play_id: "p1" }), row("a1", "start", { play_id: "p1" }), row("a1", "start", { play_id: "p1" }), // repeat of one step
      row("a1", "click", { play_id: "p2" }), row("a1", "start", { play_id: "p2" }),                                     // replay, same session
      row("a2", "click", { play_id: "p3" }), row("a2", "start", { play_id: "p3" }),                                     // same browser, later session
      row("b1", "click", { play_id: "p4" }), row("b1", "start", { play_id: "p4" }),
      row("c1", "click", { play_id: "p5" }),                                                                            // opened, never played
    ]);
    expect(s.browsers.start).toBe(2);
    expect(s.sessions.start).toBe(3);
    expect(s.attempts).toBe(4);
    expect(s.repeatPlays).toBe(2);
    expect(s.sessions.click).toBe(4);
    expect(s.startRate).toBe(0.75);
    expect(s.duplicateRecordsIgnored).toBe(1);
  });

  it("keeps watching it all apart from skipping to the end, and counts errors by category", () => {
    const s = summarizeVideoEngagement([
      row("a1", "start", { play_id: "p1" }), row("a1", "progress_25", { play_id: "p1" }), row("a1", "complete", { play_id: "p1" }),
      row("b1", "start", { play_id: "p2" }), row("b1", "ended_skipped", { play_id: "p2" }),
      row("c1", "click", { play_id: "p3", device_type: "desktop" }), row("c1", "error", { play_id: "p3", device_type: "desktop", error_code: "network" }),
    ]);
    expect(s.sessions).toMatchObject({ complete: 1, ended_skipped: 1, error: 1 });
    expect(s.completionRate).toBe(0.5);
    expect(s.reached).toEqual({ progress_25: 0.5, progress_50: 0, progress_75: 0, complete: 0.5 });
    expect(s.errorsByCode).toEqual([{ code: "network", sessions: 1 }]);
    expect(s.byDevice.find((d) => d.device === "desktop")).toMatchObject({ clicks: 1, starts: 0, errors: 1 });
  });

  it("breaks average time watched down by placement and device", () => {
    const s = summarizeVideoEngagement([
      row("a1", "start"), row("a1", "watch_time", { watched_seconds: 90 }),
      row("b1", "start", { placement: "about", device_type: "desktop" }), row("b1", "watch_time", { placement: "about", device_type: "desktop", watched_seconds: 30 }),
    ]);
    expect(s.byPlacement.map((p) => [p.placement, p.averageSeconds])).toEqual([["about", 30], ["homepage", 90]]);
    expect(s.byDevice.map((d) => [d.device, d.averageSeconds])).toEqual([["desktop", 30], ["mobile", 90]]);
    expect(s.watch.averageSeconds).toBe(60);
  });
});

describe("traffic classes and the two record stores", () => {
  it("labels records without a stored class Unknown / Legacy, never public", () => {
    const report = buildVideoEngagementReport([
      row("a1", "start"), row("b1", "start", { traffic_class: null }), row("c1", "start", { traffic_class: "something-else" }),
      row("d1", "start", { traffic_class: "public" }), row("e1", "start", { traffic_class: "owner" }),
    ]);
    expect(report.summaries.public.sessions.start).toBe(1);
    expect(report.summaries.unknown.sessions.start).toBe(3);
    expect(report.summaries.owner.sessions.start).toBe(1);
    expect(report.summaries.all.sessions.start).toBe(5);
    expect(report.classes.find((c) => c.trafficClass === "unknown")).toMatchObject({ sessions: 3, sessionsStarted: 3, records: 3 });
  });

  it("counts a record held in both stores once, keeping the Cloud copy", () => {
    const cloud = row("a1", "start", { traffic_class: "public", play_id: "p1" });
    const legacyCopy = { ...cloud, traffic_class: null, play_id: null };
    const report = buildVideoEngagementReport([cloud, legacyCopy]);
    expect(report.summaries.all.sessions.start).toBe(1);
    expect(report.summaries.public.sessions.start).toBe(1);
    expect(report.summaries.unknown.sessions.start).toBe(0);
    expect(report.duplicateRecordsIgnored).toBe(1);
  });

  it("sets unlabelled records aside only on exact evidence, and never promotes them to public", () => {
    expect(evidenceTrafficClass({ isInternal: true, asOrganization: "Comcast" })).toBe("internal");
    expect(evidenceTrafficClass({ asOrganization: "Lovable Sandbox" })).toBe("automated_qa");
    expect(evidenceTrafficClass({ asOrganization: "Lovable Sandbox Hosting Ltd" })).toBeNull();
    expect(evidenceTrafficClass({ asOrganization: "Comcast Cable Communications, LLC" })).toBeNull();
    expect(evidenceTrafficClass(undefined)).toBeNull();
    const evidence = new Map([["q1", { asOrganization: "Lovable Sandbox" }], ["r1", { asOrganization: "Verizon Business" }], ["p1", { asOrganization: "Lovable Infra" }]]);
    const out = applySessionEvidence([row("q1", "start"), row("r1", "start"), row("p1", "start", { traffic_class: "public" })], evidence);
    expect(out.map((r) => r.traffic_class ?? null)).toEqual(["automated_qa", null, "public"]);
  });
});

describe("video report date range", () => {
  it("includes both days and rejects reversed, malformed or over-long ranges", () => {
    const r = videoDateRange("2026-12-01", "2026-12-23");
    expect(r && Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86_400_000)).toBe(23);
    expect(videoDateRange("2026-12-23", "2026-12-23")).not.toBeNull();
    expect(videoDateRange("2026-12-24", "2026-12-23")).toBeNull();
    expect(videoDateRange("12/01/2026", "2026-12-23")).toBeNull();
    expect(videoDateRange("2024-01-01", "2026-12-23")).toBeNull();
  });
});
