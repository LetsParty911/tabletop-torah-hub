import { describe, it, expect } from "vitest";
import { summarizeReadingLibrary, readingLibraryGroup, completeReadingLibrary } from "./reading-library";
describe("complete reading index", () => {
  it("includes combined readings, holidays and legacy aliases without double counting", () => {
    const rows = [
      {parsha_key:"Vayetzei", jewish_year:5787},
      {parsha_key:"Vayeitzei", jewish_year:5786},
      {parsha_key:"Acharei Mos-Kedoshim", jewish_year:5786},
      {parsha_key:"Sukkos", jewish_year:5787},
      {parsha_key:"Special collection", jewish_year:5786},
      {parsha_key:null, jewish_year:5786},
      {parsha_key:"Pinchas", jewish_year:null},
    ];
    const result = summarizeReadingLibrary(rows);
    expect(result.reduce((n,r)=>n+r.count,0)).toBe(5);
    expect(result.find(r=>r.slug==="vayetzei")).toMatchObject({count:2,years:[5787,5786],permanentParsha:true});
    expect(result.find(r=>r.slug==="acharei-mos-kedoshim")?.permanentParsha).toBe(true);
    expect(result.find(r=>r.slug==="sukkos")?.permanentParsha).toBe(false);
    expect(result.find(r=>r.slug==="special-collection")?.permanentParsha).toBe(false);
  });
});

describe("reading library groups", () => {
  it("keeps canonical, combined, holiday and unknown readings distinct", () => {
    expect(readingLibraryGroup("Vayeitzei")).toBe("bereishis");
    expect(readingLibraryGroup("Vayakhel-Pekudei")).toBe("shemos");
    expect(readingLibraryGroup("Behar-Bechukosai")).toBe("vayikra");
    expect(readingLibraryGroup("Matos-Masei")).toBe("bamidbar");
    expect(readingLibraryGroup("Nitzavim-Vayeilech")).toBe("devarim");
    expect(readingLibraryGroup("Pesach")).toBe("yom-tov");
    expect(readingLibraryGroup("Special collection")).toBe("other-readings");
  });
});

import { PARSHIYOS_54 } from "./parshiyos";
import { buildDownloadFilename } from "./download-filename";

describe("Hark review: directory and public filenames", () => {
  it("lists all weekly parshiyos, including empty ones, without inflating totals", () => {
    const entries = completeReadingLibrary(summarizeReadingLibrary([{ parsha_key: "Vayeshev", jewish_year: 5787 }]));
    expect(PARSHIYOS_54.every(name => entries.some(entry => entry.parsha_key === name))).toBe(true);
    expect(entries.find(entry => entry.parsha_key === "Mikeitz")).toMatchObject({ count: 0, years: [], permanentParsha: true });
    expect(entries.reduce((count, entry) => count + entry.count, 0)).toBe(1);
  });
  it("uses Vayeishev in newly served filenames", () => { expect(buildDownloadFilename("Vayeshev", "Questions Beneath the Surface")).toMatch(/^Parshas-Vayeishev_/); });
});

import { evergreenParshaSlugs, permanentParshaIndexable, permanentParshaVorts } from "./permanent-parsha-content";
import { toParshaComparableKey, matchesParshaSearch } from "./parsha-normalize";
import { hebcalToParshaKey } from "./parshiyos";

describe("permanent content eligibility and Mikeitz spelling", () => {
  it("merges publication spelling variants without changing canonical URLs or counts", () => {
    const names = ["Mikeitz", "Miketz", "Mikketz", "Mikaitz"];
    for (const name of names) {
      expect(toParshaComparableKey(name)).toBe(toParshaComparableKey("Mikeitz"));
      expect(matchesParshaSearch(name, {parshaKey: "Mikeitz", title: "Torah"})).toBe(true);
      expect(hebcalToParshaKey("Parashat " + name)).toBe("Mikeitz");
    }
    const entries = summarizeReadingLibrary(names.map(parsha_key => ({parsha_key, jewish_year: 5787})));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({slug:"mikeitz", count:4});
  });
  it("includes useful source-linked content even before any PDFs are published", () => {
    expect(permanentParshaVorts("Mikeitz")).toHaveLength(3);
    expect(permanentParshaVorts("Miketz")).toHaveLength(3);
    expect(permanentParshaIndexable("Mikeitz", 0)).toBe(true);
    expect(evergreenParshaSlugs()).toContain("mikeitz");
    expect(evergreenParshaSlugs()).not.toContain("miketz");
    expect(new Set(evergreenParshaSlugs()).size).toBe(evergreenParshaSlugs().length);
  });
  it("retains noindex for empty placeholders and includes actual published collections", () => {
    expect(permanentParshaIndexable("Not a parsha", 0)).toBe(false);
    const empty = PARSHIYOS_54.find(name => !permanentParshaIndexable(name, 0));
    expect(empty).toBeDefined();
    expect(permanentParshaIndexable(empty!, 1)).toBe(true);
  });
});
