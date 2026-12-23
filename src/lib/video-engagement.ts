// Pure summary for the introduction-video dashboard. Rows come from the
// dedicated intro_video_events table (plus the few earlier rows recorded in
// general analytics before that table existed). Every count is deduplicated
// per browser session, so a repeated or retried record never inflates it.

export type VideoEventRow = {
  event_id: string; occurred_at: string; visitor_id: string | null; session_id: string | null;
  action: string | null; placement: string | null; device_type: string | null; watched_seconds: number | null;
};

export const VIDEO_FUNNEL_ACTIONS = ["impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete"] as const;
export type VideoFunnelAction = (typeof VIDEO_FUNNEL_ACTIONS)[number];

/** Seconds of playback one session can plausibly report in a single visit. */
export const SESSION_WATCH_CAP_SECONDS = 1800;

export type VideoEngagementSummary = {
  recordsRead: number;
  duplicateRecordsIgnored: number;
  /** Browser sessions that reached each step (one per session). */
  sessions: Record<VideoFunnelAction, number>;
  /** Distinct browsers (not people) that reached each step. */
  browsers: Record<VideoFunnelAction, number>;
  clickRate: number | null;
  completionRate: number | null;
  watch: { sessionsMeasured: number; totalSeconds: number; averageSeconds: number | null };
  byPlacement: Array<{ placement: string; impressions: number; clicks: number; starts: number; completes: number }>;
  byDevice: Array<{ device: string; starts: number; completes: number }>;
};

const isFunnelAction = (value: string | null): value is VideoFunnelAction =>
  (VIDEO_FUNNEL_ACTIONS as readonly string[]).includes(value ?? "");
const rate = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);

export function summarizeVideoEngagement(rows: VideoEventRow[]): VideoEngagementSummary {
  const seenEvents = new Set<string>();
  const sessionSets = new Map<VideoFunnelAction, Set<string>>();
  const browserSets = new Map<VideoFunnelAction, Set<string>>();
  const placementSets = new Map<string, Map<VideoFunnelAction, Set<string>>>();
  const deviceSets = new Map<string, Map<VideoFunnelAction, Set<string>>>();
  const watchBySession = new Map<string, number>();
  let duplicates = 0;

  const add = (map: Map<string, Map<VideoFunnelAction, Set<string>>>, key: string, action: VideoFunnelAction, sid: string) => {
    const group = map.get(key) ?? new Map<VideoFunnelAction, Set<string>>();
    const set = group.get(action) ?? new Set<string>();
    set.add(sid); group.set(action, set); map.set(key, group);
  };

  for (const row of rows) {
    const sid = row.session_id?.trim();
    if (!sid || !row.event_id) continue;
    if (seenEvents.has(row.event_id)) { duplicates += 1; continue; }
    seenEvents.add(row.event_id);

    if (row.action === "watch_time") {
      const seconds = Number(row.watched_seconds);
      if (Number.isFinite(seconds) && seconds > 0) watchBySession.set(sid, (watchBySession.get(sid) ?? 0) + seconds);
      continue;
    }
    if (!isFunnelAction(row.action)) continue;
    const sessions = sessionSets.get(row.action) ?? new Set<string>();
    if (sessions.has(sid)) duplicates += 1;
    sessions.add(sid); sessionSets.set(row.action, sessions);
    const vid = row.visitor_id?.trim();
    if (vid) { const b = browserSets.get(row.action) ?? new Set<string>(); b.add(vid); browserSets.set(row.action, b); }
    add(placementSets, row.placement?.trim() || "unknown", row.action, sid);
    add(deviceSets, row.device_type?.trim() || "unknown", row.action, sid);
  }

  const count = (map: Map<VideoFunnelAction, Set<string>>) =>
    Object.fromEntries(VIDEO_FUNNEL_ACTIONS.map((a) => [a, map.get(a)?.size ?? 0])) as Record<VideoFunnelAction, number>;
  const sessions = count(sessionSets);
  const size = (group: Map<VideoFunnelAction, Set<string>>, action: VideoFunnelAction) => group.get(action)?.size ?? 0;

  let totalSeconds = 0;
  for (const seconds of watchBySession.values()) totalSeconds += Math.min(SESSION_WATCH_CAP_SECONDS, seconds);
  totalSeconds = Math.round(totalSeconds * 10) / 10;

  return {
    recordsRead: rows.length,
    duplicateRecordsIgnored: duplicates,
    sessions,
    browsers: count(browserSets),
    // Impressions were not recorded before this release, so a rate is shown
    // only when the impressions cover the clicks.
    clickRate: sessions.impression >= sessions.click ? rate(sessions.click, sessions.impression) : null,
    completionRate: rate(sessions.complete, sessions.start),
    watch: {
      sessionsMeasured: watchBySession.size,
      totalSeconds,
      averageSeconds: watchBySession.size ? Math.round((totalSeconds / watchBySession.size) * 10) / 10 : null,
    },
    byPlacement: [...placementSets.entries()].map(([placement, g]) => ({
      placement, impressions: size(g, "impression"), clicks: size(g, "click"), starts: size(g, "start"), completes: size(g, "complete"),
    })).sort((a, b) => b.starts - a.starts || a.placement.localeCompare(b.placement)),
    byDevice: [...deviceSets.entries()].map(([device, g]) => ({ device, starts: size(g, "start"), completes: size(g, "complete") }))
      .sort((a, b) => b.starts - a.starts || a.device.localeCompare(b.device)),
  };
}

/** Local calendar days (YYYY-MM-DD, inclusive) to an ISO range; null when invalid. */
export function videoDateRange(from: string, to: string): { start: string; end: string } | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(from) || !day.test(to)) return null;
  const start = new Date(`${from}T00:00:00`), last = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(last.getTime()) || last < start) return null;
  const end = new Date(last); end.setDate(end.getDate() + 1);
  if (end.getTime() - start.getTime() > 367 * 86_400_000) return null;
  return { start: start.toISOString(), end: end.toISOString() };
}
