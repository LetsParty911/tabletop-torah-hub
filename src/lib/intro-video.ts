// Pure helpers for the 90-second introduction video.
// Progress is measured from the parts of the video actually played, never from
// the seek position, so skipping ahead cannot claim a milestone or a finish
// that was not watched.

export const INTRO_VIDEO_ID = "tftt-introduction-90s";
export const INTRO_VIDEO_MILESTONES = [25, 50, 75] as const;
/**
 * click = the player was opened; start = the video really began playing;
 * complete = 100% genuinely watched; ended_skipped = the end was reached by
 * skipping ahead; watch_time = seconds played since the last report.
 */
export const INTRO_VIDEO_ACTIONS = [
  "impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete", "ended_skipped", "watch_time", "error",
] as const;
export type IntroVideoAction = (typeof INTRO_VIDEO_ACTIONS)[number];
/** Actions the table accepted before the audit columns were added. */
export const INTRO_VIDEO_LEGACY_ACTIONS: readonly IntroVideoAction[] = [
  "impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete", "watch_time",
];
export const INTRO_VIDEO_PLACEMENTS = ["homepage", "about"] as const;
/** Upper bound for one reported stretch of playback, in seconds. */
export const INTRO_VIDEO_MAX_WATCH_SECONDS = 600;
/** Share of the video that must really have played for a finish to count. */
export const INTRO_VIDEO_COMPLETION_SHARE = 0.995;

export const INTRO_VIDEO_TRAFFIC_CLASSES = ["public", "owner", "internal", "automated_qa", "preview", "unknown"] as const;
export type IntroVideoTrafficClass = (typeof INTRO_VIDEO_TRAFFIC_CLASSES)[number];
export const INTRO_VIDEO_TRAFFIC_LABELS: Record<IntroVideoTrafficClass, string> = {
  public: "Public readers",
  owner: "Owner devices",
  internal: "Internal / test records",
  automated_qa: "Builder QA and automated checks",
  preview: "Editor preview",
  unknown: "Unknown / Legacy",
};

export const INTRO_VIDEO_ERROR_CODES = ["aborted", "network", "decode", "src_not_supported", "unknown"] as const;
export type IntroVideoErrorCode = (typeof INTRO_VIDEO_ERROR_CODES)[number];

/** Coarse category for the browser's media error number; never the raw message. */
export function mediaErrorCode(code: number | null | undefined): IntroVideoErrorCode {
  if (code === 1) return "aborted";
  if (code === 2) return "network";
  if (code === 3) return "decode";
  if (code === 4) return "src_not_supported";
  return "unknown";
}

