import { describe, expect, it } from "vitest";
import {
  WEEKLY_REMINDER_SHOWN_KEY,
  WEEKLY_REMINDER_TEXT,
  WEEKLY_SUBSCRIBER_KNOWN_KEY,
  markKnownWeeklySubscriber,
  markWeeklyReminderShown,
  nextWeeklyRelease,
  shouldShowWeeklyReminder,
  weeklyReminderCalendar,
  weeklyReminderGoogleUrl,
} from "./weekly-reminder";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("weekly engagement reminder state", () => {
  it("shows at most once for one browser and reading week", () => {
    const storage = memoryStorage();
    expect(shouldShowWeeklyReminder("vayeishev-5787", storage)).toBe(true);
    markWeeklyReminderShown("vayeishev-5787", storage);
    expect(storage.getItem(WEEKLY_REMINDER_SHOWN_KEY)).toBe("vayeishev-5787");
    expect(shouldShowWeeklyReminder("vayeishev-5787", storage)).toBe(false);
    expect(shouldShowWeeklyReminder("mikeitz-5787", storage)).toBe(true);
  });

  it("suppresses only the reminder after a confirmed signup, not the existing form", () => {
    const storage = memoryStorage();
    markKnownWeeklySubscriber(storage);
    expect(storage.getItem(WEEKLY_SUBSCRIBER_KNOWN_KEY)).toBe("confirmed");
    expect(shouldShowWeeklyReminder("vayeishev-5787", storage)).toBe(false);
  });

  it("fails closed when storage or a week identity is unavailable", () => {
    expect(shouldShowWeeklyReminder(null, memoryStorage())).toBe(false);
    expect(shouldShowWeeklyReminder("vayeishev-5787", null)).toBe(false);
  });
});

describe("weekly calendar reminder", () => {
  it("uses the next future Thursday 8 PM Eastern rather than a past deadline", () => {
    expect(nextWeeklyRelease("2026-12-05", Date.parse("2026-12-04T15:00:00Z"))?.toISOString()).toBe(
      "2026-12-11T01:00:00.000Z",
    );
    expect(nextWeeklyRelease("2026-12-05", Date.parse("2026-12-01T15:00:00Z"))?.toISOString()).toBe(
      "2026-12-04T01:00:00.000Z",
    );
  });

  it("stays at 8 PM across the spring DST transition", () => {
    expect(nextWeeklyRelease("2027-03-06", Date.parse("2027-03-12T02:00:00Z"))?.toISOString()).toBe(
      "2027-03-19T00:00:00.000Z",
    );
  });

  it("creates a standard standalone event without any subscription fields", () => {
    const calendar = weeklyReminderCalendar("2026-12-05", Date.parse("2026-12-04T15:00:00Z"));
    expect(calendar).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(calendar).toContain("DTSTART;TZID=America/New_York:20261210T203000");
    expect(calendar).toContain("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(calendar).toContain("SUMMARY:Print Divrei Torah for Shabbos");
    expect(calendar).not.toContain("email");
    expect(calendar?.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("offers the same weekly series to Google Calendar", () => {
    const url = new URL(
      weeklyReminderGoogleUrl("2026-12-05", Date.parse("2026-12-04T15:00:00Z"))!,
    );
    expect(url.searchParams.get("dates")).toBe("20261210T203000/20261210T204500");
    expect(url.searchParams.get("recur")).toBe("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(url.searchParams.get("ctz")).toBe("America/New_York");
  });

  it.each([
    ["2026-12-03T13:59:59Z", "20261203"], // Thursday morning, before 8:30 PM EST
    ["2026-12-04T01:29:59Z", "20261203"], // Thursday 8:29:59 PM EST
    ["2026-12-04T01:30:00Z", "20261210"], // exactly 8:30 PM EST, not future
    ["2026-12-03T18:00:00Z", "20261203"], // before the release, same Thursday
    ["2027-03-19T00:29:59Z", "20270318"], // Thursday 8:29:59 PM EDT
    ["2027-03-19T00:30:00Z", "20270325"], // exactly 8:30 PM EDT
    ["2027-11-11T14:00:00Z", "20271111"], // after fall DST transition, Thursday morning
    ["2026-12-31T15:00:00Z", "20261231"], // Thursday 10 AM EST
    ["2027-01-01T02:00:00Z", "20270107"], // Thursday 9 PM EST
  ])("selects the same future Thursday in both calendar formats (%s)", (iso, day) => {
    const now = Date.parse(iso);
    expect(weeklyReminderCalendar("2026-12-05", now)).toContain(
      `DTSTART;TZID=America/New_York:${day}T203000`,
    );
    expect(new URL(weeklyReminderGoogleUrl("2026-12-05", now)!).searchParams.get("dates")).toBe(
      `${day}T203000/${day}T204500`,
    );
  });

  it("does not skip the next Thursday because of a future reading date", () => {
    const now = Date.parse("2026-12-03T13:00:00Z");
    expect(weeklyReminderCalendar("2027-01-09", now)).toContain(
      "DTSTART;TZID=America/New_York:20261203T203000",
    );
  });

  it("tells visitors the decided time in plain words", () => {
    expect(WEEKLY_REMINDER_TEXT).toBe(
      "A reminder every Thursday at 8:30 PM Eastern, after the weekly release.",
    );
  });

  it("omits the calendar for invalid current timestamps", () => {
    expect(weeklyReminderCalendar("2026-12-05", NaN)).toBeNull();
    expect(weeklyReminderGoogleUrl("2026-12-05", Infinity)).toBeNull();
  });

  it("omits the calendar when no valid reading date is available", () => {
    expect(weeklyReminderCalendar(null, 0)).toBeNull();
    expect(weeklyReminderCalendar("not-a-date", 0)).toBeNull();
  });
});
