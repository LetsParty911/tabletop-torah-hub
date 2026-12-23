// Pure summary for the introduction-video dashboard. The authoritative store
// is the dedicated intro_video_events table in Lovable Cloud; the few rows
// recorded in general analytics before that table existed are read alongside
// it and never counted twice (one record per event id, Cloud first).
// Counts are per browser session, per browser and per playback attempt, so a
// repeated or retried record never inflates them. "Browsers" are not people.

import { INTRO_VIDEO_TRAFFIC_CLASSES, type IntroVideoTrafficClass } from "./intro-video";
import { isQaTestOrganization } from "./traffic-confidence";

export type VideoEventRow = {
  event_id: string; occurred_at: string; visitor_id: string | null; session_id: string | null;
  action: string | null; placement: string | null; device_type: string | null; watched_seconds: number | null;
  /** One opened player / replay. Missing on records made before attempts were tracked. */
  play_id?: string | null;
  /** Missing or unrecognised means Unknown / Legacy, never public. */
  traffic_class?: string | null;
  error_code?: string | null;
};

export const VIDEO_FUNNEL_ACTIONS = [
  "impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete", "ended_skipped", "error",
] as const;
export type VideoFunnelAction = (typeof VIDEO_FUNNEL_ACTIONS)[number];

/** Seconds of playback one session can plausibly report in a single visit. */
export const SESSION_WATCH_CAP_SECONDS = 1800;

export type VideoBreakdownRow = {
  impressions: number; clicks: number; starts: number; completes: number; errors: number;
  completionRate: number | null; averageSeconds: number | null;
};

export type VideoEngagementSummary = {
  recordsRead: number;
  duplicateRecordsIgnored: number;
  /** Browser sessions that reached each step (one per session). */
  sessions: Record<VideoFunnelAction, number>;
  /** Distinct browsers (not people) that reached each step. */
  browsers: Record<VideoFunnelAction, number>;
  /** Times the video really began playing: one per opened player or replay. */
  attempts: number;
  /** Attempts beyond each browser's first. */
  repeatPlays: number;
  clickRate: number | null;
  /** Sessions that started playing, of sessions that opened the player. */
  startRate: number | null;
  completionRate: number | null;
  /** Share of sessions that started and reached each point. */
  reached: { progress_25: number | null; progress_50: number | null; progress_75: number | null; complete: number | null };
  watch: { sessionsMeasured: number; totalSeconds: number; averageSeconds: number | null };
  errorsByCode: Array<{ code: string; sessions: number }>;
  byPlacement: Array<{ placement: string } & VideoBreakdownRow>;
  byDevice: Array<{ device: string } & VideoBreakdownRow>;
};

const isFunnelAction = (value: string | null): value is VideoFunnelAction =>
  (VIDEO_FUNNEL_ACTIONS as readonly string[]).includes(value ?? "");
const rate = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The stored class, or Unknown / Legacy when there is none. */
export function videoTrafficClass(row: Pick<VideoEventRow, "traffic_class">): IntroVideoTrafficClass {
  return INTRO_VIDEO_TRAFFIC_CLASSES.find((c) => c === row.traffic_class) ?? "unknown";
}

/**
 * Class an unlabelled historical record can be given from exact evidence in
 * the visit record of the same session. It can only be set aside (internal or
 * builder QA); it is never promoted to public.
 */
export function evidenceTrafficClass(evidence: { isInternal?: boolean | null; asOrganization?: string | null } | null | undefined): IntroVideoTrafficClass | null {
  if (!evidence) return null;
  if (evidence.isInternal === true) return "internal";
  if (isQaTestOrganization(evidence.asOrganization)) return "automated_qa";
  return null;
}

/** Applies session evidence to unlabelled rows only; labelled rows are left alone. */
export function applySessionEvidence(
  rows: VideoEventRow[], evidence: Map<string, { isInternal?: boolean | null; asOrganization?: string | null }>,
): VideoEventRow[] {
  return rows.map((row) => {
    if (videoTrafficClass(row) !== "unknown" || !row.session_id) return row;
    const found = evidenceTrafficClass(evidence.get(row.session_id));
    return found ? { ...row, traffic_class: found } : row;
  });
}

