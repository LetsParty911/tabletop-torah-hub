import { describe, expect, it } from "vitest";
import { getTableThought } from "./table-thoughts";

describe("weekly Shabbos table thought", () => {
  it("shows the approved Mikeitz thought for the canonical key and spelling variants", () => {
    const approved = getTableThought("Mikeitz");
    expect(approved?.quote).toContain("he gave the credit to Hashem");
    expect(approved?.sourceHebrew).toBe("על פי בראשית מ״א, ט״ז");
    expect(getTableThought("Parshas Miketz")).toEqual(approved);
    expect(getTableThought("Mikaitz")).toEqual(approved);
  });

  it("shows the Vayigash thought for the canonical key and prefixed label", () => {
    const thought = getTableThought("Vayigash");
    expect(thought?.quote).toContain("choose reconciliation over resentment");
    expect(thought?.sourceHebrew).toBe("על פי בראשית מ״ה, ד׳–ה׳");
    expect(getTableThought("Parshas Vayigash")).toEqual(thought);
    expect(getTableThought("vayigash")).toEqual(thought);
  });

  it("preserves previous approved thoughts and hides missing readings", () => {
    expect(getTableThought("Chayei Sarah")?.quote).toContain("Rivkah");
    expect(getTableThought("Toldos")?.quote).toContain("Rechovos");
    expect(getTableThought("Vayechi")).toBeUndefined();
    expect(getTableThought("")).toBeUndefined();
  });
});
