// Pure helpers for the 90-second introduction video.
// Progress is measured from seconds actually played, never from the seek
// position, so skipping ahead cannot claim a milestone that was not watched.

export const INTRO_VIDEO_ID = "tftt-introduction-90s";
export const INTRO_VIDEO_MILESTONES = [25, 50, 75] as const;
export const INTRO_VIDEO_ACTIONS = [
  "impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete", "watch_time",
] as const;
export type IntroVideoAction = (typeof INTRO_VIDEO_ACTIONS)[number];
export const INTRO_VIDEO_PLACEMENTS = ["homepage", "about"] as const;
/** Upper bound for one reported stretch of playback, in seconds. */
export const INTRO_VIDEO_MAX_WATCH_SECONDS = 600;

/** Adds the playback between two timeupdate ticks; seeks and pauses add nothing. */
export function accumulateWatched(watched: number, previousTime: number, currentTime: number): number {
  const delta = currentTime - previousTime;
  if (!Number.isFinite(delta) || delta <= 0 || delta > 2) return watched;
  return watched + delta;
}

/** Milestones reached by the watched seconds, in order. */
export function reachedMilestones(watchedSeconds: number, durationSeconds: number): IntroVideoAction[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [];
  const percent = (watchedSeconds / durationSeconds) * 100;
  return INTRO_VIDEO_MILESTONES.filter((m) => percent >= m).map((m) => `progress_${m}` as IntroVideoAction);
}

/** Completion needs the player's own ended event plus most of the video played. */
export function isGenuineCompletion(watchedSeconds: number, durationSeconds: number): boolean {
  return Number.isFinite(durationSeconds) && durationSeconds > 0 && watchedSeconds / durationSeconds >= 0.9;
}

const STORAGE_KEY = "tftt_intro_video_reported";

/** True the first time an action is seen in this browser session; false after. */
export function claimOncePerSession(action: IntroVideoAction, memory: Set<string>): boolean {
  if (memory.has(action)) return false;
  let stored: string[] = [];
  try {
    stored = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "[]") as string[];
    if (!Array.isArray(stored)) stored = [];
  } catch { stored = []; }
  memory.add(action);
  if (stored.includes(action)) return false;
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...stored, action])); } catch { /* memory only */ }
  return true;
}

/**
 * Seconds played since the last report, rounded to 0.1s. Returns 0 until at
 * least one new second was played, so pauses and reopenings add nothing.
 */
export function unreportedWatchSeconds(watchedSeconds: number, reportedSeconds: number): number {
  const delta = watchedSeconds - reportedSeconds;
  if (!Number.isFinite(delta) || delta < 1) return 0;
  return Math.min(INTRO_VIDEO_MAX_WATCH_SECONDS, Math.round(delta * 10) / 10);
}

export type IntroVideoRow = {
  event_id: string; occurred_at: string; visitor_id: string; session_id: string;
  video: string; action: IntroVideoAction; placement: "homepage" | "about" | "unknown";
  device_type: string; watched_seconds: number | null;
};

/**
 * Builds the stored video row from an incoming browser event. Only the fields
 * below are kept: referral, campaign, location and browser details are never
 * copied, so video activity stays independent of every advertising campaign.
 */
export function toIntroVideoRow(event: Record<string, unknown>, occurredAt: string, deviceType: string): IntroVideoRow | null {
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const eventId = text(event["event_id"], 100), visitorId = text(event["visitor_id"], 100), sessionId = text(event["session_id"], 100);
  const meta = event["metadata"] && typeof event["metadata"] === "object" && !Array.isArray(event["metadata"])
    ? (event["metadata"] as Record<string, unknown>) : {};
  const action = INTRO_VIDEO_ACTIONS.find((a) => a === meta["action"]);
  if (!eventId || !visitorId || !sessionId || !action) return null;
  const placement = INTRO_VIDEO_PLACEMENTS.find((p) => p === meta["placement"]) ?? "unknown";
  let watched: number | null = null;
  if (action === "watch_time") {
    const n = Number(meta["watched_seconds"]);
    if (!Number.isFinite(n) || n <= 0) return null;
    watched = Math.min(INTRO_VIDEO_MAX_WATCH_SECONDS, Math.round(n * 10) / 10);
  }
  return {
    event_id: eventId, occurred_at: occurredAt, visitor_id: visitorId, session_id: sessionId,
    video: text(meta["video"], 80) ?? INTRO_VIDEO_ID, action, placement,
    device_type: deviceType || "unknown", watched_seconds: watched,
  };
}
