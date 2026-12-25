import { describe, expect, it } from "vitest";
import { FEATURED_SONG } from "./featured-song";
import { createSongTracker, type SongEventName } from "./song-tracker";

function setup(length = 100) {
  const events: Array<{ name: SongEventName; data: Record<string, unknown> }> = [];
  let ids = 0;
  let clock = 0;
  const tracker = createSongTracker(
    (name, data) => events.push({ name, data }),
    () => "play-" + ++ids,
    () => length,
    () => clock,
  );
  /** The song advances in quarter seconds, as a browser reports it. */
  const listen = (from: number, to: number) => {
    for (let at = from + 0.25; at <= to + 1e-9; at += 0.25) {
      clock += 250;
      tracker.time(at);
    }
  };
  const wait = (seconds: number) => {
    clock += seconds * 1000;
  };
  const named = (name: SongEventName) => events.filter((event) => event.name === name);
  const listened = () =>
    Math.max(0, ...events.map((event) => Number(event.data["listened_seconds"]) || 0));
  return { tracker, events, listen, wait, named, listened };
}

describe("song tracker", () => {
  it("records nothing until sound actually plays", () => {
    const { tracker, events } = setup();
    tracker.time(5);
    tracker.save();
    tracker.pause(5);
    expect(events).toEqual([]);
  });

  it("counts a full listen once, with every milestone", () => {
    const { tracker, listen, named, listened } = setup();
    tracker.playing(0);
    listen(0, 100);
    tracker.stop(100);
    expect(named("song_play_start")).toHaveLength(1);
    expect(named("song_milestone").map((event) => event.data["percent"])).toEqual([
      25, 50, 75, 100,
    ]);
    expect(listened()).toBe(100);
  });

  it("does not count the part that was skipped over", () => {
    const { tracker, listen, named, listened } = setup();
    tracker.playing(0);
    listen(0, 5);
    tracker.seeking();
    tracker.time(90);
    listen(90, 100);
    tracker.stop(100);
    expect(listened()).toBe(15);
    expect(named("song_milestone")).toEqual([]);
  });

  it("ignores a jump that arrives without a seek notice", () => {
    const { tracker, listen, listened } = setup();
    tracker.playing(0);
    listen(0, 5);
    tracker.time(80);
    tracker.stop(80);
    expect(listened()).toBe(5);
  });

  it("counts listening reported rarely, as on a locked phone", () => {
    const { tracker, wait, listened } = setup();
    tracker.playing(0);
    wait(40);
    tracker.time(40);
    tracker.stop(40);
    expect(listened()).toBe(40);
  });

  it("does not count paused time, and records pause and resume", () => {
    const { tracker, listen, wait, named, listened } = setup();
    tracker.playing(0);
    listen(0, 12);
    tracker.pause(12);
    tracker.pause(12);
    wait(600);
    tracker.time(12);
    tracker.playing(12);
    listen(12, 20);
    tracker.stop(20);
    expect(named("song_pause")).toHaveLength(1);
    expect(named("song_resume")).toHaveLength(1);
    expect(named("song_play_start")).toHaveLength(1);
    expect(listened()).toBe(20);
  });

  it("does not repeat the start after buffering", () => {
    const { tracker, listen, named } = setup();
    tracker.playing(0);
    listen(0, 3);
    tracker.playing(3);
    expect(named("song_play_start")).toHaveLength(1);
    expect(named("song_resume")).toHaveLength(0);
  });

  it("counts hearing the same part twice as listening time but not progress", () => {
    const { tracker, listen, named, listened } = setup();
    tracker.playing(0);
    listen(0, 20);
    tracker.seeking();
    tracker.time(0);
    listen(0, 20);
    tracker.stop(20);
    expect(listened()).toBe(40);
    expect(named("song_milestone")).toEqual([]);
  });

  it("marks a second play as a repeat", () => {
    const { tracker, listen, named } = setup();
    tracker.playing(0);
    listen(0, 100);
    tracker.stop(100);
    tracker.playing(0);
    expect(named("song_play_start").map((event) => event.data["repeat"])).toEqual([false, true]);
  });

  it("saves at 10 and 30 seconds, then every half minute", () => {
    const { tracker, listen, named } = setup(228);
    tracker.playing(0);
    listen(0, 95);
    expect(named("song_listen").map((event) => event.data["listened_seconds"])).toEqual([
      10, 30, 60, 90,
    ]);
    tracker.save();
    tracker.save();
    expect(named("song_listen").map((event) => event.data["listened_seconds"])).toEqual([
      10, 30, 60, 90, 95,
    ]);
  });

  it("records one error per attempt", () => {
    const { tracker, named } = setup();
    tracker.playClick("song_page");
    tracker.error("NotSupportedError");
    tracker.error("media_4");
    tracker.playClick("mini_bar");
    tracker.error("media_4");
    expect(named("song_error").map((event) => event.data["error_code"])).toEqual([
      "NotSupportedError",
      "media_4",
    ]);
  });
});

describe("featured song identity", () => {
  it("has its own id, so each week's song is measured separately", () => {
    const slug = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    expect(FEATURED_SONG.id).toBe(
      slug(
        `${FEATURED_SONG.title} ${FEATURED_SONG.parsha.replace("Parshas ", "")} ${FEATURED_SONG.year}`,
      ),
    );
  });
});
