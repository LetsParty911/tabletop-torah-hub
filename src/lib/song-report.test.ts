import { describe, expect, it } from "vitest";
import { buildSongReport, FIRST_SONG, songRanges, type SongRow } from "./song-report";

let sequence = 0;
function row(
  session: string,
  event_name: string,
  occurred_at: string,
  extra: Partial<SongRow> = {},
): SongRow {
  sequence += 1;
  return {
    event_name,
    occurred_at,
    session_id: session,
    visitor_id: "visitor-" + session,
    path: "/parsha-in-song",
    device_type: "mobile",
    source_group: "WhatsApp",
    as_organization: "Verizon Business",
    is_internal: false,
    country: "US",
    region: "NJ",
    city: "Passaic",
    ...extra,
  };
}
const song = (extra: Record<string, unknown> = {}) => ({
  parsha: "Parshas Vayechi",
  jewish_year: 5787,
  metadata: { song_id: FIRST_SONG.id, song_title: "Yesimcha Elokim", ...extra },
});

const NOW = Date.parse("2026-12-25T17:00:00Z"); // Friday noon in New York

function report(rows: SongRow[]) {
  return buildSongReport(
    rows.filter((r) => r.event_name === "page_view" || r.event_name!.startsWith("song_")),
    rows,
    NOW,
  );
}

const listener = (session: string, day = "2026-12-25") => [
  row(session, "page_view", `${day}T15:00:00Z`, { is_new_visitor: true }),
  row(session, "song_page_view", `${day}T15:00:01Z`, song()),
  row(session, "song_impression", `${day}T15:00:02Z`, song({ placement: "song_page" })),
  row(session, "song_play_click", `${day}T15:00:05Z`, song()),
  row(
    session,
    "song_play_start",
    `${day}T15:00:06Z`,
    song({ play_id: "p-" + session, listened_seconds: 0 }),
  ),
  row(
    session,
    "song_listen",
    `${day}T15:00:16Z`,
    song({ play_id: "p-" + session, listened_seconds: 10 }),
  ),
  row(
    session,
    "song_listen",
    `${day}T15:00:36Z`,
    song({ play_id: "p-" + session, listened_seconds: 30 }),
  ),
  row(
    session,
    "song_milestone",
    `${day}T15:01:00Z`,
    song({ play_id: "p-" + session, percent: 25, listened_seconds: 57 }),
  ),
  row(session, "song_download_click", `${day}T15:02:00Z`, song()),
];

describe("song report", () => {
  it("builds the funnel from real listeners, counting each running total once", () => {
    const today = report(listener("a")).ranges.today;
    expect(today.totals).toMatchObject({
      sawSong: 1,
      pageVisitors: 1,
      listeners: 1,
      engaged: 1,
      completed: 0,
      downloaders: 1,
      playStarts: 1,
      repeatPlays: 0,
      listenedSeconds: 57,
      reached25: 1,
      downloadClicks: 1,
    });
    expect(today.byLocation[0]?.label).toBe("Passaic, NJ, US");
    expect(today.byVisitorType[0]?.label).toBe("New");
  });

  it("leaves out internal, builder test and automated visits, and says how many", () => {
    const internal = listener("owner").map((r) => ({ ...r, is_internal: true }));
    const qa = listener("qa").map((r) => ({ ...r, as_organization: "Lovable Infra" }));
    const datacenter = [
      row("bot", "page_view", "2026-12-25T15:00:00Z", { as_organization: "Google LLC" }),
    ];
    const today = report([...listener("a"), ...internal, ...qa, ...datacenter]).ranges.today;
    expect(today.totals.pageVisitors).toBe(1);
    expect(today.totals.listeners).toBe(1);
    expect(today.setAside).toEqual({ internal: 2, unverified: 1 });
  });

  it("counts a visitor who tapped play on a cloud network, but never the owner", () => {
    const relay = listener("relay").map((r) => ({ ...r, as_organization: "Cloudflare" }));
    const owner = listener("owner").map((r) => ({
      ...r,
      as_organization: "Cloudflare",
      is_internal: true,
    }));
    const today = report([...relay, ...owner]).ranges.today;
    expect(today.totals.listeners).toBe(1);
    expect(today.setAside).toEqual({ internal: 1, unverified: 0 });
  });

  it("splits ranges on New York days and Sunday-to-Shabbos weeks", () => {
    const ranges = songRanges(NOW);
    expect(new Date(ranges.today.start!).toISOString()).toBe("2026-12-25T05:00:00.000Z");
    expect(new Date(ranges.week.start!).toISOString()).toBe("2026-12-20T05:00:00.000Z");
    expect(new Date(ranges.previousWeek.start!).toISOString()).toBe("2026-12-13T05:00:00.000Z");
    const built = report([...listener("a"), ...listener("b", "2026-12-24")]);
    expect(built.ranges.today.totals.listeners).toBe(1);
    expect(built.ranges.yesterday.totals.listeners).toBe(1);
    expect(built.ranges.week.totals.listeners).toBe(2);
    expect(built.ranges.all.totals.listeners).toBe(2);
    expect(built.ranges.previousWeek.listeningTracked).toBe(false);
  });

  it("keeps each song separate and gives earlier page views to the first song", () => {
    const earlier = [
      row("old", "page_view", "2026-12-24T23:00:00Z"),
      row("old", "human_signal", "2026-12-24T23:00:01Z"),
    ];
    const nextSong = {
      parsha: "Parshas Shemos",
      jewish_year: 5787,
      metadata: { song_id: "next-shemos-5787", song_title: "Next" },
    };
    const built = report([
      ...earlier,
      ...listener("a"),
      row("n", "page_view", "2026-12-25T16:00:00Z"),
      row("n", "human_signal", "2026-12-25T16:00:00Z"),
      row("n", "song_page_view", "2026-12-25T16:00:01Z", nextSong),
    ]);
    const bySong = Object.fromEntries(
      built.ranges.all.bySong.map((r) => [r.label, r.pageVisitors]),
    );
    expect(bySong).toEqual({
      "Yesimcha Elokim · Parshas Vayechi 5787": 2,
      "Next · Parshas Shemos 5787": 1,
    });
  });

  it("says listening is untracked rather than zero before tracking began", () => {
    const built = report([
      row("old", "page_view", "2026-12-25T13:00:00Z"),
      row("old", "human_signal", "2026-12-25T13:00:01Z"),
    ]);
    expect(built.trackingSince).toBeNull();
    expect(built.ranges.today.listeningTracked).toBe(false);
    expect(built.ranges.today.totals.pageVisitors).toBe(1);
  });
});
