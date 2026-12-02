import { weeklyReleaseAt } from "./weekly-release";

const ZONE = "America/New_York";
const TITLE = "Torah For The Table - Weekly Divrei Torah";
const SITE = "https://torahforthetable.com/";
const DESCRIPTION = "Visit Torah For The Table for the weekly collection: " + SITE;

export function nextWeeklyReminder(now: Date) {
  if (!Number.isFinite(now.getTime())) throw new RangeError("Invalid reminder date");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (key: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === key)?.value);
  const thursday = new Date(Date.UTC(part("year"), part("month") - 1, part("day"), 12));
  thursday.setUTCDate(thursday.getUTCDate() + (4 - thursday.getUTCDay() + 7) % 7);
  const release = () => {
    const saturday = new Date(thursday);
    saturday.setUTCDate(saturday.getUTCDate() + 2);
    return weeklyReleaseAt(saturday.toISOString().slice(0, 10))!;
  };
  let start = release();
  if (start.getTime() < now.getTime()) {
    thursday.setUTCDate(thursday.getUTCDate() + 7);
    start = release();
  }
  return { dateKey: thursday.toISOString().slice(0, 10).replace(/-/g, ""),
    start, end: new Date(start.getTime() + 15 * 60_000) };
}

function utcStamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;").replace(/,/g, "\\,");
}

/** Static ASCII values, RFC 5545 CRLF and content-line folding. */
export function weeklyReminderIcs(now: Date) {
  const { dateKey } = nextWeeklyReminder(now);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Torah For The Table//Weekly Reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VTIMEZONE", "TZID:" + ZONE,
    "BEGIN:DAYLIGHT", "DTSTART:20070311T020000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400",
    "TZNAME:EDT", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "DTSTART:20071104T020000", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500",
    "TZNAME:EST", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT", "UID:weekly-torah-reminder@torahforthetable.com",
    "DTSTAMP:" + utcStamp(now),
    "DTSTART;TZID=" + ZONE + ":" + dateKey + "T200000",
    "DTEND;TZID=" + ZONE + ":" + dateKey + "T201500",
    "RRULE:FREQ=WEEKLY;BYDAY=TH",
    "SUMMARY:" + escapeText(TITLE),
    "DESCRIPTION:" + escapeText(DESCRIPTION), "URL:" + SITE,
    "TRANSP:TRANSPARENT", "END:VEVENT", "END:VCALENDAR",
  ];
  const fold = (line: string) => {
    const chunks = [line.slice(0, 75)];
    for (let i = 75; i < line.length; i += 74) chunks.push(" " + line.slice(i, i + 74));
    return chunks.join("\r\n");
  };
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function weeklyReminderGoogleUrl(now: Date) {
  const { dateKey } = nextWeeklyReminder(now);
  const params = new URLSearchParams({
    action: "TEMPLATE", text: TITLE,
    dates: dateKey + "T200000/" + dateKey + "T201500",
    ctz: ZONE, recur: "RRULE:FREQ=WEEKLY;BYDAY=TH", details: DESCRIPTION,
  });
  return "https://calendar.google.com/calendar/render?" + params.toString();
}