/** One record per event id; the first one wins (pass Cloud rows first). */
export function dedupeVideoRows(rows: VideoEventRow[]): { rows: VideoEventRow[]; duplicates: number } {
  const seen = new Set<string>();
  const kept: VideoEventRow[] = [];
  for (const row of rows) {
    if (!row.event_id || seen.has(row.event_id)) continue;
    seen.add(row.event_id);
    kept.push(row);
  }
  return { rows: kept, duplicates: rows.length - kept.length };
}

type Group = { steps: Map<VideoFunnelAction, Set<string>>; watch: Map<string, number> };
const newGroup = (): Group => ({ steps: new Map(), watch: new Map() });
const groupOf = (map: Map<string, Group>, key: string) => {
  let g = map.get(key);
  if (!g) { g = newGroup(); map.set(key, g); }
  return g;
};
const addStep = (g: Group, action: VideoFunnelAction, sid: string) => {
  const set = g.steps.get(action) ?? new Set<string>();
  set.add(sid); g.steps.set(action, set);
};
const stepSize = (g: Group, action: VideoFunnelAction) => g.steps.get(action)?.size ?? 0;
const watchTotals = (watch: Map<string, number>) => {
  let total = 0;
  for (const seconds of watch.values()) total += Math.min(SESSION_WATCH_CAP_SECONDS, seconds);
  total = round1(total);
  return { sessionsMeasured: watch.size, totalSeconds: total, averageSeconds: watch.size ? round1(total / watch.size) : null };
};
const breakdown = (g: Group): VideoBreakdownRow => ({
  impressions: stepSize(g, "impression"), clicks: stepSize(g, "click"), starts: stepSize(g, "start"),
  completes: stepSize(g, "complete"), errors: stepSize(g, "error"),
  completionRate: rate(stepSize(g, "complete"), stepSize(g, "start")),
  averageSeconds: watchTotals(g.watch).averageSeconds,
});

