import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Play, X } from "lucide-react";
import videoAsset from "@/assets/tftt-introduction-90s.mp4.asset.json";
import posterAsset from "@/assets/tftt-introduction-poster.jpg.asset.json";
import { flushEvents, trackFp } from "@/lib/first-party-analytics";
import {
  INTRO_VIDEO_ID, claimOncePerSession, createPlaybackTracker, mediaErrorCode,
  type IntroVideoSignal, type PlaybackTracker,
} from "@/lib/intro-video";

type Placement = "homepage" | "about";

/**
 * Compact call to action that opens the 90-second introduction in a dialog.
 * The video element exists only while the dialog is open and never autoplays.
 */
export function IntroVideoCta({ placement, className = "" }: { placement: Placement; className?: string }) {
  const [open, setOpen] = useState(false);
  const reported = useRef(new Set<string>());
  const tracker = useRef<PlaybackTracker | null>(null);
  const banner = useRef<HTMLElement>(null);

  const send = (signal: IntroVideoSignal) => {
    trackFp("intro_video", { metadata: { video: INTRO_VIDEO_ID, placement, ...signal } });
  };

  // Opening the player is one attempt with its own id; it is not playback.
  const onOpenChange = (next: boolean) => {
    if (next && !open) { tracker.current = createPlaybackTracker(send); tracker.current.opened(); }
    if (!next && open) { tracker.current?.flush(); tracker.current = null; }
    setOpen(next);
  };

  // One impression per placement per browser session, only once the banner is really on screen.
  useEffect(() => {
    const node = banner.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      if (claimOncePerSession("impression", reported.current, placement)) {
        trackFp("intro_video", { metadata: { video: INTRO_VIDEO_ID, action: "impression", placement } });
      }
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Seconds played are sent when the page is hidden or left; each second once.
  useEffect(() => {
    if (!open) return;
    const onHide = () => { tracker.current?.flush(); flushEvents(); };
    const onVisibility = () => { if (document.visibilityState === "hidden") onHide(); };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.removeEventListener("pagehide", onHide); document.removeEventListener("visibilitychange", onVisibility); };
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <section ref={banner} aria-label="Introduction video" className={`rounded-xl border border-accent/50 bg-primary px-3 py-2.5 text-primary-foreground sm:px-5 sm:py-3 ${className}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="min-w-0 font-serif text-sm font-semibold leading-snug sm:text-base">
            New to Torah For The Table?
            <span className="block text-balance font-sans text-xs font-normal text-primary-foreground/85 sm:text-sm">Watch Our 90-Second Introduction.</span>
          </p>
          <DialogPrimitive.Trigger asChild>
            <button type="button" data-testid="intro-video-open" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-gold-decorative px-4 text-sm font-semibold text-primary hover:bg-gold-decorative/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-foreground">
              <Play className="h-4 w-4" aria-hidden="true" fill="currentColor" />
              <span>Watch<span className="sr-only"> our 90-second introduction</span></span>
            </button>
          </DialogPrimitive.Trigger>
        </div>
      </section>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-primary text-primary-foreground sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[92dvh] sm:w-auto sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-accent/50 sm:shadow-lg"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2">
            <DialogPrimitive.Title className="min-w-0 truncate font-serif text-base font-semibold">A 90-Second Introduction</DialogPrimitive.Title>
            <DialogPrimitive.Close className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-primary-foreground/10 focus-visible:outline-2 focus-visible:outline-accent">
              <X className="h-5 w-5" aria-hidden="true" />
              <span className="sr-only">Close video</span>
            </DialogPrimitive.Close>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center bg-black sm:rounded-b-xl">
            <video
              data-testid="intro-video"
              controls
              playsInline
              preload="metadata"
              poster={posterAsset.url}
              width={860}
              height={1528}
              aria-label="Torah For The Table 90-second introduction"
              className="max-h-full w-auto max-w-full sm:max-h-[calc(92dvh-3.75rem)] sm:rounded-b-xl"
              onPlaying={(e) => tracker.current?.playing(e.currentTarget.currentTime)}
              onSeeking={() => tracker.current?.seeking()}
              onSeeked={(e) => tracker.current?.seeked(e.currentTarget.currentTime)}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                tracker.current?.tick(v.currentTime, v.duration, v.seeking || v.paused, v.playbackRate);
              }}
              onPause={() => tracker.current?.flush()}
              onEnded={(e) => tracker.current?.ended(e.currentTarget.duration)}
              onError={(e) => tracker.current?.error(mediaErrorCode(e.currentTarget.error?.code))}
            >
              <source src={videoAsset.url} type="video/mp4" onError={() => tracker.current?.error("src_not_supported")} />
            </video>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
