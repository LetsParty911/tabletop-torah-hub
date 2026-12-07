import { Link } from "@tanstack/react-router";
import { PlayCircle } from "lucide-react";
import type { PublishedMusicVideo } from "@/lib/parsha-music-video";
import { trackEvent } from "@/lib/analytics";

export function FeaturedMusicVideo({ video }: { video: PublishedMusicVideo }) {
  return (
    <section aria-labelledby="music-video-heading" className="mx-auto grid max-w-3xl overflow-hidden rounded-xl border border-accent/40 bg-card sm:grid-cols-2">
      <Link to="/parsha-in-song" aria-label={`Watch ${video.title}`} className="relative block bg-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => trackEvent("music_video_feature_click", { video_id: video.id, placement: "homepage_poster" })}>
        <img src={video.posterUrl} alt="" loading="lazy" decoding="async" width={1280} height={720} className="aspect-video w-full object-cover" />
        <span className="absolute inset-0 flex items-center justify-center"><PlayCircle className="h-14 w-14 rounded-full bg-black/55 text-white" aria-hidden="true" /></span>
      </Link>
      <div className="flex flex-col items-start justify-center gap-2 p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent-readable">New · A Torah For The Table special feature</p>
        <h2 id="music-video-heading" className="font-serif text-xl font-bold text-primary">{video.title}</h2>
        <p className="text-sm text-muted-foreground">{video.description}</p>
        <Link to="/parsha-in-song" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => trackEvent("music_video_feature_click", { video_id: video.id, placement: "homepage_button" })}><PlayCircle className="h-4 w-4" aria-hidden="true" /> Watch the Music Video</Link>
        <p className="text-xs text-muted-foreground">A pre-Shabbos experience for the whole family.</p>
      </div>
    </section>
  );
}
