import { describe, expect, it } from "vitest";
import { pickStarterSelections, pickStartHereSelections, type ChooserResource } from "./table-chooser";
import { TFTT_ORIGINAL_SERIES, FORTHCOMING_TFTT_ORIGINALS } from "./tftt-originals";

type Row = ChooserResource & { publication_id: string | null };
const [PARSHA, STORIES, MARGINS] = TFTT_ORIGINAL_SERIES.map((s) => s.id);

const make = (id: string, title: string, publication_id: string | null): Row => ({
  id, title, publication_id, audience: "Families", format_type: "Stories", page_count: 2,
  publisher: null, subtitle: null, summary_quick: null, content_type: null,
  primary_category: null, publication: null, tags: [], description: null, featured_slot: null,
});

const weeklyDvar = make("dvar", "The Weekly Dvar", "11111111-1111-1111-1111-111111111111");
const otherStories = make("other-stories", "Stories for the Shabbos Table", null);

describe("homepage starter selections (TFTT originals only)", () => {
  it("shows all three originals in fixed order regardless of collection order", () => {
    const rows = [weeklyDvar, make("m", "In the Margins", MARGINS), make("s", "Stories for the Shabbos Table", STORIES), make("p", "Parsha Questions & Answers", PARSHA)];
    expect(pickStarterSelections(rows).map((p) => p.resource.id)).toEqual(["m", "s", "p"]);
  });

  it("omits a missing Stories issue without any substitute", () => {
    const rows = [make("p", "Parsha Questions & Answers", PARSHA), weeklyDvar, otherStories, make("m", "In the Margins", MARGINS)];
    const picks = pickStarterSelections(rows);
    expect(picks.map((p) => p.resource.id)).toEqual(["m", "p"]);
    expect(picks.some((p) => p.resource.id === "dvar" || p.resource.id === "other-stories")).toBe(false);
  });

  it("restores the Stories slot automatically once this week's issue is published", () => {
    const rows = [make("p", "Parsha Questions & Answers", PARSHA), make("m", "In the Margins", MARGINS), make("s2", "Stories — Vayeira", STORIES)];
    expect(pickStarterSelections(rows).map((p) => p.resource.id)).toEqual(["m", "s2", "p"]);
  });

  it("matches renamed originals by publication ID, not title", () => {
    const rows = [make("p", "Parsha Questions & Answers", PARSHA), make("s", "Shabbos Story: Vayeira", STORIES), make("m", "Margins Vayeira", MARGINS)];
    expect(pickStarterSelections(rows).map((p) => p.key)).toEqual(["deeper", "story", "kids"]);
  });

  it("never selects non-TFTT publications, even with original-looking titles", () => {
    const rows = [weeklyDvar, otherStories, make("x", "Parsha Questions & Answers", "22222222-2222-2222-2222-222222222222"), make("y", "In the Margins", null)];
    expect(pickStarterSelections(rows)).toEqual([]);
  });

  it("returns nothing for an empty weekly collection", () => {
    expect(pickStarterSelections([])).toEqual([]);
  });
});

describe("compact Start Here shortcuts", () => {
  const questions = FORTHCOMING_TFTT_ORIGINALS.questions.id;
  const ramban = TFTT_ORIGINAL_SERIES[3].id;
  it("selects the four editorial roles in order using canonical publication IDs", () => {
    const rows = [
      make("insight", "Renamed Ramban issue", ramban),
      weeklyDvar,
      make("discussion", "Renamed questions issue", questions),
      make("story", "Renamed stories issue", STORIES),
      make("qa", "Parsha Questions & Answers", PARSHA),
      make("margins", "In the Margins", MARGINS),
    ];
    expect(pickStartHereSelections(rows).map(p => [p.key, p.label, p.resource.id])).toEqual([
      ["discussion", "A Question for the Table", "discussion"],
      ["insight", "A Torah Insight", "margins"],
      ["ramban", "A Pearl from the Ramban", "insight"],
      ["story", "A Story to Share", "story"],
    ]);
  });
  it("omits absent roles instead of substituting look-alikes or other originals", () => {
    const rows = [
      otherStories,
      make("fake", "Questions Beneath the Surface", null),
      make("margins", "In the Margins", MARGINS),
      make("ramban", "Parsha Pearls from the Ramban", ramban),
    ];
    expect(pickStartHereSelections(rows).map(p => p.resource.id)).toEqual(["margins", "ramban"]);
    expect(pickStartHereSelections([])).toEqual([]);
  });
  it("puts The Parsha in Pictures first and keeps at most four shortcuts", () => {
    const rows = [
      make("story", "Stories", STORIES),
      make("margins", "In the Margins", MARGINS),
      make("ramban", "Ramban", ramban),
      make("discussion", "Questions", questions),
      make("pictures", "Pictures", FORTHCOMING_TFTT_ORIGINALS.pictures.id),
    ];
    expect(pickStartHereSelections(rows).map(p => p.resource.id)).toEqual(["pictures", "discussion", "margins", "ramban"]);
  });
});
