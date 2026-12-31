import { describe, expect, it } from "vitest";
import { dismissWelcomeBack, lastWeekList, matchLastWeek, readSeries, rememberSeries, seriesTitleKey, SERIES_KEY, welcomeBackDismissed, LAST_WEEK_MS } from "./welcome-back";
import { crossWeekAdditions, makeSnapshot, newForReadingLine } from "./personal-welcome";
import type { SavedList } from "./shabbos-table-store";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const now = Date.parse("2027-01-07T21:05:00-05:00");
const list = (items: SavedList["items"], updatedAt = now - 6 * 864e5): SavedList => ({ week: "shemos-5787", label: "Parshas Shemos 5787", updatedAt, items });

describe("P27 part 4: N new since your last visit, across weeks", () => {
  it("counts this week's collection when the last visit was in an earlier week", () => {
    const last = makeSnapshot("2027-01-02", "Shemos", ["a", "b"]);
    const cur = makeSnapshot("2027-01-09", "Va'eira", ["c", "d", "e"]);
    expect(crossWeekAdditions(last, cur)).toBe(3);
    expect(newForReadingLine(3, "Va'eira")).toBe("3 new publications for Va'eira since your last visit.");
    expect(newForReadingLine(1, "Va'eira")).toBe("1 new publication for Va'eira since your last visit.");
  });
  it("stays neutral for the same week, a same-date override, an older week, or nothing known", () => {
    const a = makeSnapshot("2027-01-02", "Shemos", ["a"]);
    expect(crossWeekAdditions(a, makeSnapshot("2027-01-02", "Shemos", ["a", "b"]))).toBeNull();
    expect(crossWeekAdditions(a, makeSnapshot("2027-01-02", "Vaera", ["b"]))).toBeNull();
    expect(crossWeekAdditions(makeSnapshot("2027-01-09", "Vaera", ["b"]), a)).toBeNull();
    expect(crossWeekAdditions(null, a)).toBeNull();
    expect(newForReadingLine(0, "Va'eira")).toBeNull();
    expect(newForReadingLine(4, null)).toBeNull();
  });
});

describe("P27 part 4: your table last week", () => {
  it("series titles drop the parsha name, year and 'Parshas'", () => {
    expect(seriesTitleKey("Parsha Pearls from the Ramban – Shemos 5787")).toBe("parsha pearls from the ramban");
    expect(seriesTitleKey("Parsha Pearls from the Ramban - Va'eira 5787")).toBe("parsha pearls from the ramban");
    expect(seriesTitleKey("Torah Wellsprings Parshas Lech Lecha")).toBe("torah wellsprings");
    expect(seriesTitleKey("Parsha Questions & Answers")).toBe("parsha questions & answers");
  });
  it("matches this week's issue by series id first, then by title; a series without a new issue says so", () => {
    const saved = list([{ id: "q1", title: "Parsha Questions & Answers" }, { id: "s1", title: "Stories for the Shabbos Table – Shemos" }, { id: "x1", title: "Rare Weekly Sheet Shemos 5787" }]);
    const thisWeek = [
      { id: "q2", title: "Parsha Questions & Answers", publication_id: "pq" },
      { id: "s2", title: "Something renamed", publication_id: "ps" },
    ];
    const rows = matchLastWeek(saved, {}, { s1: "ps" }, thisWeek);
    expect(rows.map(r => r.match?.id ?? null)).toEqual(["q2", "s2", null]);
    expect(rows[0]!.lastTitle).toBe("Parsha Questions & Answers");
  });
  it("uses looked-up titles for lists saved with ids only, and never matches one issue twice", () => {
    const saved = list([{ id: "a" }, { id: "b" }]);
    const rows = matchLastWeek(saved, { a: "Daf Notes Shemos", b: "Daf Notes Shemos" }, {}, [{ id: "n", title: "Daf Notes Va'eira" }]);
    expect(rows.map(r => r.match?.id ?? null)).toEqual(["n", null]);
    expect(matchLastWeek(list([{ id: "z" }]), {}, {}, [{ id: "n", title: "Saved publication 1" }])[0]!.match).toBeNull();
  });
  it("only a recent list counts as last week", () => {
    expect(lastWeekList([list([{ id: "a" }])], now)?.week).toBe("shemos-5787");
    expect(lastWeekList([list([{ id: "a" }], now - LAST_WEEK_MS - 1)], now)).toBeNull();
    expect(lastWeekList([], now)).toBeNull();
  });
  it("remembers series on this device only, ignores bad values, and survives blocked storage", () => {
    const s = mem();
    rememberSeries(s, [["a", "pa"], ["b", null], ["bad id!", "x"]]);
    expect(readSeries(s)).toEqual({ a: "pa" });
    s.setItem(SERIES_KEY, "{bad"); expect(readSeries(s)).toEqual({});
    const blocked = { getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("blocked"); } };
    expect(() => rememberSeries(blocked, [["a", "pa"]])).not.toThrow();
    expect(readSeries(blocked)).toEqual({});
  });
  it("× hides the card for this week only", () => {
    const s = mem();
    dismissWelcomeBack(s, "vaeira-5787");
    expect(welcomeBackDismissed(s, "vaeira-5787")).toBe(true);
    expect(welcomeBackDismissed(s, "bo-5787")).toBe(false);
  });
});
