import { describe, expect, it } from "vitest";
import { TFTT_ORIGINAL_EDITION_SERIES, editorialSortValue, PARSHA_IN_PICTURES_PUBLICATION_ID } from "./tftt-originals";
import { ORIGINAL_PROMOTION_SERIES } from "./originals-promotion";
import { pickStartHereSelections } from "./table-chooser";

const ORDER = [
  "The Illustrated Parsha",
  "Parsha Questions & Answers",
  "Parsha Puzzles",
  "Stories for the Shabbos Table",
  "Questions Beneath the Surface",
  "Parsha Pearls from the Ramban",
  "Treasures from the Medrash",
  "Insights from the Chizkuni",
  "In the Margins",
];

describe("original editorial order", () => {
  it("lists the nine originals in the owner's fixed order", () => {
    expect(TFTT_ORIGINAL_EDITION_SERIES.map((s) => s.title)).toEqual(ORDER);
    expect(ORIGINAL_PROMOTION_SERIES.map((s) => s.title)).toEqual(ORDER);
  });
  it("pins originals before any third-party sort value and keeps others unchanged", () => {
    expect(editorialSortValue(PARSHA_IN_PICTURES_PUBLICATION_ID, 50)).toBeLessThan(editorialSortValue("0fa3db5f-c153-4311-a007-415c3c022143", 1));
    expect(editorialSortValue("0fa3db5f-c153-4311-a007-415c3c022143", 1)).toBeLessThan(0);
    expect(editorialSortValue("third-party-id", 7)).toBe(7);
    expect(editorialSortValue(null, 3, "Parsha Challenge-lookalike")).toBe(3);
  });
  it("makes The Illustrated Parsha the first start-here pick", () => {
    const picks = pickStartHereSelections([
      { id: "a", title: "x", publication_id: "805a1953-841e-4e12-a9fd-cc17a7ad3200" },
      { id: "b", title: "y", publication_id: PARSHA_IN_PICTURES_PUBLICATION_ID },
    ] as never);
    expect(picks[0]?.seriesTitle).toBe("The Illustrated Parsha");
  });
});
