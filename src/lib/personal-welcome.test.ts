import { describe, it, expect } from "vitest";
import { additions, currentReadingIds, greeting, weeklyCadence, localClock, makeSnapshot, mergeSnapshot, newPublicationsLine, readSnapshot } from "./personal-welcome";

describe("private welcome", () => {
  it("uses safe fallback for a bad clock", () => {
    expect(localClock(new Date("bad"), 0)).toBeNull();
    expect(localClock(new Date("2026-12-29T12:00:00Z"), 0)).toBeNull();
    expect(greeting(null, false)).toBe("Welcome! We're glad you're here.");
  });
  it("takes the greeting hour from the same clock as the date line", () => {
    const at = (iso: string) => localClock(new Date(iso), new Date(iso).getTime());
    const late = new Date(2026, 11, 31, 2, 39);
    const clock = localClock(late, late.getTime())!;
    expect(clock.label).toBe("Thursday, Dec 31 · 2:39 AM");
    expect(clock).toMatchObject({ day: 4, hour: 2 });
    expect(greeting(clock, false)).toBe("Hello! We're glad you're here.");
    const evening = new Date(2026, 11, 30, 21, 43);
    const e = localClock(evening, evening.getTime())!;
    expect(e.label).toBe("Wednesday, Dec 30 · 9:43 PM");
    expect(greeting(e, true)).toBe("Good evening! Welcome back!");
    const noon = new Date(2026, 11, 30, 12, 5);
    expect(localClock(noon, noon.getTime())).toMatchObject({ day: 3, hour: 12 });
    const midnight = new Date(2026, 11, 30, 0, 5);
    expect(localClock(midnight, midnight.getTime())).toMatchObject({ hour: 0, label: "Wednesday, Dec 30 · 12:05 AM" });
    expect(at("bad")).toBeNull();
  });
  it("handles all weekdays without guessing sunset or holiday", () => {
    for (let day = 0; day < 7; day++) for (let hour = 0; hour < 24; hour++) {
      const result = greeting({ day, hour, label: "" }, false);
      expect(result).toContain("We're glad you're here.");
      if (day === 6) expect(result).not.toContain("Shavua Tov");
      if (day === 5 && hour >= 12) expect(result).not.toContain("Erev Shabbos");
    }
  });
  it("counts only newly visible distinct IDs within the same week", () => {
    const a = makeSnapshot("2026-12-26", "Vayechi", ["a", "b", "b"]);
    const b = makeSnapshot("2026-12-26", "Vayechi", ["b", "c", "c", "d"]);
    expect(additions(a, b)).toBe(2);
    expect(additions(a, makeSnapshot("2027-01-02", "Shemos", ["c"]))).toBeNull();
    expect(additions(a, null)).toBeNull();
    expect(newPublicationsLine(2)).toBe("2 new publications since your last visit.");
    expect(newPublicationsLine(0)).toBeNull();
  });
  it("preserves known IDs and prevents override or older week corruption", () => {
    const current = makeSnapshot("2026-12-26", "Vayechi", ["a", "b"])!;
    const stale = makeSnapshot("2026-12-26", "Vayechi", ["a"])!;
    expect(mergeSnapshot(current, stale)?.ids).toEqual(["a", "b"]);
    expect(mergeSnapshot(makeSnapshot("2027-01-02", "Shemos", ["c"]), stale)).toBeNull();
    expect(additions(current, makeSnapshot("2026-12-26", "Shemos", ["c"]))).toBeNull();
    expect(mergeSnapshot(current, makeSnapshot("2026-12-26", "Shemos", ["c"])!)).toBeNull();
  });
  it("rejects calendar-invalid saved weeks", () => {
    for (const week of ["9999-99-99", "2026-02-29", "2026-04-31"]) expect(makeSnapshot(week, "Shemos", ["a"])).toBeNull();
    expect(makeSnapshot("2028-02-29", "Shemos", ["a"])).not.toBeNull();
  });
  it("discards invalid or corrupt storage", () => {
    for (const bad of [null, "{}", "bad", '{"week":"2026-12-26","ids":[1]}']) expect(readSnapshot(bad)).toBeNull();
  });
  it("matches this reading's IDs like the loader: combined week keyed both ways and spelling variants", () => {
    const rows = [
      { id: "vp-hyphen", parsha_key: "Vayakhel-Pekudei" },
      { id: "vp-space", parsha_key: "Vayakhel Pekudei" },
      { id: "vp-prefix", parsha_key: "Parshas Vayakhel - Pekudei" },
      { id: "other", parsha_key: "Ki Sisa" },
      { id: "none", parsha_key: null },
    ];
    expect(currentReadingIds(rows, "Vayakhel-Pekudei")).toEqual(["vp-hyphen", "vp-space", "vp-prefix"]);
    expect(currentReadingIds(rows, "Vayakhel Pekudei")).toEqual(["vp-hyphen", "vp-space", "vp-prefix"]);
    const spelled = [{ id: "s1", parsha_key: "Shemos" }, { id: "s2", parsha_key: "Shemot" }, { id: "s3", parsha_key: "shemos" }];
    expect(currentReadingIds(spelled, "Shemos")).toEqual(["s1", "s2", "s3"]);
    expect(currentReadingIds(spelled, "Shemot")).toEqual(["s1", "s2", "s3"]);
    expect(currentReadingIds(spelled, null)).toEqual([]);
    // Exact count: 2 truly new PDFs in a combined week keyed both ways.
    const before = makeSnapshot("2027-03-06", "Vayakhel-Pekudei", ["vp-hyphen"]);
    const after = makeSnapshot("2027-03-06", "Vayakhel-Pekudei", currentReadingIds(rows, "Vayakhel-Pekudei"));
    expect(additions(before, after)).toBe(2);
  });
  it("cadence falls back to the neutral sentence when the render time is stale or implausible (F-04)", () => {
    const neutral = "New selections usually arrive from Tuesday.";
    const tuesday = Date.parse("2026-12-29T15:00:00Z"); // Tuesday 10:00 AM New York
    expect(weeklyCadence(tuesday, tuesday + 5 * 60_000)).toBe("Our weekly selections usually start arriving on Tuesdays.");
    expect(weeklyCadence(tuesday, tuesday + 25 * 60 * 60_000)).toBe(neutral); // 25 hours old, page seen on Wednesday
    expect(weeklyCadence(tuesday, tuesday + 16 * 60_000)).toBe(neutral);
    expect(weeklyCadence(tuesday + 60 * 60_000, tuesday)).toBe(neutral); // render time in the future
    expect(weeklyCadence(null, tuesday)).toBe(neutral);
    expect(weeklyCadence(Number.NaN, tuesday)).toBe(neutral);
  });
});
