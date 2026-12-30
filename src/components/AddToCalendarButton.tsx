import { trackFp } from "@/lib/first-party-analytics";
import { recordCalendarAction } from "@/lib/calendar-tracking";
import { CalendarPlus } from "lucide-react";
import { weeklyReminderCalendar, weeklyReminderGoogleUrl } from "@/lib/weekly-reminder";

const CHOICE =
  "flex min-h-11 items-center justify-center rounded-full border border-accent/50 px-4 py-2 text-sm font-semibold text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Always-visible weekly calendar choice; never subscribes or stores anything. */
export function AddToCalendarButton({
  readingDate,
  now,
}: {
  readingDate: string | null;
  now: number;
}) {
  const calendar = weeklyReminderCalendar(readingDate, now);
  const googleUrl = weeklyReminderGoogleUrl(readingDate, now);
  if (!calendar || !googleUrl) return null;

  return (
    <details className="mx-auto mt-2 max-w-md text-center">
      <summary onClick={(event) => {
        if (!(event.currentTarget.parentElement as HTMLDetailsElement | null)?.open)
          recordCalendarAction(trackFp, { action: "options_open", placement: "homepage" });
      }} className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
        Add Thursday reminder to calendar
      </summary>
      <p className="mt-2 text-sm text-muted-foreground">
        A reminder every Thursday at 9 AM Eastern.
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <a href={googleUrl} onClick={() => recordCalendarAction(trackFp, { action: "provider_click", placement: "homepage", provider: "google" })} onAuxClick={(e) => { if (e.button === 1) recordCalendarAction(trackFp, { action: "provider_click", placement: "homepage", provider: "google" }); }} target="_blank" rel="noopener noreferrer" className={CHOICE}>
          Google Calendar
        </a>
        <a
          href={`data:text/calendar;charset=utf-8,${encodeURIComponent(calendar)}`}
          download="tftt-weekly-collection.ics"
          onClick={() => recordCalendarAction(trackFp, { action: "provider_click", placement: "homepage", provider: "ics" })}
          className={CHOICE}
        >
          Apple, Outlook and others
        </a>
      </div>
    </details>
  );
}
