import { describe, expect, it } from "vitest";
import { matchesParshaSearch, toParshaComparableKey } from "./parsha-normalize";

const makeRow = (parshaKey: string) => ({
  parshaKey,
  title: "Parsha Questions & Answers",
  publication: "Parsha Questions & Answers",
  publisher: null,
  subtitle: null,
  description: "Questions and answers for the Shabbos table",
});

describe("Vayetzei is the preferred spelling; Vayeitzei remains a compatibility alias", () => {
  it("Hebcal reading, dropdown and search all use canonical Vayetzei", async () => {
    const { hebcalToParshaKey, PARSHIYOS, PARSHIYOS_54 } = await import("./parshiyos");
    expect(hebcalToParshaKey("Parashat Vayetzei")).toBe("Vayetzei");
    expect(hebcalToParshaKey("Parashat Vayeitzei")).toBe("Vayetzei");
    expect(PARSHIYOS).toContain("Vayetzei");
    expect(PARSHIYOS).not.toContain("Vayeitzei");
    expect(PARSHIYOS_54).toContain("Vayetzei");
    expect(toParshaComparableKey("Vayeitzei")).toBe(toParshaComparableKey("Vayetzei"));
    expect(toParshaComparableKey("Parshas Vayeitzei")).toBe(toParshaComparableKey("Vayetzei"));
    expect(matchesParshaSearch("Vayetzei", makeRow("Vayeitzei"))).toBe(true);
    expect(matchesParshaSearch("Vayeitzei", makeRow("Vayetzei"))).toBe(true);
  });
});

describe("Vayeira spelling aliases", () => {
  it("matches Vayera and Vayeira as the same parsha key, including prefixes", () => {
    expect(toParshaComparableKey("Vayera")).toBe(toParshaComparableKey("Vayeira"));
    expect(toParshaComparableKey("Parshas Vayera")).toBe(toParshaComparableKey("Parshas Vayeira"));
    expect(toParshaComparableKey("Vayera")).not.toBe(toParshaComparableKey("Va'eira"));
  });

  it.each([
    ["vayera", "Vayeira"],
    ["vayeira", "Vayera"],
    ["Parshas Vayera", "Vayeira"],
    ["Parshas Vayeira", "Vayera"],
    ["VAYERA", "Vayeira"],
    ["vayeira", "Vayeira"],
  ])('search "%s" finds a PDF assigned to "%s"', (query, parsha) => {
    expect(matchesParshaSearch(query, makeRow(parsha))).toBe(true);
  });

  it("preserves ordinary title and description search", () => {
    expect(matchesParshaSearch("challenge", makeRow("Vayeira"))).toBe(true);
    expect(matchesParshaSearch("questions", makeRow("Vayeira"))).toBe(true);
    expect(matchesParshaSearch("vayera", { ...makeRow("Noach"), description: "Notes on Vayeira" })).toBe(true);
  });

  it("does not match unrelated parshiyos or Va'eira", () => {
    expect(matchesParshaSearch("vayera", makeRow("Noach"))).toBe(false);
    expect(matchesParshaSearch("vayera", makeRow("Va'eira"))).toBe(false);
  });
});

describe("cross-field archive metadata search", () => {
  const row = { ...makeRow("Bereishis"), title: "Torah Wellsprings", publication: "Torah Wellsprings", year: 5787 };
  it("matches a publication, parsha and year across fields", () => {
    expect(matchesParshaSearch("Wellsprings Bereishis 5787", row)).toBe(true);
    expect(matchesParshaSearch("Wellsprings Bereishis 5782", row)).toBe(false);
    expect(matchesParshaSearch("Wellsprings Noach", row)).toBe(false);
    expect(matchesParshaSearch("Wellsprings Bereishis 5782", { ...row, description: "Based on a talk from 5782" })).toBe(false);
    expect(matchesParshaSearch("Wellsprings   Bereishis 5787", row)).toBe(true);
  });
  it("preserves Miketz aliases in combined queries", () => {
    expect(matchesParshaSearch("questions Miketz 5787", { ...makeRow("Mikeitz"), year: 5787 })).toBe(true);
  });
});
