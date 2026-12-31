import { weeklyReleaseAt } from "@/lib/weekly-release";

export const WEEKLY_REMINDER_SHOWN_KEY = "tftt:weekly-reminder-shown:v1";
export const WEEKLY_SUBSCRIBER_KNOWN_KEY = "tftt:weekly-subscriber-known:v1";
export const WEEKLY_SUBSCRIBED_EVENT = "tftt:weekly-subscribed";
/** Fired when a print copy (My Shabbos Table or the weekly selection) is ready. */
export const PACKET_READY_EVENT = "tftt:packet-ready";
/** P27: "×" on the weekly reminder hides it for four weeks. */
export const WEEKLY_REMINDER_DISMISSED_KEY = "tftt:weekly-reminder-dismissed-until:v1";
export const WEEKLY_REMINDER_DISMISS_MS = 28 * 24 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A subscription is known only after the existing signup confirms success. */
export function markKnownWeeklySubscriber(storage: StorageLike | null = browserStorage()): void {
  try {
    storage?.setItem(WEEKLY_SUBSCRIBER_KNOWN_KEY, "confirmed");
  } catch {
    /* Storage is optional. */
  }
}

function now(): number {
  return Date.now();
}

/** Hide the weekly reminder for four weeks (the reader pressed ×). */
export function dismissWeeklyReminder(storage: StorageLike | null = browserStorage(), at: number = now()): void {
  try {
    storage?.setItem(WEEKLY_REMINDER_DISMISSED_KEY, String(at + WEEKLY_REMINDER_DISMISS_MS));
  } catch {
    /* Storage is optional. */
  }
}

export function markWeeklyReminderShown(
  weekKey: string,
  storage: StorageLike | null = browserStorage(),
): void {
  try {
    storage?.setItem(WEEKLY_REMINDER_SHOWN_KEY, weekKey);
  } catch {
    /* Storage is optional. */
  }
}

export function shouldShowWeeklyReminder(
  weekKey: string | null,
  storage: StorageLike | null = browserStorage(),
): boolean {
  if (!weekKey || !storage) return false;
  try {
    if (storage.getItem(WEEKLY_SUBSCRIBER_KNOWN_KEY) === "confirmed") return false;
    const until = Number(storage.getItem(WEEKLY_REMINDER_DISMISSED_KEY));
    if (Number.isFinite(until) && until > now()) return false;
    return storage.getItem(WEEKLY_REMINDER_SHOWN_KEY) !== weekKey;
  } catch {
    return false;
  }
}

/** The next future Thursday 8 PM Eastern release, including across DST changes. */
export function nextWeeklyRelease(readingDate: string | null, now: number): Date | null {
  if (!readingDate) return null;
  let saturday = new Date(`${readingDate}T12:00:00Z`);
  if (!Number.isFinite(saturday.getTime())) return null;
  for (let week = 0; week < 54; week += 1) {
    const release = weeklyReleaseAt(saturday.toISOString().slice(0, 10));
    if (release && release.getTime() > now) return release;
    saturday = new Date(saturday.getTime() + 7 * 24 * 60 * 60 * 1000);
  }
  return null;
}

function icsTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

const CALENDAR_TITLE = "Print Divrei Torah for Shabbos";
/** P23: the link inside new calendar events carries a source tag, so a visit that
 * comes from the reminder can be counted. Events saved earlier keep the plain link. */
export const CALENDAR_RETURN_URL =
  "https://torahforthetable.com/?utm_source=calendar&utm_medium=reminder&utm_campaign=thursday_reminder";
const CALENDAR_DETAILS = `Check the website for this week's Divrei Torah: ${CALENDAR_RETURN_URL}`;
const CALENDAR_ZONE = "America/New_York";
const WEEKLY_RULE = "FREQ=WEEKLY;BYDAY=TH";
/** Owner decision (31 Dec 2026): Thursday 8:30 PM Eastern, half an hour after the 8 PM release. */
const REMINDER_HOUR = 20;
const REMINDER_MINUTE = 30;
const REMINDER_START = "T203000";
const REMINDER_END = "T204500";
export const WEEKLY_REMINDER_TEXT = "A reminder every Thursday at 8:30 PM Eastern, after the weekly release.";

/** The Eastern civil date of the next strictly future Thursday at 8:30 PM.
 * Keep the existing reading-date availability gate, but calculate the
 * calendar's date independently of the release schedule.
 */
function nextReminderDay(readingDate: string | null, now: number): string | null {
  if (!readingDate || !Number.isFinite(new Date(`${readingDate}T12:00:00Z`).getTime())) return null;
  const instant = new Date(now);
  if (!Number.isFinite(instant.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CALENDAR_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  // UTC here is only a convenient container for Eastern civil date arithmetic.
  // The event itself carries America/New_York and a local 20:30 start.
  const civilDay = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  let days = (4 - civilDay.getUTCDay() + 7) % 7;
  const minutes = part("hour") * 60 + part("minute");
  if (days === 0 && minutes >= REMINDER_HOUR * 60 + REMINDER_MINUTE) days = 7;
  civilDay.setUTCDate(civilDay.getUTCDate() + days);
  return civilDay.toISOString().slice(0, 10).replace(/-/g, "");
}

/** A standalone calendar file; downloading it never submits the signup form. */
export function weeklyReminderCalendar(readingDate: string | null, now: number): string | null {
  const day = nextReminderDay(readingDate, now);
  if (!day) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Torah For The Table//Weekly Collection//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE",
    `TZID:${CALENDAR_ZONE}`,
    "BEGIN:DAYLIGHT",
    "DTSTART:20070311T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0400",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "DTSTART:20071104T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "TZOFFSETFROM:-0400",
    "TZOFFSETTO:-0500",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    // A fixed UID lets calendar apps update the series instead of adding a second one.
    "UID:weekly-collection@torahforthetable.com",
    `DTSTAMP:${icsTimestamp(new Date(now))}`,
    `DTSTART;TZID=${CALENDAR_ZONE}:${day}${REMINDER_START}`,
    `DTEND;TZID=${CALENDAR_ZONE}:${day}${REMINDER_END}`,
    `RRULE:${WEEKLY_RULE}`,
    `SUMMARY:${CALENDAR_TITLE}`,
    `DESCRIPTION:${CALENDAR_DETAILS}`,
    `URL:${CALENDAR_RETURN_URL}`,
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${CALENDAR_TITLE}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/** Google Calendar's prefilled event page for the same weekly series. */
export function weeklyReminderGoogleUrl(readingDate: string | null, now: number): string | null {
  const day = nextReminderDay(readingDate, now);
  if (!day) return null;
  const query = new URLSearchParams({
    action: "TEMPLATE",
    text: CALENDAR_TITLE,
    details: CALENDAR_DETAILS,
    dates: `${day}${REMINDER_START}/${day}${REMINDER_END}`,
    ctz: CALENDAR_ZONE,
    recur: `RRULE:${WEEKLY_RULE}`,
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}
