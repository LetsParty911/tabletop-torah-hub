import { Megaphone } from "lucide-react";
import type { AnnouncementBanner as Banner } from "@/integrations/supabase/api.functions";
import { resolveAnnouncementDisplay } from "@/lib/announcement-display";

export function AnnouncementBanner({ initialBanner }: { initialBanner: Banner }) {
  // The admin-saved setting is authoritative; hidden when off or empty.
  const d = resolveAnnouncementDisplay(initialBanner);
  if (!d) return null;

  return (
    <div className="bg-primary text-primary-foreground border-y-2 border-accent shadow-md">
      <div className="mx-auto flex max-w-5xl flex-nowrap items-center justify-center gap-x-3 px-3 py-1.5 text-center sm:px-4 sm:py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Megaphone className="h-5 w-5 shrink-0" style={{ color: "#E8C468" }} aria-hidden="true" />
          <p className="truncate font-semibold text-[13px] leading-snug sm:text-base sm:leading-normal tracking-wide text-primary-foreground">
            {d.text}
          </p>
        </div>
        {d.linkUrl && d.linkLabel && (
          <a
            href={d.linkUrl}
            target={d.isExternal ? "_blank" : undefined}
            rel={d.isExternal ? "noopener noreferrer" : undefined}
            className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 py-1 text-xs sm:text-sm font-bold text-primary hover:opacity-90 transition-colors whitespace-nowrap shadow-sm"
            style={{ backgroundColor: "#E8C468" }}
          >
            {d.linkLabel} →
          </a>
        )}
      </div>
    </div>
  );
}
