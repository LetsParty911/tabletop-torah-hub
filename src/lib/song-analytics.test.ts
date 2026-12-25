import { describe, expect, it } from "vitest";
import { createSongTracker } from "./song-tracker";
import { buildSongReport, thursdayWindows, type SongRow } from "./song-report";

function setup() {
  const events: Array<[string, Record<string, unknown>]> = [];
  let id = 0;
  const tracker = createSongTracker((n, d) => events.push([n, d]), () => "p" + ++id, () => 100);
  const play = (from: number, to: number) => { for (let t = from + 0.25; t <= to; t += 0.25) tracker.time(t); };
  const of = (name: string) => events.filter((e) => e[0] === name).map((e) => e[1]);
  return { tracker, play, of };
}

describe("song tracker", () => {
  it("counts neither seeks nor pauses as listening", () => {
    const { tracker, play, of } = setup();
    tracker.playing(0); play(0, 6); tracker.interrupt(); tracker.playing(90); play(90, 93); tracker.pause(); tracker.time(99);
    expect(of("song_listen").at(-1)?.["listened_seconds"]).toBe(9);
    expect(of("song_qualified")).toHaveLength(0);
    expect(of("song_milestone")).toHaveLength(0);
  });
  it("qualifies once, reaches each milestone once and marks a repeat", () => {
    const { tracker, play, of } = setup();
    tracker.playing(0); play(0, 50); tracker.pause(); tracker.playing(50); play(50, 100); tracker.ended();
    tracker.playing(0); play(0, 12); tracker.flush(); tracker.flush();
    expect(of("song_play_start").map((d) => d["repeat"])).toEqual([false, true]);
    expect(of("song_qualified")).toHaveLength(2);
    expect(of("song_milestone").map((d) => d["percent"])).toEqual([25, 50, 75, 100]);
    expect(of("song_listen").filter((d) => d["play_id"] === "p2").map((d) => d["listened_seconds"])).toEqual([10, 12]);
  });
});

const row = (over: Partial<SongRow>): SongRow => ({
  event_name: "song_play_start", occurred_at: "2026-12-24T15:00:00.000Z", visitor_id: "v1", session_id: "s1",
  is_new_visitor: false, is_internal: false, as_organization: "Verizon", device_type: "mobile",
  source_group: "WhatsApp", utm_source: null, utm_campaign: null, country: "US", region: "NJ", metadata: {}, ...over,
});

describe("song report", () => {
  const now = Date.parse("2026-12-25T04:00:00Z");
  it("excludes internal and builder traffic and keeps one listening total per play", () => {
    const listen = (s: number) => row({ event_name: "song_listen", metadata: { play_id: "p", listened_seconds: s } });
    const report = buildSongReport([listen(10), listen(25), listen(25), row({ is_internal: true }), row({ as_organization: "Lovable Infra" })], now);
    expect(report.totals.listeningSeconds).toBe(25);
    expect(report.totals.playStarts).toBe(0);
    expect(report.excludedEvents).toBe(2);
  });
  it("counts a first-time visitor as new even if a later row does not say so", () => {
    const report = buildSongReport([row({ is_new_visitor: true }), row({})], now);
    expect(report.visitorType.map((g) => g.label)).toEqual(["New"]);
  });
  it("compares equal elapsed time and leaves untracked weeks unknown", () => {
    const w = thursdayWindows(now);
    expect(new Date(w.current.start).toISOString()).toBe("2026-12-24T05:00:00.000Z");
    expect(new Date(w.previous.end).toISOString()).toBe("2026-12-18T04:00:00.000Z");
    expect(buildSongReport([row({})], now).lastThursday).toBeNull();
  });
});
