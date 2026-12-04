import { weeklyReleaseAt } from "@/lib/weekly-release";

export const WEEKLY_REMINDER_SHOWN_KEY = "tftt:weekly-reminder-shown:v1";
export const WEEKLY_SUBSCRIBER_KNOWN_KEY = "tftt:weekly-subscriber-known:v1";
export const WEEKLY_SUBSCRIBED_EVENT = "tftt:weekly-subscribed";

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

/** A standalone calendar file; downloading it never submits the signup form. */
export function weeklyReminderCalendar(readingDate: string | null, now: number): string | null {
  const start = nextWeeklyRelease(readingDate, now);
  if (!start) return null;
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const dateKey = start.toISOString().slice(0, 10);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Torah For The Table//Weekly Collection//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:weekly-collection-${dateKey}@torahforthetable.com`,
    `DTSTAMP:${icsTimestamp(new Date(now))}`,
    `DTSTART:${icsTimestamp(start)}`,
    `DTEND:${icsTimestamp(end)}`,
    "SUMMARY:New Divrei Torah from Torah For The Table",
    "DESCRIPTION:New Divrei Torah every Thursday. Full collection available by 8 PM ET.",
    "URL:https://torahforthetable.com/",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
