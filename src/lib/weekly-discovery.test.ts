import { describe, expect, it } from "vitest";
import { isDefaultWeeklyPreferences, matchesWeeklySearch, parseWeeklyPreferences, tokenizeSearchText } from "./weekly-discovery";

const stories = ["Stories for the Shabbos Table", "Torah For The Table", "Vayechi", "Stories", "Families"];
const medrash = ["Treasures from the Medrash", null, "Parshas Vayechi", "Brief Insights"];

describe("weekly collection live search", () => {
  it("finds a publication by title, author, parsha or topic", () => {
    expect(matchesWeeklySearch(stories, "stories")).toBe(true);
    expect(matchesWeeklySearch(stories, "torah for the table")).toBe(true);
    expect(matchesWeeklySearch(stories, "vayechi")).toBe(true);
    expect(matchesWeeklySearch(stories, "families")).toBe(true);
    expect(matchesWeeklySearch(stories, "ramban")).toBe(false);
  });
  it("treats alternative transliterations as the same word", () => {
    expect(matchesWeeklySearch(stories, "Shabbat")).toBe(true);
    expect(matchesWeeklySearch(["Shabbat Table Talk"], "shabbos")).toBe(true);
    expect(matchesWeeklySearch(medrash, "Midrash")).toBe(true);
    expect(matchesWeeklySearch(["Midrash Insights"], "medrash")).toBe(true);
    expect(matchesWeeklySearch(medrash, "Parashah")).toBe(true);
    expect(matchesWeeklySearch(["The Illustrated Parsha"], "parashah")).toBe(true);
    expect(matchesWeeklySearch(["Parashah Pearls"], "parsha")).toBe(true);
  });
  it("matches while a word is still being typed, in either spelling", () => {
    expect(matchesWeeklySearch(medrash, "midr")).toBe(true);
    expect(matchesWeeklySearch(medrash, "tre med")).toBe(true);
    expect(matchesWeeklySearch(stories, "shabba")).toBe(true);
  });
  it("requires every typed word and ignores case, accents and punctuation", () => {
    expect(matchesWeeklySearch(stories, "stories medrash")).toBe(false);
    expect(matchesWeeklySearch(["Mi Ka'amcha Yisroel"], "kaamcha")).toBe(true);
    expect(matchesWeeklySearch(stories, "   ")).toBe(true);
    expect(tokenizeSearchText("Shabbat & Midrash")).toEqual(["shabbos", "medrash"]);
  });
});

describe("saved weekly preferences", () => {
  it("restores a saved layout and audience", () => {
    expect(parseWeeklyPreferences('{"view":"list","audience":"Children"}')).toEqual({ view: "list", audience: "Children" });
  });
  it("falls back to the defaults for missing or damaged values", () => {
    for (const raw of [null, "", "not json", "[]", '{"view":"grid","audience":"Everyone"}']) {
      expect(isDefaultWeeklyPreferences(parseWeeklyPreferences(raw))).toBe(true);
    }
  });
});
