/**
 * Listening tracker for the featured song. Pure logic with no browser calls, so
 * it can be tested on its own. It counts only audio that actually advanced
 * while playing: pauses, seeks and jumps add nothing.
 */
export type SongPlacement = "song_page" | "mini_bar" | "homepage_banner";

export type SongEventName =
  | "song_impression"
  | "song_page_view"
  | "song_select"
  | "song_lyrics_open"
  | "song_play_click"
  | "song_play_start"
  | "song_pause"
  | "song_resume"
  | "song_listen"
  | "song_milestone"
  | "song_download_click"
  | "song_download_error"
  | "song_error";

export type SongEmit = (name: SongEventName, data: Record<string, unknown>) => void;

/** Listening time at which a visitor counts as an engaged listener. */
export const ENGAGED_SECONDS = 30;
/** Share of the song that must actually be heard to count as a completed listen. */
export const COMPLETE_SHARE = 0.95;
// Time heard is saved at these points and then every half minute, which keeps
// database writes low while a closed tab loses little.
const FIRST_SAVE_SECONDS = 10;
const SAVE_EVERY_SECONDS = 30;
/** How far the song may run ahead of the clock before the step is treated as a jump. */
const CLOCK_SLACK_SECONDS = 1.5;

export function createSongTracker(
  emit: SongEmit,
  newId: () => string,
  durationSeconds: () => number,
  now: () => number = () => Date.now(),
) {
  let playId: string | null = null;
  let plays = 0;
  let placement: SongPlacement = "song_page";
  let advancing = false;
  let pauseRecorded = false;
  let position: number | null = null;
  let clock = 0;
  let listened = 0;
  let saved = 0;
  let nextSave = FIRST_SAVE_SECONDS;
  let heard = new Set<number>();
  let milestones = new Set<number>();
  let errorRecorded = false;

  const data = (extra: Record<string, unknown> = {}) => ({
    play_id: playId,
    play_number: plays,
    listened_seconds: Math.floor(listened),
    placement,
    ...extra,
  });

  function save() {
    if (!playId || Math.floor(listened) <= saved) return;
    saved = Math.floor(listened);
    // A running total for this play: reports keep the largest value.
    emit("song_listen", data());
  }

  function checkMilestones() {
    const length = durationSeconds();
    if (!(length > 0)) return;
    for (const percent of [25, 50, 75, 100]) {
      const needed = Math.floor(length * (percent === 100 ? COMPLETE_SHARE : percent / 100));
      if (needed > 0 && heard.size >= needed && !milestones.has(percent)) {
        milestones.add(percent);
        emit("song_milestone", data({ percent }));
      }
    }
  }

  function advance(at: number) {
    if (!playId || !advancing) return;
    const time = now();
    if (position === null) {
      position = at;
      clock = time;
      return;
    }
    const step = at - position;
    const elapsed = (time - clock) / 1000;
    position = at;
    clock = time;
    // Measured against the clock rather than a fixed limit, so a phone that
    // reports progress rarely while locked still has its listening counted.
    if (step <= 0 || step > elapsed + CLOCK_SLACK_SECONDS) return;
    listened += step;
    for (let second = Math.floor(at - step); second < Math.floor(at); second += 1)
      heard.add(second);
    checkMilestones();
    if (listened >= nextSave) {
      nextSave = nextSave < SAVE_EVERY_SECONDS ? SAVE_EVERY_SECONDS : nextSave + SAVE_EVERY_SECONDS;
      save();
    }
  }

  function endPlay() {
    playId = null;
    advancing = false;
    pauseRecorded = false;
    position = null;
  }

  return {
    /** The visitor tapped play. */
    playClick(from: SongPlacement) {
      placement = from;
      errorRecorded = false;
      emit("song_play_click", { placement: from });
    },
    /** Sound is really coming out. */
    playing(at: number) {
      if (!playId) {
        playId = newId();
        plays += 1;
        listened = saved = 0;
        nextSave = FIRST_SAVE_SECONDS;
        heard = new Set();
        milestones = new Set();
        emit("song_play_start", data({ repeat: plays > 1 }));
      } else if (pauseRecorded) {
        emit("song_resume", data({ position_seconds: Math.floor(at) }));
      }
      pauseRecorded = false;
      advancing = true;
      position = at;
      clock = now();
    },
    time: advance,
    /** The visitor moved through the song: the jump is not listening. */
    seeking() {
      position = null;
    },
    pause(at: number) {
      if (!playId) return;
      advance(at);
      advancing = false;
      if (pauseRecorded) return;
      pauseRecorded = true;
      save();
      emit("song_pause", data({ position_seconds: Math.floor(at) }));
    },
    /** The song ran to its end, or the visitor closed the player. */
    stop(at: number) {
      if (!playId) return;
      advance(at);
      save();
      endPlay();
    },
    /** Save the time heard so far, such as when the page is being left. */
    save,
    error(code: string) {
      if (errorRecorded) return;
      errorRecorded = true;
      advancing = false;
      emit("song_error", data({ error_code: code }));
    },
  };
}

export type SongTracker = ReturnType<typeof createSongTracker>;
