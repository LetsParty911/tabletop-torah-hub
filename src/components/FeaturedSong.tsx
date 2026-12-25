import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Pause, Play } from "lucide-react";
import { useSongControls, useSongStatus } from "@/components/SongPlayer";
import { FEATURED_SONG, formatSongTime } from "@/lib/featured-song";
import { checkSongDownload, trackSong, useSongImpression } from "@/lib/song-analytics-client";
import { getSessionId, getVisitorId } from "@/lib/first-party-analytics";
import { createPdfActionId } from "@/lib/pdf-action-correlation";

export function FeaturedSongPlayer() {
  const { playing, time, duration, failed } = useSongStatus();
  const { toggle, seek, prepare } = useSongControls();
  useEffect(() => { prepare(); }, [prepare]);
  const player = useRef<HTMLDivElement>(null);
  useSongImpression(player, "song_page");
  const lastDownloadClick = useRef(0);

  // The browser still does the download; the link passes through a route that
  // records the request reached the server. Without ids it goes straight to the file.
  function recordDownload(event: React.MouseEvent<HTMLAnchorElement>) {
    // A double tap is one request.
    if (Date.now() - lastDownloadClick.current < 2000) return;
    event.currentTarget.href = FEATURED_SONG.audioUrl;
    try {
      const action = createPdfActionId(globalThis.crypto);
      const visitor = getVisitorId();
      const session = getSessionId();
      if (action && visitor && session) {
        event.currentTarget.href = "/api/song-download?" + new URLSearchParams({ a: action, s: session, v: visitor });
      }
    } catch { /* the song stays downloadable without tracking */ }
    lastDownloadClick.current = Date.now();
    trackSong("song_download_click", { placement: "song_page" });
    void checkSongDownload(FEATURED_SONG.audioUrl);
  }

  return (
    <div ref={player} className="space-y-4">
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
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Position in song"
            aria-valuetext={formatSongTime(time) + " of " + formatSongTime(duration)}
            className="h-8 w-full cursor-pointer accent-[#c49a45]"
          />
          <div className="flex justify-between text-xs tabular-nums text-[#fdf9f3]/80">
            <span>{formatSongTime(time)}</span>
            <span>{formatSongTime(duration)}</span>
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
        onClick={recordDownload}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-[#c49a45] px-5 py-2 font-semibold text-[#f3d9a4] transition hover:bg-[#c49a45] hover:text-[#09213c] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#fdf9f3]"
      >
        <Download size={18} aria-hidden="true" /> Download the song, free
      </a>
    </div>
  );
}

export function FeaturedSongBanner() {
  const banner = useRef<HTMLAnchorElement>(null);
  useSongImpression(banner, "homepage_banner");
  return (
    <Link
      ref={banner}
      to="/parsha-in-song"
      onClick={() => trackSong("song_select", { placement: "homepage_banner" })}
      className="order-1 mx-auto flex w-full max-w-2xl items-center gap-3 rounded-xl border border-[#c49a45] bg-[#09213c] p-1.5 text-left sm:p-2.5 text-[#fdf9f3] shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c49a45] sm:order-none"
    >
      <img src={FEATURED_SONG.squareCoverUrl} alt="" width={64} height={64} className="h-11 w-11 shrink-0 sm:h-16 sm:w-16 rounded-lg border border-[#c49a45]/60 object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold uppercase tracking-widest text-[#e0bd72]">New song · {FEATURED_SONG.parsha}</span>
        <span className="block font-serif text-lg font-bold leading-tight">{FEATURED_SONG.title}</span>
        <span className="hidden text-xs text-[#fdf9f3]/80 sm:block">Listen or download free</span>
      </span>
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#c49a45] text-[#09213c]">
        <Play size={20} fill="currentColor" className="ml-0.5" />
      </span>
    </Link>
  );
}