export function createPlayId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch { /* fall through */ }
  return `play-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Adds the playback between two timeupdate ticks; seeks and pauses add nothing. */
export function accumulateWatched(watched: number, previousTime: number, currentTime: number, maxStep = 2): number {
  const delta = currentTime - previousTime;
  if (!Number.isFinite(delta) || delta <= 0 || delta > maxStep) return watched;
  return watched + delta;
}

/**
 * Marks the whole seconds of the video played between two ticks. Watching the
 * same part twice marks it once, so repeats cannot stand in for unseen parts.
 */
export function markCovered(covered: Set<number>, previousTime: number, currentTime: number, maxStep = 2): void {
  const delta = currentTime - previousTime;
  if (!Number.isFinite(delta) || delta <= 0 || delta > maxStep) return;
  const last = Math.floor(currentTime - 0.001);
  for (let second = Math.max(0, Math.floor(previousTime)); second <= last; second += 1) covered.add(second);
}

/** Milestones reached by the seconds of the video actually seen, in order. */
export function reachedMilestones(watchedSeconds: number, durationSeconds: number): IntroVideoAction[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [];
  const percent = (watchedSeconds / durationSeconds) * 100;
  return INTRO_VIDEO_MILESTONES.filter((m) => percent >= m).map((m) => `progress_${m}` as IntroVideoAction);
}

/** Completion needs the player's own ended event plus nearly all of the video seen. */
export function isGenuineCompletion(watchedSeconds: number, durationSeconds: number): boolean {
  return Number.isFinite(durationSeconds) && durationSeconds > 0 && watchedSeconds / durationSeconds >= INTRO_VIDEO_COMPLETION_SHARE;
}

const STORAGE_KEY = "tftt_intro_video_reported";

/**
 * True the first time an action is seen in this browser session; false after.
 * A scope (the placement) keeps the homepage and About banners independent.
 */
export function claimOncePerSession(action: IntroVideoAction, memory: Set<string>, scope?: string): boolean {
  const key = scope ? `${action}:${scope}` : action;
  if (memory.has(key)) return false;
  let stored: string[] = [];
  try {
    stored = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "[]") as string[];
    if (!Array.isArray(stored)) stored = [];
  } catch { stored = []; }
  memory.add(key);
  if (stored.includes(key)) return false;
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...stored, key])); } catch { /* memory only */ }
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

export type IntroVideoSignal = {
  action: IntroVideoAction; play_id: string; watched_seconds?: number; error_code?: IntroVideoErrorCode;
};

/**
 * Follows one opened player. Every opening is one playback attempt with its
 * own id; playing again after the video ended starts a new attempt. Within an
 * attempt each step is reported once, and each played second is reported once
 * however many times the player pauses, hides or closes.
 */
export function createPlaybackTracker(emit: (signal: IntroVideoSignal) => void, newId: () => string = createPlayId) {
  let playId = newId();
  let claimed = new Set<IntroVideoAction>();
  let covered = new Set<number>();
  let watched = 0, reported = 0, lastTime = 0, ended = false, seeking = false;

  const once = (action: IntroVideoAction, extra: Partial<IntroVideoSignal> = {}) => {
    if (claimed.has(action)) return;
    claimed.add(action);
    emit({ action, play_id: playId, ...extra });
  };
  const flush = () => {
    const seconds = unreportedWatchSeconds(watched, reported);
    if (!seconds) return;
    reported = watched;
    emit({ action: "watch_time", play_id: playId, watched_seconds: seconds });
  };
  const restart = () => {
    playId = newId(); claimed = new Set(); covered = new Set();
    watched = 0; reported = 0; ended = false; seeking = false;
  };

  return {
    playId: () => playId,
    /** The visitor opened the player. Not playback. */
    opened() { once("click"); },
    /** The browser reports that frames are really playing. */
    playing(currentTime: number) {
      if (ended) { flush(); restart(); }
      lastTime = currentTime;
      once("start");
    },
    seeking() { seeking = true; },
    seeked(currentTime: number) { seeking = false; lastTime = currentTime; },
    tick(currentTime: number, durationSeconds: number, idle: boolean, playbackRate = 1) {
      if (idle || seeking || ended) { lastTime = currentTime; return; }
      // A faster playback speed moves further between two ticks; a jump beyond
      // that is a skip and adds nothing.
      const speed = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      const maxStep = 2 * Math.max(1, speed);
      markCovered(covered, lastTime, currentTime, maxStep);
      // Duration is actual viewing time, not media-position seconds: at double
      // speed two seconds of the video take one second to watch.
      watched += accumulateWatched(0, lastTime, currentTime, maxStep) / speed;
      lastTime = currentTime;
      for (const action of reachedMilestones(covered.size, durationSeconds)) once(action);
    },
    /** Paused, hidden or closed: report the seconds played so far, once. */
    flush,
    ended(durationSeconds: number) {
      if (!claimed.has("start")) return;
      ended = true;
      once(isGenuineCompletion(covered.size, durationSeconds) ? "complete" : "ended_skipped");
      flush();
    },
    error(code: IntroVideoErrorCode) { once("error", { error_code: code }); flush(); },
  };
}
export type PlaybackTracker = ReturnType<typeof createPlaybackTracker>;

// ---------------------------------------------------------------------------
// Traffic classification (decided on the server, never read from the browser)
// ---------------------------------------------------------------------------

const PUBLISHED_SITE_HOSTS: readonly string[] = [
  "torahforthetable.com", "www.torahforthetable.com", "torahforthetable.org", "www.torahforthetable.org",
  "torahforthetable.lovable.app",
];

export function hostOf(value: string | null | undefined): string {
  const raw = value?.trim().toLowerCase() ?? "";
  if (!raw) return "";
  try { return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname; } catch { return ""; }
}

function isPreviewSiteHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host.includes("preview--") ||
    host.endsWith(".lovableproject.com") || host === "lovable.dev" || host.endsWith(".lovable.dev");
}

/**
 * Strongest exact evidence first. "public" needs positive evidence: the
 * published site's own address and a known, ordinary network. Anything short
 * of that is "unknown", never assumed to be a reader.
 */
export function classifyIntroVideoTraffic(input: {
  /** Signed owner-device marker verified by the server. */
  ownerDevice: boolean;
  /** Network organization is exactly one of the builder's test networks. */
  qaNetwork: boolean;
  /** Cloud hosting / security-scanning network. */
  infrastructureNetwork: boolean;
  /** The network organization could be looked up at all. */
  networkKnown: boolean;
  /** Address of the page that sent the event (Origin, else Referer, else Host). */
  siteHost: string | null | undefined;
}): IntroVideoTrafficClass {
  if (input.ownerDevice) return "owner";
  if (input.qaNetwork) return "automated_qa";
  const host = hostOf(input.siteHost);
  if (host && isPreviewSiteHost(host)) return "preview";
  if (!PUBLISHED_SITE_HOSTS.includes(host) || !input.networkKnown || input.infrastructureNetwork) return "unknown";
  return "public";
}

export type IntroVideoRow = {
  event_id: string; occurred_at: string; visitor_id: string; session_id: string;
  video: string; action: IntroVideoAction; placement: "homepage" | "about" | "unknown";
  device_type: string; watched_seconds: number | null;
  play_id: string | null; traffic_class: IntroVideoTrafficClass; error_code: IntroVideoErrorCode | null;
};

/**
 * Builds the stored video row from an incoming browser event. Only the fields
 * below are kept: referral, campaign, location and browser details are never
 * copied, so video activity stays independent of every advertising campaign.
 * The traffic class comes from the server's own checks, never from the event.
 */
export function toIntroVideoRow(
  event: Record<string, unknown>, occurredAt: string, deviceType: string, trafficClass: IntroVideoTrafficClass = "unknown",
): IntroVideoRow | null {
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
  const playId = text(meta["play_id"], 64);
  return {
    event_id: eventId, occurred_at: occurredAt, visitor_id: visitorId, session_id: sessionId,
    video: text(meta["video"], 80) ?? INTRO_VIDEO_ID, action, placement,
    device_type: deviceType || "unknown", watched_seconds: watched,
    play_id: playId && /^[A-Za-z0-9-]{8,64}$/.test(playId) ? playId : null,
    traffic_class: INTRO_VIDEO_TRAFFIC_CLASSES.find((c) => c === trafficClass) ?? "unknown",
    error_code: action === "error" ? (INTRO_VIDEO_ERROR_CODES.find((c) => c === meta["error_code"]) ?? "unknown") : null,
  };
}

/** True when the database has not received the audit columns yet. */
export function isIntroVideoSchemaBehind(message: string | null | undefined): boolean {
  return /play_id|traffic_class|error_code|intro_video_events_action_check/i.test(message ?? "");
}

/**
 * Rows the table can hold before the audit columns exist. Only rows that would
 * be read back as Unknown / Legacy anyway are kept: owner, preview and test
 * activity is left out rather than stored without its label.
 */
export function toLegacyIntroVideoRows(rows: IntroVideoRow[]): Array<Omit<IntroVideoRow, "play_id" | "traffic_class" | "error_code">> {
  return rows
    .filter((r) => (r.traffic_class === "public" || r.traffic_class === "unknown") && INTRO_VIDEO_LEGACY_ACTIONS.includes(r.action))
    .map(({ play_id: _p, traffic_class: _t, error_code: _e, ...rest }) => rest);
}
