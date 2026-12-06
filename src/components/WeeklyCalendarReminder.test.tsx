import { describe, expect, it } from "vitest";
import { nextThursdayDate, weeklyCalendarLinks } from "./WeeklyCalendarReminder";

describe("weekly calendar reminder", () => {
  it.each([
    ["2026-12-02T14:00:00Z", "20261203"],
    ["2026-12-04T00:59:59Z", "20261203"],
    ["2026-12-04T01:00:00Z", "20261210"],
    ["2027-03-19T00:00:00Z", "20270325"],
    ["2027-03-18T23:59:59Z", "20270318"],
    ["2027-11-12T00:59:59Z", "20271111"],
    ["2027-11-12T01:00:00Z", "20271118"],
  ])("selects the next Thursday at 8 PM Eastern from %s", (now, expected) => {
    expect(nextThursdayDate(Date.parse(now))).toBe(expected);
  });

  it("exports a recurring Eastern-time event and a public link", () => {
    const { ics, googleHref, downloadHref } = weeklyCalendarLinks(Date.parse("2026-12-02T14:00:00Z"));
    expect(ics).toContain("DTSTART;TZID=America/New_York:20261203T200000");
    expect(ics).toContain("DTEND;TZID=America/New_York:20261203T201500");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(ics).toContain("BEGIN:VTIMEZONE");
    expect(ics).toContain("TZOFFSETTO:-0400");
    expect(ics).toContain("TZOFFSETTO:-0500");
    const unfolded = ics.replace(/\r\n[ \t]/g, "");
    expect(unfolded).toContain("URL:https://torahforthetable.com/?utm_source=calendar&utm_medium=reminder&utm_campaign=weekly-torah");
    expect(unfolded).toContain("DESCRIPTION:Check the weekly Parsha collection and print for Shabbos. Holiday schedules may vary.\\nhttps://torahforthetable.com/?utm_source=calendar&utm_medium=reminder&utm_campaign=weekly-torah");
    expect(ics.split("\r\n").every(line => Buffer.byteLength(line, "utf8") <= 75)).toBe(true);
    expect(ics).toContain("TRIGGER:PT0S");
    expect(ics).toContain("TRANSP:TRANSPARENT");
    expect(ics).toContain("DTSTAMP:20261202T140000Z");
    expect(decodeURIComponent(downloadHref.split(",")[1])).toBe(ics);
    const params = new URL(googleHref).searchParams;
    expect(params.get("ctz")).toBe("America/New_York");
    expect(params.get("recur")).toBe("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(params.get("dates")).toBe("20261203T200000/20261203T201500");
    expect(params.get("details")).toContain("https://torahforthetable.com/?utm_source=calendar&utm_medium=reminder&utm_campaign=weekly-torah");
  });
});
