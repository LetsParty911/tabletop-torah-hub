/** Browser-only greeting. Weekly availability is supplied by existing catalogue state. */
import { toParshaComparableKey, toParshaComparableKeys } from "./parsha-normalize";
export const HISTORY_KEY = "tftt.welcome.catalogue.v2";
/** Same sanity window as the welcome clock: a render time further than this from now is treated as unknown. */
export const RENDER_TIME_LIMIT_MS = 15 * 60 * 1000;
/** Not shown on the homepage since the status copy was restored to main (F-02). Kept guarded:
 * a cached or old render time (or one in the future) gives the neutral sentence, never another day's. */
export function weeklyCadence(reference: number | null, now: number = Date.now()): string {
  let day = "";
  try {
    if (reference !== null && Number.isFinite(reference) && Number.isFinite(now) && Math.abs(now - reference) <= RENDER_TIME_LIMIT_MS)
      day = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "America/New_York" }).format(reference);
  } catch { /* use normal cadence */ }
  switch (day) {
    case "Sunday":
    case "Monday": return "A new week of Torah begins. Selections usually start arriving Tuesday.";
    case "Tuesday": return "Our weekly selections usually start arriving on Tuesdays.";
    case "Wednesday": return "More selections arrive throughout the week, starting Tuesday.";
    case "Thursday": return "Selections usually arrive from Tuesday through Thursday.";
    default: return "New selections usually arrive from Tuesday.";
  }
}
export type Snapshot = { week: string; reading: string; ids: string[] };
const MAX_IDS = 500;
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
function validReadingDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function readSnapshot(value: string | null): Snapshot | null {
  try {
    const s = JSON.parse(value ?? "null");
    if (!s || !validReadingDate(s.week) ||
      typeof s.reading !== "string" || !s.reading || s.reading.length > 100 || !Array.isArray(s.ids) || s.ids.length > MAX_IDS || !s.ids.every(validId)) return null;
    return { week: s.week, reading: s.reading, ids: [...new Set<string>(s.ids)] };
  } catch { return null; }
}
export function makeSnapshot(week: string | null, reading: string | null, ids: string[]): Snapshot | null {
  return week && reading ? readSnapshot(JSON.stringify({ week, reading: reading.trim().toLowerCase(), ids: [...new Set(ids)] })) : null;
}
export function additions(previous: Snapshot | null, current: Snapshot | null): number | null {
  if (!previous || !current || previous.week !== current.week || previous.reading !== current.reading) return null;
  const known = new Set(previous.ids);
  return current.ids.filter(id => !known.has(id)).length;
}
/** P27 part 4: the last visit was in an earlier week. Everything in this week's
 * collection that was not known then is new for this reader. Never for an older or
 * same-date collection (that stays neutral, as above). */
export function crossWeekAdditions(previous: Snapshot | null, current: Snapshot | null): number | null {
  if (!previous || !current || previous.week >= current.week || previous.reading === current.reading) return null;
  const known = new Set(previous.ids);
  return current.ids.filter(id => !known.has(id)).length;
}
export function newForReadingLine(count: number | null, readingName: string | null): string | null {
  if (count === null || count <= 0 || !readingName) return null;
  return `${count} new ${count === 1 ? "publication" : "publications"} for ${readingName} since your last visit.`;
}
/** A stale tab cannot erase known IDs or newer reading history. An override on
 * the same date stays neutral until a new week, instead of guessing an identity. */
export function mergeSnapshot(stored: Snapshot | null, current: Snapshot): Snapshot | null {
  if (!stored || stored.week < current.week) return current;
  if (stored.week > current.week || stored.reading !== current.reading) return null;
  return makeSnapshot(current.week, current.reading, [...stored.ids, ...current.ids]);
}
export function localClock(now: Date, reference: number | null): { day: number; hour: number; label: string } | null {
  // A timestamp from a trusted server render gives a rough sanity check; no timezone lookup or transmission.
  if (!Number.isFinite(now.getTime()) || reference === null || !Number.isFinite(reference) ||
      Math.abs(now.getTime() - reference) > RENDER_TIME_LIMIT_MS) return null;
  try {
    // One formatter, one instant: the weekday, the hour shown in the label and the
    // greeting's hour all come from the same parts, so they can never disagree.
    const parts = new Intl.DateTimeFormat("en-US", {
      weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
    }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
    const weekday = part("weekday");
    const day = WEEKDAYS.indexOf(weekday);
    const hour12 = Number(part("hour"));
    const pm = part("dayPeriod").toUpperCase() === "PM";
    if (day < 0 || !Number.isInteger(hour12)) return null;
    const hour = (hour12 % 12) + (pm ? 12 : 0);
    return { day, hour,
      label: `${weekday}, ${part("month")} ${part("day")} · ${part("hour")}:${part("minute")} ${part("dayPeriod")}` };
  } catch { return null; }
}
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function greeting(clock: ReturnType<typeof localClock>, returning: boolean): string {
  const end = returning ? " Welcome back!" : " We're glad you're here.";
  if (!clock) return returning ? "Welcome back! We're glad you're here." : "Welcome! We're glad you're here.";
  if (clock.day === 0) return "Shavua Tov!" + end;
  // Avoid assumptions about local candle-lighting times, especially on Friday afternoon or Saturday.
  if (clock.day === 5 && clock.hour >= 5 && clock.hour < 12) return "Good Erev Shabbos!" + end;
  // Late night (midnight to 5 AM) gets a plain hello, never "Good evening" next to 2 AM.
  if (clock.hour < 5) return "Hello!" + end;
  if (clock.hour >= 18) return "Good evening!" + end;
  return (clock.hour < 12 ? "Good morning!" : "Good afternoon!") + end;
}
export function newPublicationsLine(count: number | null): string | null {
  if (count === null || count <= 0) return null;
  return count === 1 ? "1 new publication since your last visit." : count + " new publications since your last visit.";
}
/** IDs of this reading's publications, matched the same way the homepage loader
 * groups the collection (comparable keys), so combined weeks and spelling
 * variants are not undercounted. */
export function currentReadingIds(resources: readonly { id: string; parsha_key?: string | null }[], readingKey: string | null): string[] {
  if (!readingKey) return [];
  const wanted = new Set(toParshaComparableKeys(readingKey));
  return resources.filter(resource => typeof resource.parsha_key === "string" && wanted.has(toParshaComparableKey(resource.parsha_key))).map(resource => resource.id);
}
