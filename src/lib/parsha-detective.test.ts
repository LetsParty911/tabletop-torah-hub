import { describe, expect, it } from "vitest";
import { activeOriginalSeriesIds, groupOriginalEditions, originalsPageDescription, visibleOriginalSeries, type OriginalEditionRow } from "./original-editions";
import { PARSHA_DETECTIVE_PUBLICATION_ID, TFTT_ORIGINAL_EDITION_SERIES, TFTT_ORIGINAL_SERIES, tfttOriginalSeriesById } from "./tftt-originals";

const PC = "0fa3db5f-c153-4311-a007-415c3c022143";
const ST = "88719788-42fb-4e0b-a34b-3ea1868e750d";
const IM = "86d9b1b2-cebf-42e5-b623-dfc1b5c5b411";
const PP = "81b9fadd-3f96-43a2-b21d-6619567e8b1b";
const row = (id: string, publication_id: string, parsha_key = "Vayetzei"): OriginalEditionRow => ({
  id, publication_id, parsha_key, jewish_year: 5787, created_at: "2026-11-16T12:00:00Z",
});

const CH = "a247e4ef-b79f-4967-b2a8-8000c8278ecb";
const MD = "40e5fe38-3ca5-4f29-8d97-6542b3bd7899";
const QB = "805a1953-841e-4e12-a9fd-cc17a7ad3200";
const PIC = "19ad2855-de08-47b2-a327-c3191a6e67b9";
const PUZZLES = "acb756a2-fceb-4380-a678-40853c58340d";

describe("nine active weekly originals", () => {
  it("uses the verified publication IDs and stable fixed order", () => {
    expect(TFTT_ORIGINAL_SERIES.map((s) => s.id)).toEqual([PC, ST, IM, PP]);
    expect(TFTT_ORIGINAL_EDITION_SERIES.map((s) => s.title)).toEqual([
      "The Illustrated Parsha",
      "Insights from the Chizkuni",
      "Parsha Pearls from the Ramban",
      "Treasures from the Medrash",
      "Questions Beneath the Surface",
      "In the Margins",
      "Stories for the Shabbos Table",
      "Parsha Questions & Answers",
      "Parsha Puzzles",
    ]);
  });

  it("always shows nine series descriptions, even with no current PDF", () => {
    expect(visibleOriginalSeries([]).map((s) => s.id)).toEqual([PIC, CH, PP, MD, QB, IM, ST, PC, PUZZLES]);
    expect(visibleOriginalSeries(undefined)).toHaveLength(9);
    expect(originalsPageDescription(visibleOriginalSeries([]))).toContain("Parsha Pearls");
    expect(originalsPageDescription(visibleOriginalSeries([]))).not.toContain("The Parsha Detective");
  });

  it("publishes only real editions and never borrows an old or third-party PDF", () => {
    const rows = [row("qa", PC), row("stories", ST), row("margins", IM), row("pearls", PP), row("old-detective", PARSHA_DETECTIVE_PUBLICATION_ID)];
    const [group] = groupOriginalEditions(rows, (id) => `thumb/${id}`);
    expect(group.editions.map((e) => e.id)).toEqual(["pearls", "margins", "stories", "qa"]);
    expect(activeOriginalSeriesIds(rows)).toEqual([PP, IM, ST, PC]);
  });

  it("groups both illustrated and puzzle editions by their verified publication IDs", () => {
    const rows = [row("illustrated", PIC, "Mikeitz"), row("puzzles", PUZZLES, "Mikeitz"), row("outside", "outside", "Mikeitz")];
    expect(groupOriginalEditions(rows, () => null)[0].editions.map(e => e.seriesTitle)).toEqual(["The Illustrated Parsha", "Parsha Puzzles"]);
    expect(activeOriginalSeriesIds(rows)).toEqual([PIC, PUZZLES]);
  });

  it("does not promote discontinued Detective as a current original, but keeps its historical attribution", () => {
    expect(TFTT_ORIGINAL_EDITION_SERIES.some((s) => s.id === PARSHA_DETECTIVE_PUBLICATION_ID)).toBe(false);
    expect(tfttOriginalSeriesById(PARSHA_DETECTIVE_PUBLICATION_ID)?.title).toBe("The Parsha Detective");
  });

  it("does not invent a Parsha Pearls edition before one is published", () => {
    const rows = [row("qa", PC), row("stories", ST), row("margins", IM)];
    expect(groupOriginalEditions(rows, () => null)[0].editions.map((e) => e.seriesTitle)).toEqual([
      "In the Margins", "Stories for the Shabbos Table", "Parsha Questions & Answers"
    ]);
  });
});
