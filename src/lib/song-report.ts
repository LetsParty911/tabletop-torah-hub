import { isInfrastructureOrganization, isQaTestOrganization } from "./traffic-confidence";

export type SongRow = {
  event_name: string; occurred_at: string; visitor_id: string; session_id: string;
  is_new_visitor: boolean | null; is_internal: boolean | null; as_organization: string | null;
  device_type: string | null; source_group: string | null; utm_source: string | null;
  utm_campaign: string | null; country: string | null; region: string | null;
  metadata: Record<string, unknown> | null;
};

export function isReaderRow(row: SongRow): boolean {
  return row.is_internal !== true && !isQaTestOrganization(row.as_organization)
    && !isInfrastructureOrganization(row.as_organization);
}

export function songTotals(rows: SongRow[]) {
  const named = (name: string) => rows.filter((r) => r.event_name === name);
  const visitors = (list: SongRow[]) => new Set(list.map((r) => r.visitor_id)).size;
  const listened = new Map<string, number>();
  for (const r of named("song_listen")) {
    const key = r.session_id + "|" + String(r.metadata?.["play_id"]);
    const seconds = Number(r.metadata?.["listened_seconds"]) || 0;
    listened.set(key, Math.max(seconds, listened.get(key) ?? 0));
  }
  const milestone = (percent: number) => named("song_milestone").filter((r) => Number(r.metadata?.["percent"]) === percent).length;
  return {
    playClicks: named("song_play_click").length,
    playStarts: named("song_play_start").length,
    repeatPlays: named("song_play_start").filter((r) => r.metadata?.["repeat"] === true).length,
    qualifiedListeners: visitors(named("song_qualified")),
    listeningSeconds: [...listened.values()].reduce((a, b) => a + b, 0),
    reached25: milestone(25), reached50: milestone(50), reached75: milestone(75), reached100: milestone(100),
    downloadClicks: named("song_download_click").length,
    downloaders: visitors(named("song_download_click")),
    errors: named("song_error").length,
  };
}
export type SongTotals = ReturnType<typeof songTotals>;

const newYork = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23", weekday: "short",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function wall(at: number) {
  const p = Object.fromEntries(newYork.formatToParts(at).map((x) => [x.type, x.value]));
  return {
    day: `${p["year"]}-${p["month"]}-${p["day"]}`, weekday: p["weekday"] as string,
    asUtc: Date.UTC(+p["year"]!, +p["month"]! - 1, +p["day"]!, +p["hour"]!, +p["minute"]!, +p["second"]!),
  };
}
/** UTC instant for a New York wall-clock time expressed as if it were UTC. */
function fromWall(asUtc: number): number {
  let at = asUtc;
  for (let i = 0; i < 2; i += 1) at += asUtc - wall(at).asUtc;
  return at;
}

/** This week since Thursday 00:00 New York time, and the same elapsed clock time a week earlier. */
export function thursdayWindows(now: number) {
  const current = wall(now);
  const since = (["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"].indexOf(current.weekday));
  const midnight = Date.parse(current.day + "T00:00:00Z") - since * 86400000;
  return {
    current: { start: fromWall(midnight), end: now },
    previous: { start: fromWall(midnight - 7 * 86400000), end: fromWall(current.asUtc - 7 * 86400000) },
  };
}

export function buildSongReport(all: SongRow[], now: number) {
  const rows = all.filter(isReaderRow);
  const trackingStarted = all.length ? all.reduce((a, r) => (r.occurred_at < a ? r.occurred_at : a), all[0]!.occurred_at) : null;
  const group = (key: (r: SongRow) => string) => {
    const groups = new Map<string, SongRow[]>();
    for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
    return [...groups].map(([label, list]) => ({ label, ...songTotals(list) })).sort((a, b) => a.label.localeCompare(b.label));
  };
  // A visitor first seen in any row of a first-ever session counts as new.
  const newVisitors = new Set(rows.filter((r) => r.is_new_visitor).map((r) => r.visitor_id));
  const windows = thursdayWindows(now);
  const within = (w: { start: number; end: number }) => {
    // A window that began before tracking did is unknown, not zero.
    if (!trackingStarted || Date.parse(trackingStarted) > w.start) return null;
    return songTotals(rows.filter((r) => { const t = Date.parse(r.occurred_at); return t >= w.start && t < w.end; }));
  };
  return {
    trackingStarted,
    totals: songTotals(rows),
    excludedEvents: all.length - rows.length,
    thisThursday: within(windows.current),
    lastThursday: within(windows.previous),
    daily: group((r) => wall(Date.parse(r.occurred_at)).day),
    source: group((r) => [r.source_group ?? "Unknown", r.utm_source, r.utm_campaign].filter(Boolean).join(" / ")),
    device: group((r) => r.device_type ?? "Unknown"),
    geography: group((r) => [r.country, r.region].filter(Boolean).join(" / ") || "Unknown"),
    visitorType: group((r) => (newVisitors.has(r.visitor_id) ? "New" : "Returning")),
  };
}
export type SongReport = ReturnType<typeof buildSongReport>;
