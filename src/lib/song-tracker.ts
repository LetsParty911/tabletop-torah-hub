/**
 * Listening tracker for the featured song. Counts only audio that actually
 * advanced while playing: pauses, seeks and stalls add nothing.
 */
export const QUALIFIED_SECONDS = 10;
const PROGRESS_REPORT_SECONDS = 15;
const MAX_STEP_SECONDS = 2;

export type SongEventName =
  | "song_play_click" | "song_play_start" | "song_qualified" | "song_milestone"
  | "song_listen" | "song_download_click" | "song_error";

export type SongEmit = (name: SongEventName, data: Record<string, unknown>) => void;

export function createSongTracker(emit: SongEmit, newId: () => string, durationSeconds: () => number) {
  let playId: string | null = null;
  let plays = 0;
  let position: number | null = null;
  let listened = 0;
  let reported = 0;
  let qualified = false;
  let covered = new Set<number>();
  let milestones = new Set<number>();

  const data = (extra: Record<string, unknown> = {}) => ({ play_id: playId, play_number: plays, ...extra });

  function flush() {
    const total = Math.round(listened);
    if (!playId || total <= reported) return;
    reported = total;
    // Cumulative per play: reports keep the largest value, so repeats are harmless.
    emit("song_listen", data({ listened_seconds: total }));
  }

  return {
    click() { emit("song_play_click", {}); },
    downloadClick() { emit("song_download_click", {}); },
    playing(at: number) {
      if (!playId) {
        playId = newId();
        plays += 1;
        listened = reported = 0;
        qualified = false;
        covered = new Set();
        milestones = new Set();
        emit("song_play_start", data({ repeat: plays > 1 }));
      }
      position = at;
    },
    time(at: number) {
      if (!playId || position === null) return;
      const step = at - position;
      position = at;
      if (step <= 0 || step > MAX_STEP_SECONDS) return;
      listened += step;
      for (let s = Math.floor(at - step); s < Math.floor(at); s += 1) covered.add(s);
      if (!qualified && listened >= QUALIFIED_SECONDS) {
        qualified = true;
        emit("song_qualified", data());
        flush();
      }
      const length = durationSeconds();
      for (const percent of [25, 50, 75, 100]) {
        // 100% allows for the last partial seconds of the file.
        const needed = Math.floor(length * (percent === 100 ? 0.98 : percent / 100));
        if (needed > 0 && covered.size >= needed && !milestones.has(percent)) {
          milestones.add(percent);
          emit("song_milestone", data({ percent }));
        }
      }
      if (listened - reported >= PROGRESS_REPORT_SECONDS) flush();
    },
    /** Seeking or buffering: the jump is not listening. */
    interrupt() { position = null; },
    pause() { position = null; flush(); },
    ended() { flush(); playId = null; position = null; },
    flush,
    error(code: string) { emit("song_error", data({ error_code: code })); },
  };
}
