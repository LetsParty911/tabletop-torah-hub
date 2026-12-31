import { trackFp } from "@/lib/first-party-analytics";
import { recordCalendarAction } from "@/lib/calendar-tracking";
import { useCtaImpression } from "@/lib/cta-impression";
import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Mail, X } from "lucide-react";
import {
  PACKET_READY_EVENT,
  WEEKLY_SUBSCRIBED_EVENT,
  dismissWeeklyReminder,
  markWeeklyReminderShown,
  shouldShowWeeklyReminder,
  weeklyReminderCalendar,
} from "@/lib/weekly-reminder";

const PDF_ACTION_PATH = /^\/view\/[0-9a-f-]{36}\/(?:pdf|download)$/i;

function isDeliberatePdfAction(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const anchor = target.closest("a[href]");
  if (!anchor) return false;
  try {
    const url = new URL(anchor.getAttribute("href") ?? "", window.location.origin);
    return url.origin === window.location.origin && PDF_ACTION_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

export function WeeklyEngagementReminder({
  weekKey,
  readingDate,
  signupHref = "#weekly-email-signup",
}: {
  weekKey: string | null;
  readingDate: string | null;
  signupHref?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [calendarNow] = useState(() => Date.now());
  const calendar = useMemo(
    () => weeklyReminderCalendar(readingDate, calendarNow),
    [readingDate, calendarNow],
  );
  const calendarHref = calendar
    ? `data:text/calendar;charset=utf-8,${encodeURIComponent(calendar)}`
    : null;

  useEffect(() => {
    setVisible(false);
    if (!weekKey || !shouldShowWeeklyReminder(weekKey)) return;

    const reveal = () => {
      if (!shouldShowWeeklyReminder(weekKey)) return;
      markWeeklyReminderShown(weekKey);
      setVisible(true);
    };
    const onClick = (event: MouseEvent) => {
      if (isDeliberatePdfAction(event.target)) reveal();
    };
    const onSubscribed = () => setVisible(false);
    const onVisibilityChange = () => {
      // The reminder was armed by a real PDF click. Returning to its original
      // tab must not create another reminder or any analytics event.
      if (document.visibilityState === "visible" && shouldShowWeeklyReminder(weekKey)) {
        const pending = window.sessionStorage.getItem("tftt:pdf-return-pending") === weekKey;
        if (pending) reveal();
      }
    };
    const armReturn = (event: MouseEvent) => {
      if (!isDeliberatePdfAction(event.target)) return;
      try {
        window.sessionStorage.setItem("tftt:pdf-return-pending", weekKey);
      } catch {
        /* Optional. */
      }
    };

    // P27: also right after a print copy is ready and after the print dialog closes.
    const onPacketReady = () => reveal();
    const onAfterPrint = () => reveal();

    document.addEventListener("click", armReturn, true);
    document.addEventListener("click", onClick);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener(WEEKLY_SUBSCRIBED_EVENT, onSubscribed);
    window.addEventListener(PACKET_READY_EVENT, onPacketReady);
    window.addEventListener("afterprint", onAfterPrint);
    return () => {
      document.removeEventListener("click", armReturn, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener(WEEKLY_SUBSCRIBED_EVENT, onSubscribed);
      window.removeEventListener(PACKET_READY_EVENT, onPacketReady);
      window.removeEventListener("afterprint", onAfterPrint);
    };
  }, [weekKey]);

  const seen = useCtaImpression<HTMLAnchorElement>("calendar_reminder", "pdf_return", visible && Boolean(calendarHref));
  if (!visible) return null;

  return (
    <aside
      aria-label="Weekly Torah reminder"
      data-weekly-reminder
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-lg rounded-xl border border-accent/45 bg-card p-3 text-left shadow-lg sm:left-auto sm:right-5 sm:mx-0 sm:max-w-md"
    >
      <div className="flex items-start gap-2">
        <Mail className="mt-1 h-5 w-5 shrink-0 text-accent-readable" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-serif text-base font-bold leading-snug text-primary">Get this every week</p>
          <p className="text-sm leading-snug text-muted-foreground">
            A new collection comes out every Thursday at 8 PM Eastern. We'll remind you at 8:30 PM, in time to print before Shabbos.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss weekly reminder"
          onClick={() => { dismissWeeklyReminder(); setVisible(false); }}
          className="-mr-1 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 pl-7">
        <a
          href={signupHref}
          onClick={() => setVisible(false)}
          className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Email me weekly
        </a>
        {calendarHref && (
          <a
            ref={seen}
            href={calendarHref}
            download="tftt-weekly-collection.ics"
            onClick={() => recordCalendarAction(trackFp, { action: "provider_click", placement: "pdf_return", provider: "ics" })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Add a Thursday 8:30 PM reminder
          </a>
        )}
      </div>
    </aside>
  );
}
