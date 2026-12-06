import { CalendarPlus, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { SITE_URL } from "@/lib/site-url";

const TIME_ZONE = "America/New_York";
const TITLE = "Torah For The Table - Weekly Divrei Torah";
const DESCRIPTION = "Check the weekly Parsha collection and print for Shabbos. Holiday schedules may vary.";
const RRULE = "FREQ=WEEKLY;BYDAY=TH";
const REMINDER_URL = SITE_URL + "/?utm_source=calendar&utm_medium=reminder&utm_campaign=weekly-torah";

export function nextThursdayDate(now: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (name: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === name)?.value);
  // Use UTC only for civil-date arithmetic, not for the event's time zone.
  const day = new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
  let daysUntil = (4 - day.getUTCDay() + 7) % 7;
  if (daysUntil === 0 && get("hour") >= 20) daysUntil = 7;
  day.setUTCDate(day.getUTCDate() + daysUntil);
  return day.toISOString().slice(0, 10).replace(/-/g, "");
}

// RFC 5545 §3.1: fold long content lines at 75 UTF-8 octets, counting
// continuation whitespace and never splitting a Unicode code point.
function foldIcsLine(line: string): string {
  let output = "";
  let octets = 0;
  for (const character of line) {
    const cp = character.codePointAt(0)!;
    const size = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (octets + size > 75) {
      output += "\r\n ";
      octets = 1;
    }
    output += character;
    octets += size;
  }
  return output;
}

export function weeklyCalendarLinks(now: number) {
  const day = nextThursdayDate(now);
  const start = day + "T200000";
  const end = day + "T201500";
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Torah For The Table//Weekly Reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VTIMEZONE",
    "TZID:" + TIME_ZONE,
    "BEGIN:DAYLIGHT",
    "DTSTART:20070311T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0400",
    "TZNAME:EDT",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "DTSTART:20071104T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "TZOFFSETFROM:-0400",
    "TZOFFSETTO:-0500",
    "TZNAME:EST",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:weekly-reminder@torahforthetable.com",
    "DTSTAMP:" + stamp,
    "DTSTART;TZID=" + TIME_ZONE + ":" + start,
    "DTEND;TZID=" + TIME_ZONE + ":" + end,
    "RRULE:" + RRULE,
    "SUMMARY:" + TITLE,
    "DESCRIPTION:" + DESCRIPTION + "\\n" + REMINDER_URL,
    "URL:" + REMINDER_URL,
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0S",
    "DESCRIPTION:Torah For The Table weekly reminder",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].map(foldIcsLine).join("\r\n");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: TITLE,
    dates: start + "/" + end,
    ctz: TIME_ZONE,
    recur: "RRULE:" + RRULE,
    details: DESCRIPTION + "\n" + REMINDER_URL,
  });
  return {
    ics,
    downloadHref: "data:text/calendar;charset=utf-8," + encodeURIComponent(ics),
    googleHref: "https://calendar.google.com/calendar/render?" + params.toString(),
  };
}

/** A user-initiated calendar reminder; no accounts, tracking, or network work on page load. */
export function WeeklyCalendarReminder({ initialNow }: { initialNow?: number }) {
  const [now, setNow] = useState(initialNow ?? 0);
  useEffect(() => { setNow(Date.now()); }, []);
  const { downloadHref, googleHref } = weeklyCalendarLinks(now);

  return (
    <details className="mx-auto mt-2 max-w-xl text-sm" onToggle={(event) => { if (event.currentTarget.open) setNow(Date.now()); }}>
      <summary className="mx-auto inline-flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-full px-3 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
        Add a weekly reminder to your calendar
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      </summary>
      <div className="mx-auto mt-1 rounded-xl border border-accent/30 bg-card/30 px-3 py-3 text-center">
        <p className="font-serif font-semibold text-primary">Never miss a week&apos;s Divrei Torah</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Every Thursday at 8 PM Eastern. Holiday schedules may vary.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <a href={googleHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-full border border-accent/50 px-4 py-2 font-semibold text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Google Calendar
          </a>
          <a href={downloadHref} download="torah-for-the-table-weekly.ics" className="inline-flex min-h-11 items-center justify-center rounded-full border border-accent/50 px-4 py-2 font-semibold text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Apple Calendar / Outlook (.ics)
          </a>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Save the event in your calendar and confirm that it repeats weekly with an alert. You can also import the .ics file into Google Calendar on a computer.
        </p>
      </div>
    </details>
  );
}
