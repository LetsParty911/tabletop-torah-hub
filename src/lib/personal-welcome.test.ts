import { describe, it, expect } from "vitest";
import { additions, greeting, localClock, makeSnapshot, newPublicationsLine, readSnapshot } from "./personal-welcome";

describe("private welcome", () => {
  it("uses safe fallback for a bad clock", () => {
    expect(localClock(new Date("bad"), 0)).toBeNull();
    expect(localClock(new Date("2026-12-29T12:00:00Z"), 0)).toBeNull();
    expect(greeting(null, false)).toBe("Welcome! We're glad you're here.");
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
    const a = makeSnapshot("2026-12-26", ["a", "b", "b"]);
    const b = makeSnapshot("2026-12-26", ["b", "c", "c", "d"]);
    expect(additions(a, b)).toBe(2);
    expect(additions(a, makeSnapshot("2027-01-02", ["c"]))).toBeNull();
    expect(additions(a, null)).toBeNull();
    expect(newPublicationsLine(2)).toBe("2 new publications since your last visit.");
    expect(newPublicationsLine(0)).toBeNull();
  });
  it("discards invalid or corrupt storage", () => {
    for (const bad of [null, "{}", "bad", '{"week":"2026-12-26","ids":[1]}']) expect(readSnapshot(bad)).toBeNull();
  });
});
