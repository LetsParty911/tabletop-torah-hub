import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Play, X } from "lucide-react";
import videoAsset from "@/assets/tftt-introduction-90s.mp4.asset.json";
import posterAsset from "@/assets/tftt-introduction-poster.jpg.asset.json";
import { flushEvents, trackFp } from "@/lib/first-party-analytics";
import {
  INTRO_VIDEO_ID, accumulateWatched, claimOncePerSession, isGenuineCompletion, reachedMilestones, unreportedWatchSeconds,
  type IntroVideoAction,
} from "@/lib/intro-video";

type Placement = "homepage" | "about";

/**
 * Compact call to action that opens the 90-second introduction in a dialog.
 * The video element exists only while the dialog is open and never autoplays.
 */
export function IntroVideoCta({ placement, className = "" }: { placement: Placement; className?: string }) {
  const [open, setOpen] = useState(false);
  const reported = useRef(new Set<string>());
  const watched = useRef(0);
  const lastTime = useRef(0);
  const reportedWatch = useRef(0);
  const banner = useRef<HTMLElement>(null);

  const report = (action: IntroVideoAction) => {
    if (!claimOncePerSession(action, reported.current)) return;
    trackFp("intro_video", { metadata: { video: INTRO_VIDEO_ID, action, placement } });
  };

  // Seconds actually played since the last report. Sent when the player
  // closes, ends or the page is hidden, so nothing is counted twice.
  const reportWatchTime = () => {
    const seconds = unreportedWatchSeconds(watched.current, reportedWatch.current);
    if (!seconds) return;
    reportedWatch.current = watched.current;
    trackFp("intro_video", { metadata: { video: INTRO_VIDEO_ID, action: "watch_time", placement, watched_seconds: seconds } });
  };

  const onOpenChange = (next: boolean) => {
    if (next && !open) { watched.current = 0; lastTime.current = 0; reportedWatch.current = 0; report("click"); }
    if (!next && open) reportWatchTime();
    setOpen(next);
  };

  // One impression per browser session, only once the banner is really on screen.
  useEffect(() => {
    const node = banner.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { report("impression"); observer.disconnect(); }
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    const onHide = () => { reportWatchTime(); flushEvents(); };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <section ref={banner} aria-label="Introduction video" className={`rounded-xl border border-accent/50 bg-primary px-3 py-2.5 text-primary-foreground sm:px-5 sm:py-3 ${className}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="min-w-0 font-serif text-sm font-semibold leading-snug sm:text-base">
            New to Torah For The Table?
            <span className="block font-sans text-xs font-normal text-primary-foreground/85 sm:text-sm">Watch Our 90-Second Introduction.</span>
          </p>
          <DialogPrimitive.Trigger asChild>
            <button type="button" data-testid="intro-video-open" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-accent-foreground hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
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
              onPlay={(e) => { lastTime.current = e.currentTarget.currentTime; report("start"); }}
              onSeeked={(e) => { lastTime.current = e.currentTarget.currentTime; }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.seeking || v.paused) { lastTime.current = v.currentTime; return; }
                watched.current = accumulateWatched(watched.current, lastTime.current, v.currentTime);
                lastTime.current = v.currentTime;
                for (const action of reachedMilestones(watched.current, v.duration)) report(action);
              }}
              onEnded={(e) => { if (isGenuineCompletion(watched.current, e.currentTarget.duration)) report("complete"); reportWatchTime(); }}
            >
              <source src={videoAsset.url} type="video/mp4" />
            </video>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
