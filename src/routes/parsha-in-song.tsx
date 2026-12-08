import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowLeft, Copy, Share2 } from "lucide-react";
import { publishedMusicVideo } from "@/lib/parsha-music-video";
import { absoluteUrl } from "@/lib/site-url";
import { trackEvent } from "@/lib/analytics";
import { SiteFooter } from "@/components/SiteFooter";

const pageUrl = absoluteUrl("/parsha-in-song");
export const Route = createFileRoute("/parsha-in-song")({
  beforeLoad: () => {
    if (!publishedMusicVideo()) throw redirect({ to: "/" });
  },
  head: () => {
    const video = publishedMusicVideo();
    return {
      meta: video ? [
        { title: video.title + " | Torah For The Table" },
        { name: "description", content: video.description },
        { property: "og:title", content: video.title },
        { property: "og:description", content: video.description },
        { property: "og:url", content: pageUrl },
        { property: "og:image", content: video.posterUrl },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ] : [{ name: "robots", content: "noindex,nofollow" }],
      links: video ? [{ rel: "canonical", href: pageUrl }] : [],
    };
  },
  component: MusicVideoPage,
});

function MusicVideoPage() {
  const video = publishedMusicVideo();
  const started = useRef(false);
  const completed = useRef(false);
  const [shareStatus, setShareStatus] = useState("");
  const [playbackError, setPlaybackError] = useState(false);
  if (!video) return null;
  const analytics = (event: string, details = {}) =>
    trackEvent(event, { video_id: video.id, parsha: "Miketz", ...details });

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setShareStatus("Link copied!");
      analytics("music_video_share", { method: "copy_link" });
    } catch {
      setShareStatus("Select and copy the link below.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6">
      <Link to="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to weekly Divrei Torah</Link>
      <header className="text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent-readable">The Parsha in Song</p>
        <h1 className="mt-2 font-serif text-3xl font-bold text-primary">{video.title}</h1>
        <p className="mt-2 text-muted-foreground">{video.description}</p>
      </header>
      <video aria-label={video.title} className="aspect-video w-full rounded-xl bg-black" src={video.videoUrl} poster={video.posterUrl} controls playsInline preload="none"
        onPlay={() => { if (!started.current) { started.current = true; analytics("music_video_start"); } }}
        onEnded={() => { if (!completed.current) { completed.current = true; analytics("music_video_complete"); } }}
        onError={() => setPlaybackError(true)}
      />
      {playbackError && <p role="alert" className="text-sm">Playback is unavailable. Please try again later.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={copyLink} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-accent/40 px-4 text-sm font-semibold text-primary"><Copy className="h-4 w-4" aria-hidden="true" /> Copy video link</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(video.title + " — " + pageUrl)}`} target="_blank" rel="noopener noreferrer" onClick={() => analytics("music_video_share", { method: "whatsapp_click" })} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-accent/40 px-4 text-sm font-semibold text-primary"><Share2 className="h-4 w-4" aria-hidden="true" /> Share on WhatsApp</a>
      </div>
      <p role="status" className="text-sm">{shareStatus}</p>
      {shareStatus === "Select and copy the link below." && <input aria-label="Video link" readOnly value={pageUrl} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border bg-background p-2" />}
      <details className="rounded-xl border border-accent/30 p-4">
        <summary className="cursor-pointer font-serif text-lg font-bold text-primary">Song lyrics</summary>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{video.lyrics}</p>
      </details>
      <section aria-labelledby="related-music-video" className="rounded-xl border border-accent/30 p-4">
        <h2 id="related-music-video" className="font-serif text-xl font-bold text-primary">Continue learning at your Shabbos table</h2>
        <ul className="mt-3 space-y-3">
          {video.relatedPublications.map((publication) => (
            <li key={publication.resourceId}><Link to="/view/$id" params={{ id: publication.resourceId }} className="text-primary underline" onClick={() => analytics("music_video_related_publication_click", { publication_id: publication.resourceId })}>{publication.title}</Link></li>
          ))}
          <li><Link to="/" hash="this-weeks-collection" className="text-primary underline" onClick={() => analytics("music_video_related_collection_click")}>Explore the weekly printable collection</Link></li>
        </ul>
      </section>
      <SiteFooter />
    </div>
  );
}
