/**
 * The Parsha in Song report. Pure functions over canonical analytics rows, so
 * the counting rules can be tested without a database.
 */
import { classifySessions, type SessionEventRow } from "./human-sessions";
import { ENGAGED_SECONDS } from "./song-tracker";

export const SONG_PAGE_PATH = "/parsha-in-song";
// Tapping play or download is a deliberate choice, so it marks a reader in this
// report. The site-wide definition, which also drives visitor alerts, is unchanged.
const DELIBERATE_SONG_ACTIONS = new Set(["song_play_click", "song_download_click"]);

/** The only song the page had before listening was tracked, so earlier page views are its own. */
export const FIRST_SONG = {
  id: "yesimcha-elokim-vayechi-5787",
  label: "Yesimcha Elokim · Parshas Vayechi 5787",
};

export type SongRow = SessionEventRow & {
  is_new_visitor?: boolean | null;
  utm_source?: string | null;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  parsha?: string | null;
  jewish_year?: number | null;
  metadata?: Record<string, unknown> | null;
};

export type SongMetrics = ReturnType<typeof songMetrics>;

const meta = (row: SongRow, key: string): unknown => row.metadata?.[key];
const visitorOf = (row: SongRow) => row.visitor_id ?? "";
const playOf = (row: SongRow) => visitorOf(row) + "|" + String(meta(row, "play_id"));

type Row = SongRow & { songId: string };

export function songMetrics(rows: Row[]) {
  const named = (name: string) => rows.filter((row) => row.event_name === name);
  const count = <T>(values: T[]) => new Set(values).size;
  const visitors = (list: SongRow[]) => count(list.map(visitorOf));

  // Seconds heard: each play reports a running total, so keep its largest.
  const heard = new Map<string, { visitor: string; seconds: number }>();
  for (const row of rows) {
    if (!meta(row, "play_id")) continue;
    const seconds = Number(meta(row, "listened_seconds")) || 0;
    const key = playOf(row);
    heard.set(key, {
      visitor: visitorOf(row),
      seconds: Math.max(seconds, heard.get(key)?.seconds ?? 0),
    });
  }
  const plays = [...heard.values()];
  const reached = (percent: number) =>
    count(
      named("song_milestone")
        .filter((row) => Number(meta(row, "percent")) === percent)
        .map(playOf),
    );
  const perVisitorSong = (list: Row[]) =>
    count(list.map((row) => visitorOf(row) + "|" + row.songId));

  const starts = named("song_play_start");
  const downloads = named("song_download_click");
  const pageViews = named("page_view");

  return {
    // The funnel, each counted in unique visitors.
    sawSong: visitors(named("song_impression")),
    pageVisitors: visitors([...pageViews, ...named("song_page_view")]),
    listeners: visitors(starts),
    engaged: count(
      plays.filter((play) => play.seconds >= ENGAGED_SECONDS).map((play) => play.visitor),
    ),
    completed: visitors(
      named("song_milestone").filter((row) => Number(meta(row, "percent")) === 100),
    ),
    downloaders: visitors(downloads),
    // Actions.
    impressions: named("song_impression").length,
    pageViews: pageViews.length,
    selections: named("song_select").length,
    lyricsReaders: visitors(named("song_lyrics_open")),
    playClicks: named("song_play_click").length,
    playStarts: starts.length,
    repeatPlays: starts.length - perVisitorSong(starts),
    pauses: named("song_pause").length,
    resumes: named("song_resume").length,
    listenedSeconds: plays.reduce((total, play) => total + play.seconds, 0),
    reached25: reached(25),
    reached50: reached(50),
    reached75: reached(75),
    reached100: reached(100),
    downloadClicks: downloads.length,
    repeatDownloads: downloads.length - perVisitorSong(downloads),
    downloadsServed: named("song_download_served").length,
    downloadErrors: named("song_download_error").length,
    playErrors: named("song_error").length,
  };
}

// --- Eastern Time -----------------------------------------------------------

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function wall(at: number) {
  const part = Object.fromEntries(eastern.formatToParts(at).map((p) => [p.type, p.value]));
  return {
    weekday: part["weekday"] as string,
    midnight: Date.UTC(+part["year"]!, +part["month"]! - 1, +part["day"]!),
    asUtc: Date.UTC(
      +part["year"]!,
      +part["month"]! - 1,
      +part["day"]!,
      +part["hour"]!,
      +part["minute"]!,
      +part["second"]!,
    ),
  };
}

/** The instant of a New York wall-clock time written as if it were UTC. */
function fromWall(asUtc: number): number {
  let at = asUtc;
  for (let i = 0; i < 2; i += 1) at += asUtc - wall(at).asUtc;
  return at;
}

const DAY = 86_400_000;
export type SongRangeKey = "today" | "yesterday" | "week" | "previousWeek" | "all";

/** A Parsha week runs from Sunday through Shabbos, in New York time. */
export function songRanges(
  now: number,
): Record<SongRangeKey, { start: number | null; end: number }> {
  const current = wall(now);
  const sinceSunday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(current.weekday);
  const today = fromWall(current.midnight);
  const week = fromWall(current.midnight - sinceSunday * DAY);
  return {
    today: { start: today, end: now + 1 },
    yesterday: { start: fromWall(current.midnight - DAY), end: today },
    week: { start: week, end: now + 1 },
    previousWeek: { start: fromWall(current.midnight - (sinceSunday + 7) * DAY), end: week },
    all: { start: null, end: now + 1 },
  };
}

// --- The report -------------------------------------------------------------

