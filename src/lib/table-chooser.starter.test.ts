import { describe, expect, it } from "vitest";
import { pickStarterSelections, pickStartHereSelections, pickWeeklyHiddenGem, pickRecommendations, HIDDEN_GEM_ROTATION, type ChooserResource } from "./table-chooser";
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
  const PICS = FORTHCOMING_TFTT_ORIGINALS.pictures.id!;
  const week = (id: string, pub: string, parsha_key = "Vayeishev", jewish_year = 5787) =>
    ({ ...make(id, id, pub), parsha_key, jewish_year });
  const all = HIDDEN_GEM_ROTATION.map((id) => week(`gem-${id}`, id));
  const rows = [week("pics", PICS), week("qa", PARSHA), week("story", STORIES), ...all];

  it("keeps flagship first, one Hidden Gem, then the two favorites", () => {
    const picks = pickStartHereSelections(rows);
    expect(picks.map((p) => p.key)).toEqual(["pictures", "gem", "favorite", "story"]);
    expect(picks[0]!.resource.id).toBe("pics");
    expect(HIDDEN_GEM_ROTATION).not.toContain(PARSHA);
    expect(HIDDEN_GEM_ROTATION).not.toContain(STORIES);
    expect(HIDDEN_GEM_ROTATION).not.toContain(PICS);
  });

  it("is stable within a week and rotates without repeating next week", () => {
    const a = pickWeeklyHiddenGem(rows)?.id;
    expect(pickWeeklyHiddenGem([...rows].reverse())?.id).toBe(a);
    const next = [week("p2", PICS, "Mikeitz"), ...HIDDEN_GEM_ROTATION.map((id) => week(`n-${id}`, id, "Mikeitz"))];
    expect(pickWeeklyHiddenGem(next)?.id).not.toBe(a);
  });

  it("skips unpublished candidates and never substitutes look-alikes", () => {
    const only = [week("pics", PICS), week("m", MARGINS)];
    expect(pickWeeklyHiddenGem(only)?.id).toBe(MARGINS);
    expect(pickWeeklyHiddenGem([week("pics", PICS), { ...week("fake", "x"), title: "In the Margins" }])).toBeNull();
    expect(pickStartHereSelections([])).toEqual([]);
  });
});


describe("guided audience choices match weekly filters", () => {
  const rows: Row[] = [
    { ...make("qa", "Parsha Questions & Answers", PARSHA), audience: "Children" },
    { ...make("stories", "Stories", STORIES), audience: "Families" },
    { ...make("medrash", "Medrash", FORTHCOMING_TFTT_ORIGINALS.medrash.id), audience: "Adults" },
    { ...make("both", "Independent sheet", null), audience: "Children and Families" },
    { ...make("deeper", "Short insight", null), audience: "Deeper Learning", format_type: "Brief Insights" },
    { ...make("slot", "Adult essay", null), audience: "Adults", featured_slot: "children" },
  ];
  it("includes the same multi-audience and registered original memberships", () => {
    expect(pickRecommendations(rows, "kids").map(r => r.id).sort()).toEqual(["both", "qa", "stories"]);
    expect(pickRecommendations(rows, "family").map(r => r.id).sort()).toEqual(["both", "medrash", "qa", "stories"]);
    expect(pickRecommendations(rows, "deeper").map(r => r.id).sort()).toEqual(["deeper", "medrash", "slot"]);
  });
});
