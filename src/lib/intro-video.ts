// Pure helpers for the 90-second introduction video.
// Progress is measured from seconds actually played, never from the seek
// position, so skipping ahead cannot claim a milestone that was not watched.

export const INTRO_VIDEO_ID = "tftt-introduction-90s";
export const INTRO_VIDEO_MILESTONES = [25, 50, 75] as const;
export type IntroVideoAction = "click" | "start" | "progress_25" | "progress_50" | "progress_75" | "complete";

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
