import { describe, expect, it } from "vitest";
import { weeklyCardBadges } from "./weekly-card-badges";
import { seriesBrief, TFTT_ORIGINAL_EDITION_SERIES } from "./tftt-originals";

describe("homepage weekly card badges", () => {
  it("shows TFTT Original as quiet provenance", () => {
    expect(weeklyCardBadges(true, null)).toEqual([{ label: "TFTT Original", tone: "subtle" }]);
  });
  it("keeps a NEW status visible on an original instead of hiding it", () => {
    expect(weeklyCardBadges(true, "NEW")).toEqual([
      { label: "TFTT Original", tone: "subtle" },
      { label: "NEW", tone: "status" },
    ]);
  });
  it("shows an outside publication's status badge alone", () => {
    expect(weeklyCardBadges(false, "NEW")).toEqual([{ label: "NEW", tone: "status" }]);
    expect(weeklyCardBadges(false, "  ")).toEqual([]);
  });
});

describe("homepage originals intro lines", () => {
  it("explains each of the nine series in one short line", () => {
    expect(TFTT_ORIGINAL_EDITION_SERIES.map((s) => [s.title, seriesBrief(s)])).toEqual([
      ["The Illustrated Parsha", "An illustrated journey through the Parsha and Rashi"],
      ["Parsha Questions & Answers", "20 Rashi-based questions and answers"],
      ["Parsha Puzzles", "Interactive Parsha puzzles for children and families"],
      ["Stories for the Shabbos Table", "Three source-based stories, each with a question"],
      ["Questions Beneath the Surface", "Difficult questions and source-based answers"],
      ["Parsha Pearls from the Ramban", "One Ramban explained in depth"],
      ["Treasures from the Medrash", "Discover the teachings behind the Parsha"],
      ["Insights from the Chizkuni", "Distinctive explanations of familiar pesukim"],
      ["In the Margins", "Three insights from classical mefarshim"],
    ]);
  });
});
