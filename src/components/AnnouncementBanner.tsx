import { Megaphone, Printer } from "lucide-react";
import type { AnnouncementBanner as Banner } from "@/integrations/supabase/api.functions";
import { resolveAnnouncementDisplay } from "@/lib/announcement-display";

export function AnnouncementBanner({ initialBanner }: { initialBanner: Banner }) {
  // The admin-saved setting is authoritative; hidden when off or empty.
  const d = resolveAnnouncementDisplay(initialBanner);
  if (!d) return null;

  if (d.shortcut) {
    // P26: the packet promo is a plain, persistent shortcut, not a navy "NEW" banner.
    const body = <>
      <Printer className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
      <span className="min-w-0 text-sm font-medium text-foreground">{d.text}</span>
      {d.linkUrl && d.linkLabel && <span className="shrink-0 text-sm font-semibold text-accent underline underline-offset-2">{d.linkLabel}</span>}
    </>;
    const row = "mx-auto flex min-h-11 max-w-5xl flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-center";
    return (
      <div data-announcement-shortcut="" className="border-b border-accent/30 bg-card/60">
        {d.linkUrl && d.linkLabel ? (
          <a href={d.linkUrl} target={d.isExternal ? "_blank" : undefined} rel={d.isExternal ? "noopener noreferrer" : undefined}
            className={`${row} hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary`}>{body}</a>
        ) : <div className={row}>{body}</div>}
      </div>
    );
  }

  const text = (
    <p className="truncate text-[13px] font-semibold leading-snug tracking-wide text-primary-foreground sm:text-base sm:leading-normal">
      {d.text}
    </p>
  );
  const icon = (
    <Megaphone className="h-5 w-5 shrink-0" style={{ color: "#E8C468" }} aria-hidden="true" />
  );

  return (
    <div className="border-y-2 border-accent bg-primary text-primary-foreground shadow-md">
      {d.linkUrl && d.linkLabel ? (
        // One line, one link: the whole bar opens the announcement's link.
        <a
          href={d.linkUrl}
          target={d.isExternal ? "_blank" : undefined}
          rel={d.isExternal ? "noopener noreferrer" : undefined}
          className="mx-auto flex min-h-11 max-w-5xl flex-nowrap items-center justify-center gap-x-2 px-3 py-1.5 text-center hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:gap-x-3 sm:px-4 sm:py-2"
        >
          {icon}
          {text}
          <span className="sr-only"> </span>
          <span
            className="hidden shrink-0 items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold text-primary shadow-sm sm:inline-flex"
            style={{ backgroundColor: "#E8C468" }}
          >
            {d.linkLabel} →
          </span>
          <span className="shrink-0 text-[13px] font-bold sm:hidden" style={{ color: "#E8C468" }}>
            <span className="sr-only">{d.linkLabel}</span>
            <span aria-hidden="true">→</span>
          </span>
        </a>
      ) : (
        <div className="mx-auto flex max-w-5xl flex-nowrap items-center justify-center gap-x-2 px-3 py-1.5 text-center sm:px-4 sm:py-2">
          {icon}
          {text}
        </div>
      )}
    </div>
  );
}