export function summarizeVideoEngagement(rows: VideoEventRow[]): VideoEngagementSummary {
  const seenEvents = new Set<string>();
  const seenAttemptSteps = new Set<string>();
  const all = newGroup();
  const browserSets = new Map<VideoFunnelAction, Set<string>>();
  const placements = new Map<string, Group>();
  const devices = new Map<string, Group>();
  const attempts = new Set<string>();
  const errorCodes = new Map<string, Set<string>>();
  let duplicates = 0;

  for (const row of rows) {
    const sid = row.session_id?.trim();
    if (!sid || !row.event_id) continue;
    if (seenEvents.has(row.event_id)) { duplicates += 1; continue; }
    seenEvents.add(row.event_id);
    const placement = row.placement?.trim() || "unknown";
    const device = row.device_type?.trim() || "unknown";

    if (row.action === "watch_time") {
      const seconds = Number(row.watched_seconds);
      if (!Number.isFinite(seconds) || seconds <= 0) continue;
      for (const g of [all, groupOf(placements, placement), groupOf(devices, device)]) g.watch.set(sid, (g.watch.get(sid) ?? 0) + seconds);
      continue;
    }
    if (!isFunnelAction(row.action)) continue;
    // The same step twice in one attempt is a repeat; a new attempt is a replay.
    const attempt = row.play_id?.trim() || `session:${sid}`;
    const stepKey = `${row.action === "impression" ? `session:${sid}:${placement}` : attempt}|${row.action}`;
    if (seenAttemptSteps.has(stepKey)) { duplicates += 1; continue; }
    seenAttemptSteps.add(stepKey);

    for (const g of [all, groupOf(placements, placement), groupOf(devices, device)]) addStep(g, row.action, sid);
    const browser = row.visitor_id?.trim();
    if (browser) { const b = browserSets.get(row.action) ?? new Set<string>(); b.add(browser); browserSets.set(row.action, b); }
    if (row.action === "start") attempts.add(attempt);
    if (row.action === "error") {
      const code = row.error_code?.trim() || "unknown";
      const set = errorCodes.get(code) ?? new Set<string>();
      set.add(sid); errorCodes.set(code, set);
    }
  }

  const sessions = Object.fromEntries(VIDEO_FUNNEL_ACTIONS.map((a) => [a, stepSize(all, a)])) as Record<VideoFunnelAction, number>;
  const browsers = Object.fromEntries(VIDEO_FUNNEL_ACTIONS.map((a) => [a, browserSets.get(a)?.size ?? 0])) as Record<VideoFunnelAction, number>;
  const firstPlays = browsers.start || sessions.start;

  return {
    recordsRead: rows.length,
    duplicateRecordsIgnored: duplicates,
    sessions,
    browsers,
    attempts: attempts.size,
    repeatPlays: Math.max(0, attempts.size - firstPlays),
    // Impressions were not recorded before this release, so a rate is shown
    // only when the impressions cover the clicks.
    clickRate: sessions.impression >= sessions.click ? rate(sessions.click, sessions.impression) : null,
    startRate: sessions.click >= sessions.start ? rate(sessions.start, sessions.click) : null,
    completionRate: rate(sessions.complete, sessions.start),
    reached: {
      progress_25: rate(sessions.progress_25, sessions.start), progress_50: rate(sessions.progress_50, sessions.start),
      progress_75: rate(sessions.progress_75, sessions.start), complete: rate(sessions.complete, sessions.start),
    },
    watch: watchTotals(all.watch),
    errorsByCode: [...errorCodes.entries()].map(([code, set]) => ({ code, sessions: set.size }))
      .sort((a, b) => b.sessions - a.sessions || a.code.localeCompare(b.code)),
    byPlacement: [...placements.entries()].map(([placement, g]) => ({ placement, ...breakdown(g) }))
      .sort((a, b) => b.starts - a.starts || a.placement.localeCompare(b.placement)),
    byDevice: [...devices.entries()].map(([device, g]) => ({ device, ...breakdown(g) }))
      .sort((a, b) => b.starts - a.starts || a.device.localeCompare(b.device)),
  };
}

export type VideoTrafficFilter = IntroVideoTrafficClass | "all";
export type VideoEngagementReport = {
  /** One summary per traffic class plus every record together. */
  summaries: Record<VideoTrafficFilter, VideoEngagementSummary>;
  /** Records and sessions per class, after removing repeated event ids. */
  classes: Array<{ trafficClass: IntroVideoTrafficClass; records: number; sessions: number; sessionsStarted: number }>;
  recordsRead: number;
  duplicateRecordsIgnored: number;
};

/** Splits the records by traffic class so public figures never include the rest. */
export function buildVideoEngagementReport(input: VideoEventRow[]): VideoEngagementReport {
  const { rows, duplicates } = dedupeVideoRows(input);
  const byClass = new Map<IntroVideoTrafficClass, VideoEventRow[]>(INTRO_VIDEO_TRAFFIC_CLASSES.map((c) => [c, []]));
  for (const row of rows) byClass.get(videoTrafficClass(row))?.push(row);
  const all = summarizeVideoEngagement(rows);
  const summaries = { all } as Record<VideoTrafficFilter, VideoEngagementSummary>;
  const classes: VideoEngagementReport["classes"] = [];
  for (const trafficClass of INTRO_VIDEO_TRAFFIC_CLASSES) {
    const classRows = byClass.get(trafficClass) ?? [];
    const summary = summarizeVideoEngagement(classRows);
    summaries[trafficClass] = summary;
    classes.push({
      trafficClass, records: classRows.length,
      sessions: new Set(classRows.map((r) => r.session_id).filter(Boolean)).size, sessionsStarted: summary.sessions.start,
    });
  }
  return { summaries, classes, recordsRead: input.length, duplicateRecordsIgnored: duplicates + all.duplicateRecordsIgnored };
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
