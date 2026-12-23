import { describe, expect, it } from "vitest";
import { summarizeVideoEngagement, videoDateRange, type VideoEventRow } from "./video-engagement";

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
