import { describe, expect, it } from "vitest";
import { pickWeeklySelection, totalPages } from "./weekly-selection";

const r = (id: string, format_type: string, page_count: number, title = id) => ({ id, title, format_type, page_count });
const SHEMOS = [
  r("ill", "Illustrated Torah", 1),
  r("a7a14e40-3509-4e68-8764-c395a5e53e59", "Questions & Answers", 2, "Parsha Questions & Answers"),
  r("puz", "Puzzles & Activities", 2),
  r("15aa0fd6-da87-4346-8057-df9a95516c88", "Stories", 3, "Stories for the Shabbos Table"),
  r("197161b8-d59c-4313-aadf-aa4cb840687b", "Meforshim & Medrash", 1, "Parsha Pearls from the Ramban"),
  r("long", "Essays", 16),
];

describe("weekly selection", () => {
  it("uses the approved editor's picks for Shemos 5787, in role order", () => {
    const picks = pickWeeklySelection(SHEMOS, "Shemos", 5787)!;
    expect(picks.map(p => [p.role, p.resource.title])).toEqual([
      ["discuss", "Parsha Questions & Answers"],
      ["inspire", "Stories for the Shabbos Table"],
      ["learn", "Parsha Pearls from the Ramban"],
    ]);
    expect(totalPages(picks)).toBe(6);
  });
  it("falls back by format and shortest length in other weeks", () => {
    const week = [r("q", "Questions & Answers", 3), r("p", "Puzzles & Activities", 1), r("s", "Stories", 2), r("m", "Meforshim & Medrash", 1), r("e", "Essays", 2)];
    expect(pickWeeklySelection(week, "Va'eira", 5787)!.map(p => p.resource.id)).toEqual(["p", "s", "m"]);
  });
  it("skips anything longer than 4 pages and fills a missing editor's pick", () => {
    const week = SHEMOS.filter(x => !x.id.startsWith("15aa")).concat(r("st2", "Stories", 2), r("st9", "Stories", 9));
    const picks = pickWeeklySelection(week, "Shemos", 5787)!;
    expect(picks.find(p => p.role === "inspire")!.resource.id).toBe("st2");
  });
  it("hides with fewer than two picks", () => {
    expect(pickWeeklySelection([r("e", "Essays", 2), r("s", "Stories", 2)], "Bo", 5787)).toBeNull();
    expect(pickWeeklySelection([], "Bo", 5787)).toBeNull();
    expect(pickWeeklySelection(SHEMOS, null, 5787)).toBeNull();
  });
  it("keeps the packet at 8 pages or fewer", () => {
    const week = [r("q", "Questions & Answers", 4), r("s", "Stories", 4), r("m", "Meforshim & Medrash", 3)];
    const picks = pickWeeklySelection(week, "Bo", 5787)!;
    expect(totalPages(picks)).toBeLessThanOrEqual(8);
    expect(picks.length).toBe(2);
  });
});
