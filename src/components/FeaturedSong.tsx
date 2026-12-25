import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Pause, Play } from "lucide-react";
import { FEATURED_SONG } from "@/lib/featured-song";
import { newActionId, trackFp } from "@/lib/first-party-analytics";
import { createSongTracker } from "@/lib/song-tracker";

function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function FeaturedSongPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState<number>(FEATURED_SONG.durationSeconds);
  const [failed, setFailed] = useState(false);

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

  async function toggle() {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) { element.pause(); return; }
    tracker.click();
    try {
      await element.play();
      setFailed(false);
    } catch (cause) {
      tracker.error(cause instanceof Error ? cause.name : "play_failed");
      setFailed(true);
    }
  }

  return (
    <div className="space-y-4">
      <audio
        ref={audio}
        src={FEATURED_SONG.audioUrl}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPlaying={(event) => tracker.playing(event.currentTarget.currentTime)}
        onSeeking={() => tracker.interrupt()}
        onSeeked={(event) => { if (!event.currentTarget.paused) tracker.playing(event.currentTarget.currentTime); }}
        onWaiting={() => tracker.interrupt()}
        onPause={() => { setPlaying(false); tracker.pause(); }}
        onEnded={() => { setPlaying(false); tracker.ended(); }}
        onTimeUpdate={(event) => {
          setTime(event.currentTarget.currentTime);
          tracker.time(event.currentTarget.currentTime);
        }}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onError={(event) => {
          tracker.error("media_" + (event.currentTarget.error?.code ?? 0));
          setFailed(true);
        }}
      />
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={(playing ? "Pause " : "Play ") + FEATURED_SONG.title}
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#c49a45] text-[#09213c] shadow-lg transition hover:bg-[#dab56a] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#fdf9f3]"
        >
          {playing
            ? <Pause size={28} fill="currentColor" aria-hidden="true" />
            : <Play size={28} fill="currentColor" className="ml-1" aria-hidden="true" />}
        </button>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={Math.round(duration)}
            step={1}
            value={Math.min(Math.round(time), Math.round(duration))}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (audio.current) audio.current.currentTime = next;
              setTime(next);
            }}
            aria-label="Position in song"
            aria-valuetext={formatTime(time) + " of " + formatTime(duration)}
            className="h-8 w-full cursor-pointer accent-[#c49a45]"
          />
          <div className="flex justify-between text-xs tabular-nums text-[#fdf9f3]/80">
            <span>{formatTime(time)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      </div>
      {failed && <p role="alert" className="text-sm text-[#f3d9a4]">The song could not play here. Please use the download button.</p>}
      <p className="text-center text-sm leading-relaxed text-[#fdf9f3]">
        Play the song while you're visiting, and feel free to download it. It's free.
      </p>
      <a
        href={FEATURED_SONG.audioUrl}
        download={FEATURED_SONG.downloadName}
        onClick={() => tracker.downloadClick()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-[#c49a45] px-5 py-2 font-semibold text-[#f3d9a4] transition hover:bg-[#c49a45] hover:text-[#09213c] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#fdf9f3]"
      >
        <Download size={18} aria-hidden="true" /> Download the song, free
      </a>
    </div>
  );
}

export function FeaturedSongBanner() {
  return (
    <Link
      to="/parsha-in-song"
      className="order-1 mx-auto flex w-full max-w-2xl items-center gap-3 rounded-xl border border-[#c49a45] bg-[#09213c] p-2.5 text-left text-[#fdf9f3] shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c49a45] sm:order-none"
    >
      <img src={FEATURED_SONG.squareCoverUrl} alt="" width={64} height={64} className="h-16 w-16 shrink-0 rounded-lg border border-[#c49a45]/60 object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold uppercase tracking-widest text-[#e0bd72]">New song · {FEATURED_SONG.parsha}</span>
        <span className="block font-serif text-lg font-bold leading-tight">{FEATURED_SONG.title}</span>
        <span className="block text-xs text-[#fdf9f3]/80">Listen or download free</span>
      </span>
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#c49a45] text-[#09213c]">
        <Play size={20} fill="currentColor" className="ml-0.5" />
      </span>
    </Link>
  );
}