function songLabel(row: SongRow): string | null {
  const title = meta(row, "song_title");
  if (typeof title !== "string" || !title) return null;
  return [title, [row.parsha, row.jewish_year].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(" · ");
}

/** Gives every row the song it belongs to. */
function withSongs(rows: SongRow[]) {
  const labels = new Map<string, string>([[FIRST_SONG.id, FIRST_SONG.label]]);
  const bySession = new Map<string, string>();
  let nextSongFrom = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const id = meta(row, "song_id");
    if (typeof id !== "string" || !id) continue;
    const label = songLabel(row);
    if (label) labels.set(id, label);
    if (row.event_name === "song_page_view") bySession.set(row.session_id ?? "", id);
    if (id !== FIRST_SONG.id) nextSongFrom = Math.min(nextSongFrom, Date.parse(row.occurred_at));
  }
  const tagged: Row[] = rows.map((row) => {
    const own = meta(row, "song_id");
    const songId =
      typeof own === "string" && own
        ? own
        : (bySession.get(row.session_id ?? "") ??
          (Date.parse(row.occurred_at) < nextSongFrom ? FIRST_SONG.id : "unknown"));
    return { ...row, songId };
  });
  return { tagged, labels };
}

const location = (row: SongRow) =>
  [row.city, row.region, row.country].filter(Boolean).join(", ") || "Unknown";

/**
 * @param songRows song events plus page views of the song page
 * @param sessionRows every event of the sessions those rows belong to, used to
 *   tell readers from internal, test and automated traffic
 */
export function buildSongReport(songRows: SongRow[], sessionRows: SongRow[], now: number) {
  const { confidence, humanIds } = classifySessions(sessionRows);
  for (const row of sessionRows) {
    const session = row.session_id ?? "";
    if (
      DELIBERATE_SONG_ACTIONS.has(row.event_name ?? "") &&
      confidence.get(session) !== "internal_test"
    ) {
      humanIds.add(session);
    }
  }
  const { tagged, labels } = withSongs(songRows);
  const relevant = tagged.filter(
    (row) => row.event_name !== "page_view" || row.path === SONG_PAGE_PATH,
  );

  const songEvents = relevant.filter((row) => row.event_name?.startsWith("song_"));
  const trackingSince = songEvents.length
    ? songEvents.reduce(
        (first, row) => (row.occurred_at < first ? row.occurred_at : first),
        songEvents[0]!.occurred_at,
      )
    : null;

  const newVisitors = new Set(
    sessionRows.filter((row) => row.is_new_visitor).map((row) => row.visitor_id),
  );
  const ranges = songRanges(now);

  const reportFor = (key: SongRangeKey) => {
    const { start, end } = ranges[key];
    const inRange = relevant.filter((row) => {
      const at = Date.parse(row.occurred_at);
      return (start === null || at >= start) && at < end;
    });
    const rows = inRange.filter((row) => humanIds.has(row.session_id ?? ""));
    const counted = new Set(rows.map(visitorOf));
    const internal = new Set<string>();
    const unverified = new Set<string>();
    for (const row of inRange) {
      if (counted.has(visitorOf(row))) continue;
      (confidence.get(row.session_id ?? "") === "internal_test" ? internal : unverified).add(
        visitorOf(row),
      );
    }
    const group = (label: (row: Row) => string) => {
      const groups = new Map<string, Row[]>();
      for (const row of rows) {
        const name = label(row);
        const list = groups.get(name);
        if (list) list.push(row);
        else groups.set(name, [row]);
      }
      return [...groups]
        .map(([name, list]) => ({ label: name, ...songMetrics(list) }))
        .sort(
          (a, b) =>
            b.pageVisitors + b.listeners - (a.pageVisitors + a.listeners) ||
            a.label.localeCompare(b.label),
        );
    };
    return {
      start: start === null ? null : new Date(start).toISOString(),
      end: new Date(Math.min(end, now)).toISOString(),
      // Plays before tracking began are unknown, which is not the same as none.
      listeningTracked: trackingSince !== null && Date.parse(trackingSince) < end,
      totals: songMetrics(rows),
      setAside: { internal: internal.size, unverified: unverified.size },
      bySong: group((row) => labels.get(row.songId) ?? "Unknown song"),
      byLocation: group(location),
      byDevice: group((row) => row.device_type || "Unknown"),
      byVisitorType: group((row) => (newVisitors.has(row.visitor_id) ? "New" : "Returning")),
      bySource: group((row) =>
        [row.source_group || "Direct", row.utm_source].filter(Boolean).join(" / "),
      ),
    };
  };

  const recent = relevant
    .filter((row) => humanIds.has(row.session_id ?? ""))
    .filter(
      (row) =>
        row.event_name === "song_play_start" ||
        row.event_name === "song_download_click" ||
        (row.event_name === "song_milestone" && Number(meta(row, "percent")) === 100),
    )
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
    .slice(0, 25)
    .map((row) => ({
      at: row.occurred_at,
      action:
        row.event_name === "song_play_start"
          ? "Started playing"
          : row.event_name === "song_download_click"
            ? "Tapped download"
            : "Heard the whole song",
      song: labels.get(row.songId) ?? "Unknown song",
      device: row.device_type || "Unknown",
      location: location(row),
    }));

  return {
    trackingSince,
    ranges: {
      today: reportFor("today"),
      yesterday: reportFor("yesterday"),
      week: reportFor("week"),
      previousWeek: reportFor("previousWeek"),
      all: reportFor("all"),
    },
    recent,
  };
}

export type SongReport = ReturnType<typeof buildSongReport>;
