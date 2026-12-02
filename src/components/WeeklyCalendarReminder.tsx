import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { weeklyReminderGoogleUrl, weeklyReminderIcs } from "@/lib/weekly-calendar";

export function WeeklyCalendarReminder() {
  const [now, setNow] = useState<Date | null>(null);
  return (
    <details className="mx-auto mt-2 max-w-md text-center text-sm"
      onToggle={event => { if (event.currentTarget.open) setNow(new Date()); }}>
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 rounded-sm px-2 text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        Add weekly calendar reminder
      </summary>
      {now && (
        <div className="rounded-lg border border-accent/30 bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Every Thursday at 8 PM Eastern. Add it to your own calendar and confirm the recurring event there.</p>
          <div className="flex flex-wrap justify-center gap-x-4">
            <a className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2"
              href={weeklyReminderGoogleUrl(now)} target="_blank" rel="noopener noreferrer">
              Google Calendar
            </a>
            <a className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2"
              href={"data:text/calendar;charset=utf-8," + encodeURIComponent(weeklyReminderIcs(now))}
              download="torah-for-the-table-weekly.ics">Apple / Outlook / other (.ics)</a>
          </div>
          <p className="text-xs text-muted-foreground">No account with Torah For The Table is needed. Actual alerts depend on your calendar settings.</p>
        </div>
      )}
    </details>
  );
}
