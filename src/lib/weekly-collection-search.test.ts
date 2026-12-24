import { describe, expect, it } from "vitest";
import { matchesWeeklySearch, parseWeeklyView } from "./weekly-collection-search";

describe("local weekly search", () => {
  const metadata = ["Ramban Pearls", "Rabbi Cohen", "Vayechi", "The blessings of Yaakov", "Parsha insights"];
  it("matches query terms across title, author, parsha and topic", () => {
    expect(matchesWeeklySearch("COHEN Vayechi blessings", metadata)).toBe(true);
    expect(matchesWeeklySearch("chizkuni cohen", metadata)).toBe(false);
  });
  it("normalizes punctuation and accents while supporting Hebrew", () => {
    expect(matchesWeeklySearch("mi kaamcha", ["Mi Ka’amcha Yisroel"])).toBe(true);
    expect(matchesWeeklySearch("lech lecha", ["Lech-Lecha"])).toBe(true);
    expect(matchesWeeklySearch("בראשית", ["בְּרֵאשִׁית"])).toBe(true);
  });
  it("keeps empty queries and missing metadata safe and defaults to cards", () => {
    expect(matchesWeeklySearch("  ", [null, undefined])).toBe(true);
    expect(matchesWeeklySearch("something", [null])).toBe(false);
    expect(parseWeeklyView(null)).toBe("cards");
    expect(parseWeeklyView("list")).toBe("list");
    expect(parseWeeklyView("invalid")).toBe("cards");
  });
});
