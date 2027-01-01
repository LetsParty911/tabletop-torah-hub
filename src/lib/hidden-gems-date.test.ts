import { describe, expect, it } from "vitest";
import { formatGemReadingDate } from "./hidden-gems";

describe("P40 Hidden Gems reading date", () => {
  it("shows a Shabbos date in words", () => {
    expect(formatGemReadingDate("2026-12-05")).toBe("Shabbos, Dec 5, 2026");
  });
  it("omits Shabbos on other weekdays", () => {
    expect(formatGemReadingDate("2026-12-07")).toBe("Dec 7, 2026");
  });
  it("leaves anything unparseable as given", () => {
    expect(formatGemReadingDate("soon")).toBe("soon");
    expect(formatGemReadingDate("")).toBe("");
  });
});
