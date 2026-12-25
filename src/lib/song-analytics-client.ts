import { useEffect, type RefObject } from "react";
import { FEATURED_SONG } from "@/lib/featured-song";
import { getPageViewId, trackFp } from "@/lib/first-party-analytics";
import type { SongEventName, SongPlacement } from "@/lib/song-tracker";

/** Records a song event in the site's own analytics, labelled with the current song. */
export function trackSong(name: SongEventName, data: Record<string, unknown> = {}): void {
  trackFp(name, {
    parsha: FEATURED_SONG.parsha,
    jewish_year: FEATURED_SONG.year,
    metadata: { song_id: FEATURED_SONG.id, song_title: FEATURED_SONG.title, ...data },
  });
}

/**
 * A download is served straight from the site's files, so a finished download
 * cannot be seen. This catches the case where the file cannot be served at all.
 */
export async function checkSongDownload(url: string): Promise<void> {
  try {
    const response = await fetch(url, { method: "HEAD", cache: "no-store" });
    // 405 and 501 only mean this kind of check is not supported, not that the file is gone.
    if (!response.ok && response.status !== 405 && response.status !== 501) {
      trackSong("song_download_error", { status: response.status });
    }
  } catch {
    trackSong("song_download_error", { status: 0 });
  }
}

const VISIBLE_RATIO = 0.5;
const DWELL_MS = 1000;
const seen = new Set<string>();

/** Half of the element in view for one second, once per page view. */
export function useSongImpression(ref: RefObject<Element | null>, placement: SongPlacement) {
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some(
          (entry) => entry.isIntersecting && entry.intersectionRatio >= VISIBLE_RATIO,
        );
        if (!visible || document.visibilityState === "hidden") {
          clear();
          return;
        }
        if (timer !== null) return;
        timer = setTimeout(() => {
          timer = null;
          if (document.visibilityState === "hidden") return;
          const key = getPageViewId() + ":" + placement;
          observer.disconnect();
          if (seen.has(key)) return;
          seen.add(key);
          trackSong("song_impression", { placement });
        }, DWELL_MS);
      },
      { threshold: [0, VISIBLE_RATIO] },
    );
    observer.observe(element);
    return () => {
      clear();
      observer.disconnect();
    };
  }, [ref, placement]);
}
