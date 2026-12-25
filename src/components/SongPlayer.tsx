import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Pause, Play, X } from "lucide-react";
import { FEATURED_SONG, formatSongTime } from "@/lib/featured-song";
import { newActionId, trackFp } from "@/lib/first-party-analytics";
import { createSongTracker } from "@/lib/song-tracker";

type SongControls = {
  toggle: () => Promise<void>;
  seek: (seconds: number) => void;
  /** Fetch the song's length ahead of time, for the song's own page. */
  prepare: () => void;
  close: () => void;
  /** Count a tap on the download link; the file itself is served directly. */
  downloadClick: () => void;
  isPlaying: () => boolean;
};

type SongStatus = {
  playing: boolean;
  /** True from the first play until the song ends or the visitor closes it. */
  started: boolean;
  time: number;
  duration: number;
  failed: boolean;
};

// Two contexts, so parts that only need the controls do not redraw with every tick.
const ControlsContext = createContext<SongControls | null>(null);
const StatusContext = createContext<SongStatus | null>(null);

export function useSongControls(): SongControls {
  const controls = useContext(ControlsContext);
  if (!controls) throw new Error("useSongControls needs SongPlayerProvider");
  return controls;
}

export function useSongStatus(): SongStatus {
  const status = useContext(StatusContext);
  if (!status) throw new Error("useSongStatus needs SongPlayerProvider");
  return status;
}

/** Holds the one audio element above the pages, so the song keeps playing between them. */
export function SongPlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState<number>(FEATURED_SONG.durationSeconds);
  const [failed, setFailed] = useState(false);
  // Lives with the audio element, so listening on other pages is counted too.
  const [tracker] = useState(() => createSongTracker(
    (name, data) => trackFp(name, {
      parsha: FEATURED_SONG.parsha,
      jewish_year: FEATURED_SONG.year,
      metadata: { song_id: FEATURED_SONG.id, ...data },
    }),
    newActionId,
    () => audio.current?.duration || FEATURED_SONG.durationSeconds,
  ));

  // Keep the last seconds when the reader leaves or switches apps.
  useEffect(() => {
    window.addEventListener("pagehide", tracker.flush);
    document.addEventListener("visibilitychange", tracker.flush);
    return () => {
      window.removeEventListener("pagehide", tracker.flush);
      document.removeEventListener("visibilitychange", tracker.flush);
      tracker.flush();
    };
  }, [tracker]);

  const controls = useMemo<SongControls>(() => ({
    async toggle() {
      const element = audio.current;
      if (!element) return;
      if (!element.paused) { element.pause(); return; }
      setFailed(false);
      tracker.click();
      if (element.error) element.load();
      try {
        await element.play();
      } catch (error) {
        // Pausing while the song is still loading is not a failure.
        const reason = (error as DOMException | undefined)?.name;
        if (reason !== "AbortError") {
          tracker.error(reason ?? "play_failed");
          setFailed(true);
        }
      }
    },
    seek(seconds) {
      if (audio.current) audio.current.currentTime = seconds;
      setTime(seconds);
    },
    prepare() {
      const element = audio.current;
      if (!element || element.readyState > 0 || !element.paused) return;
      element.preload = "metadata";
      element.load();
    },
    close() {
      const element = audio.current;
      if (element) { element.pause(); element.currentTime = 0; }
      // Closing the player finishes this listen; the next play is a new one.
      tracker.ended();
      setStarted(false);
      setTime(0);
    },
    downloadClick: () => tracker.downloadClick(),
    isPlaying: () => !!audio.current && !audio.current.paused,
  }), [tracker]);

  const status = useMemo<SongStatus>(
    () => ({ playing, started, time, duration, failed }),
    [playing, started, time, duration, failed],
  );

  // Only one thing should be heard at a time, such as when a video is opened.
  useEffect(() => {
    const pauseForOtherSound = (event: Event) => {
      const other = event.target;
      if (other instanceof HTMLMediaElement && other !== audio.current && !other.muted) audio.current?.pause();
    };
    document.addEventListener("play", pauseForOtherSound, true);
    return () => document.removeEventListener("play", pauseForOtherSound, true);
  }, []);

  return (
    <ControlsContext.Provider value={controls}>
      <StatusContext.Provider value={status}>
        {children}
        <audio
          ref={audio}
          data-testid="featured-song-audio"
          src={FEATURED_SONG.audioUrl}
          preload="none"
          onPlay={() => { setPlaying(true); setStarted(true); }}
          onPlaying={(event) => tracker.playing(event.currentTarget.currentTime)}
          onSeeking={() => tracker.interrupt()}
          onSeeked={(event) => { if (!event.currentTarget.paused) tracker.playing(event.currentTarget.currentTime); }}
          onWaiting={() => tracker.interrupt()}
          onPause={() => { setPlaying(false); tracker.pause(); }}
          onEnded={() => { setPlaying(false); setStarted(false); tracker.ended(); }}
          onTimeUpdate={(event) => {
            setTime(event.currentTarget.currentTime);
            tracker.time(event.currentTarget.currentTime);
          }}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onError={(event) => {
            tracker.error("media_" + (event.currentTarget.error?.code ?? 0));
            setPlaying(false);
            setFailed(true);
          }}
        />
      </StatusContext.Provider>
    </ControlsContext.Provider>
  );
}

/** The small pause bar shown under the menu on every page except the song's own. */
export function SongMiniBar() {
  const onSongPage = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") === "/parsha-in-song" });
  const { playing, started, time, duration, failed } = useSongStatus();
  const { toggle, close } = useSongControls();
  if (!started || onSongPage) return null;
  const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <section aria-label="Song player" className="border-t border-[#c49a45]/60 bg-[#09213c] text-[#fdf9f3] print:hidden">
      {/* The header is taller while this bar shows, so jump links stop a little lower. */}
      <style>{"html{scroll-padding-top:3.5rem}"}</style>
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-1 sm:px-6">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={(playing ? "Pause " : "Play ") + FEATURED_SONG.title}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#c49a45] text-[#09213c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fdf9f3]"
        >
          {playing
            ? <Pause size={20} fill="currentColor" aria-hidden="true" />
            : <Play size={20} fill="currentColor" className="ml-0.5" aria-hidden="true" />}
        </button>
        <Link to="/parsha-in-song" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center focus-visible:outline-2 focus-visible:outline-[#fdf9f3]">
          <span className="block truncate font-serif text-base font-bold leading-tight">{FEATURED_SONG.title}</span>
          <span className="block truncate text-xs tabular-nums text-[#fdf9f3]/80">
            {failed ? "Could not play. Tap play to try again." : formatSongTime(time) + " of " + formatSongTime(duration)}
          </span>
        </Link>
        <button
          type="button"
          onClick={close}
          aria-label="Close the song player"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#fdf9f3] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#fdf9f3]"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="h-0.5 bg-[#c49a45]" style={{ width: progress + "%" }} />
    </section>
  );
}
