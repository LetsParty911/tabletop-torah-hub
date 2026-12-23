import { beforeEach, describe, expect, it } from "vitest";
import { accumulateWatched, claimOncePerSession, isGenuineCompletion, reachedMilestones, toIntroVideoRow, unreportedWatchSeconds } from "./intro-video";

describe("introduction video tracking rules", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("counts only real playback, not seeks or backward jumps", () => {
    expect(accumulateWatched(10, 10, 10.25)).toBeCloseTo(10.25);
    expect(accumulateWatched(10, 10, 80)).toBe(10);
    expect(accumulateWatched(10, 50, 20)).toBe(10);
  });

  it("reports 25/50/75 only when that share was played", () => {
    expect(reachedMilestones(22, 90)).toEqual([]);
    expect(reachedMilestones(22.5, 90)).toEqual(["progress_25"]);
    expect(reachedMilestones(46, 90)).toEqual(["progress_25", "progress_50"]);
    expect(reachedMilestones(70, 90)).toEqual(["progress_25", "progress_50", "progress_75"]);
    expect(reachedMilestones(70, 0)).toEqual([]);
    expect(reachedMilestones(70, Number.NaN)).toEqual([]);
  });

  it("does not call a skipped-to-the-end video complete", () => {
    expect(isGenuineCompletion(5, 90)).toBe(false);
    expect(isGenuineCompletion(85, 90)).toBe(true);
  });

  it("reports each action once per browser session, across reopenings", () => {
    const first = new Set<string>();
    expect(claimOncePerSession("start", first)).toBe(true);
    expect(claimOncePerSession("start", first)).toBe(false);
    expect(claimOncePerSession("start", new Set<string>())).toBe(false);
    expect(claimOncePerSession("progress_25", new Set<string>())).toBe(true);
  });

  it("adds nothing while paused and reports each watched second once", () => {
    expect(accumulateWatched(10, 10, 10)).toBe(10);
    expect(unreportedWatchSeconds(0.6, 0)).toBe(0);
    expect(unreportedWatchSeconds(30.26, 0)).toBe(30.3);
    expect(unreportedWatchSeconds(30.26, 30.26)).toBe(0);
    expect(unreportedWatchSeconds(45, 30)).toBe(15);
    expect(unreportedWatchSeconds(5000, 0)).toBe(600);
  });

  it("stores a video record with no referral, campaign, location or browser details", () => {
    const incoming = {
      event_id: "ev-1", event_name: "intro_video", visitor_id: "v-1", session_id: "s-1", path: "/",
      utm_source: "beit_shemesh", utm_medium: "referral", utm_campaign: "beit_shemesh_outreach", utm_content: "x",
      source_group: "OurKehilla", referrer_host: "example.com", referrer_url: "https://example.com/a", landing_path: "/beit",
      metadata: { video: "tftt-introduction-90s", action: "start", placement: "homepage", first_touch_referrer_host: "example.com" },
    };
    const row = toIntroVideoRow(incoming, "2026-12-23T12:00:00.000Z", "mobile");
    expect(row).toEqual({
      event_id: "ev-1", occurred_at: "2026-12-23T12:00:00.000Z", visitor_id: "v-1", session_id: "s-1",
      video: "tftt-introduction-90s", action: "start", placement: "homepage", device_type: "mobile", watched_seconds: null,
    });
    expect(JSON.stringify(row)).not.toMatch(/utm|beit|kehilla|referr|example\.com|landing/i);
  });

  it("rejects unknown actions and keeps watch time within bounds", () => {
    const base = { event_id: "e", visitor_id: "v", session_id: "s" };
    expect(toIntroVideoRow({ ...base, metadata: { action: "purchase" } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: -4 } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: "abc" } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: 99999, placement: "elsewhere" } }, "t", "desktop"))
      .toMatchObject({ watched_seconds: 600, placement: "unknown" });
    expect(toIntroVideoRow({ visitor_id: "v", session_id: "s", metadata: { action: "start" } }, "t", "desktop")).toBeNull();
  });
});
