import { beforeEach, describe, expect, it } from "vitest";
import {
  accumulateWatched, claimOncePerSession, classifyIntroVideoTraffic, createPlaybackTracker, isGenuineCompletion, isIntroVideoSchemaBehind,
  markCovered, mediaErrorCode, reachedMilestones, toIntroVideoRow, toLegacyIntroVideoRows, unreportedWatchSeconds, type IntroVideoSignal,
} from "./intro-video";

const DURATION = 90;
function harness() {
  const sent: IntroVideoSignal[] = [];
  let n = 0;
  const tracker = createPlaybackTracker((s) => sent.push(s), () => `attempt-${++n}`);
  /** Plays normally from one position to another in quarter-second ticks. */
  const play = (from: number, to: number) => { for (let t = from; t <= to + 1e-9; t += 0.25) tracker.tick(t, DURATION, false); };
  const actions = () => sent.map((s) => s.action);
  const watched = () => Math.round(sent.filter((s) => s.action === "watch_time").reduce((sum, s) => sum + (s.watched_seconds ?? 0), 0) * 10) / 10;
  return { tracker, sent, play, actions, watched };
}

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
    expect(isGenuineCompletion(80, 90)).toBe(false);
    expect(isGenuineCompletion(86, 90)).toBe(false);
    expect(isGenuineCompletion(90, 90)).toBe(true);
  });

  it("marks each second of the video once, however often it is replayed", () => {
    const covered = new Set<number>();
    for (let pass = 0; pass < 9; pass += 1) for (let t = 0; t < 10; t += 0.25) markCovered(covered, t, t + 0.25);
    expect(covered.size).toBe(10);
    markCovered(covered, 10, 80); // a seek
    expect(covered.size).toBe(10);
  });

  it("reports one impression per placement per browser session", () => {
    const first = new Set<string>();
    expect(claimOncePerSession("impression", first, "homepage")).toBe(true);
    expect(claimOncePerSession("impression", first, "homepage")).toBe(false);
    expect(claimOncePerSession("impression", new Set<string>(), "homepage")).toBe(false);
    expect(claimOncePerSession("impression", new Set<string>(), "about")).toBe(true);
  });

  it("adds nothing while paused and reports each watched second once", () => {
    expect(accumulateWatched(10, 10, 10)).toBe(10);
    expect(unreportedWatchSeconds(0.6, 0)).toBe(0);
    expect(unreportedWatchSeconds(30.26, 0)).toBe(30.3);
    expect(unreportedWatchSeconds(30.26, 30.26)).toBe(0);
    expect(unreportedWatchSeconds(45, 30)).toBe(15);
    expect(unreportedWatchSeconds(5000, 0)).toBe(600);
  });

  it("keeps opening the player separate from actual playback", () => {
    const h = harness();
    h.tracker.opened();
    h.tracker.flush(); // closed without ever playing
    expect(h.actions()).toEqual(["click"]);
  });

  it("reports a full genuine viewing once: start, 25/50/75, 100% and 90 seconds", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0); h.tracker.playing(0); // a second 'playing' after buffering
    h.play(0, 90); h.tracker.ended(DURATION);
    expect(h.actions()).toEqual(["click", "start", "progress_25", "progress_50", "progress_75", "complete", "watch_time"]);
    expect(h.watched()).toBe(90);
    expect(new Set(h.sent.map((s) => s.play_id))).toEqual(new Set(["attempt-1"]));
  });

  it("excludes paused, buffering and skipped time from the viewing duration", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0);
    h.play(0, 10);
    for (let i = 0; i < 40; i += 1) h.tracker.tick(10, DURATION, true);   // paused for a while
    for (let i = 0; i < 40; i += 1) h.tracker.tick(10, DURATION, false);  // buffering: time does not advance
    h.tracker.seeking(); h.tracker.tick(60, DURATION, false); h.tracker.seeked(60); // skipped 50 seconds
    h.play(60, 70);
    h.tracker.flush();
    expect(h.watched()).toBe(20);
    expect(h.actions()).not.toContain("progress_25");
  });

  it("does not add watch time twice when several flushes fire together", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0); h.play(0, 30);
    h.tracker.flush(); h.tracker.flush(); h.tracker.flush(); // pause + page hidden + close
    h.play(30, 45);
    h.tracker.flush(); h.tracker.flush();
    expect(h.sent.filter((s) => s.action === "watch_time").map((s) => s.watched_seconds)).toEqual([30, 15]);
  });

  it("tells reaching the end by skipping from watching the whole video", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0); h.play(0, 5);
    h.tracker.seeking(); h.tracker.seeked(88); h.play(88, 90); h.tracker.ended(DURATION);
    expect(h.actions()).toContain("ended_skipped");
    expect(h.actions()).not.toContain("complete");
    expect(h.watched()).toBe(7);
  });

  it("does not let rewatching one part stand in for the rest", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0);
    for (let pass = 0; pass < 9; pass += 1) { h.play(0, 10); h.tracker.seeking(); h.tracker.seeked(0); }
    expect(h.actions()).not.toContain("progress_25");
    h.tracker.flush();
    expect(h.watched()).toBe(90); // time really spent watching is still counted
  });

  it("treats a replay after the end as a new attempt, with no second click", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0); h.play(0, 90); h.tracker.ended(DURATION);
    h.tracker.playing(0); h.play(0, 30); h.tracker.flush();
    expect(h.sent.filter((s) => s.action === "start").map((s) => s.play_id)).toEqual(["attempt-1", "attempt-2"]);
    expect(h.sent.filter((s) => s.action === "click")).toHaveLength(1);
    expect(h.sent.filter((s) => s.play_id === "attempt-2").map((s) => s.action)).toEqual(["start", "progress_25", "watch_time"]);
    expect(h.watched()).toBe(120);
  });

  it("counts faster playback in full but still ignores a skip", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.playing(0);
    for (let t = 3; t <= 30; t += 3) h.tracker.tick(t, DURATION, false, 2); // slow ticks at double speed
    h.tracker.tick(40, DURATION, false, 2);                                  // a 10-second jump
    h.tracker.flush();
    expect(h.watched()).toBe(15); // 30 media seconds at 2x is 15 actual seconds
  });

  it("reports a playback error once, as a coarse category", () => {
    const h = harness();
    h.tracker.opened(); h.tracker.error(mediaErrorCode(4)); h.tracker.error(mediaErrorCode(2));
    expect(h.sent.filter((s) => s.action === "error")).toEqual([{ action: "error", play_id: "attempt-1", error_code: "src_not_supported" }]);
    expect(mediaErrorCode(undefined)).toBe("unknown");
  });

  it("classifies traffic on exact evidence and never assumes uncertain traffic is public", () => {
    const reader = { ownerDevice: false, qaNetwork: false, infrastructureNetwork: false, networkKnown: true, siteHost: "https://torahforthetable.com" };
    expect(classifyIntroVideoTraffic(reader)).toBe("public");
    expect(classifyIntroVideoTraffic({ ...reader, siteHost: "https://www.torahforthetable.org/about" })).toBe("public");
    expect(classifyIntroVideoTraffic({ ...reader, ownerDevice: true })).toBe("owner");
    expect(classifyIntroVideoTraffic({ ...reader, ownerDevice: true, qaNetwork: true })).toBe("owner");
    expect(classifyIntroVideoTraffic({ ...reader, qaNetwork: true })).toBe("automated_qa");
    expect(classifyIntroVideoTraffic({ ...reader, siteHost: "https://id-preview--abc.lovable.app" })).toBe("preview");
    expect(classifyIntroVideoTraffic({ ...reader, siteHost: "http://localhost:8080" })).toBe("preview");
    expect(classifyIntroVideoTraffic({ ...reader, networkKnown: false })).toBe("unknown");
    expect(classifyIntroVideoTraffic({ ...reader, infrastructureNetwork: true })).toBe("unknown");
    expect(classifyIntroVideoTraffic({ ...reader, siteHost: null })).toBe("unknown");
    expect(classifyIntroVideoTraffic({ ...reader, siteHost: "https://torahforthetable.com.example.net" })).toBe("unknown");
  });

  it("stores a video record with no referral, campaign, location or browser details", () => {
    const incoming = {
      event_id: "ev-1", event_name: "intro_video", visitor_id: "v-1", session_id: "s-1", path: "/",
      utm_source: "beit_shemesh", utm_medium: "referral", utm_campaign: "beit_shemesh_outreach", utm_content: "x",
      source_group: "OurKehilla", referrer_host: "example.com", referrer_url: "https://example.com/a", landing_path: "/beit",
      metadata: { video: "tftt-introduction-90s", action: "start", placement: "homepage", play_id: "attempt-0001", traffic_class: "public", first_touch_referrer_host: "example.com" },
    };
    const row = toIntroVideoRow(incoming, "2026-12-23T12:00:00.000Z", "mobile", "unknown");
    expect(row).toEqual({
      event_id: "ev-1", occurred_at: "2026-12-23T12:00:00.000Z", visitor_id: "v-1", session_id: "s-1",
      video: "tftt-introduction-90s", action: "start", placement: "homepage", device_type: "mobile", watched_seconds: null,
      play_id: "attempt-0001", traffic_class: "unknown", error_code: null, // the browser's own claim of "public" is ignored
    });
    expect(JSON.stringify(row)).not.toMatch(/utm|beit|kehilla|referr|example\.com|landing/i);
  });

  it("rejects unknown actions and keeps watch time, attempt ids and error codes within bounds", () => {
    const base = { event_id: "e", visitor_id: "v", session_id: "s" };
    expect(toIntroVideoRow({ ...base, metadata: { action: "purchase" } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: -4 } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: "abc" } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "watch_time", watched_seconds: 99999, placement: "elsewhere" } }, "t", "desktop"))
      .toMatchObject({ watched_seconds: 600, placement: "unknown", traffic_class: "unknown" });
    expect(toIntroVideoRow({ visitor_id: "v", session_id: "s", metadata: { action: "start" } }, "t", "desktop")).toBeNull();
    expect(toIntroVideoRow({ ...base, metadata: { action: "start", play_id: "<script>" } }, "t", "desktop")).toMatchObject({ play_id: null });
    expect(toIntroVideoRow({ ...base, metadata: { action: "error", error_code: "Error: /secret/path" } }, "t", "desktop")).toMatchObject({ error_code: "unknown" });
    expect(toIntroVideoRow({ ...base, metadata: { action: "start", error_code: "network" } }, "t", "desktop")).toMatchObject({ error_code: null });
  });

  it("before the database update, keeps only rows that read back as Unknown / Legacy", () => {
    const make = (action: string, cls: Parameters<typeof toIntroVideoRow>[3]) =>
      toIntroVideoRow({ event_id: `${action}-${cls}`, visitor_id: "v", session_id: "s", metadata: { action, play_id: "attempt-0001" } }, "t", "desktop", cls)!;
    const kept = toLegacyIntroVideoRows([make("start", "public"), make("start", "owner"), make("start", "automated_qa"), make("start", "preview"), make("error", "public"), make("ended_skipped", "unknown"), make("complete", "unknown")]);
    expect(kept.map((r) => r.event_id)).toEqual(["start-public", "complete-unknown"]);
    expect(Object.keys(kept[0] ?? {})).not.toEqual(expect.arrayContaining(["play_id", "traffic_class", "error_code"]));
    expect(isIntroVideoSchemaBehind("Could not find the 'traffic_class' column of 'intro_video_events' in the schema cache")).toBe(true);
    expect(isIntroVideoSchemaBehind('violates check constraint "intro_video_events_action_check"')).toBe(true);
    expect(isIntroVideoSchemaBehind("connection reset")).toBe(false);
  });
});
