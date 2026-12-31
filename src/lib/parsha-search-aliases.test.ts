import { describe, expect, it } from "vitest";
import { foldParshaSpellings, parshaSpellingCorrection, suggestParshaName, PARSHA_SEARCH_ALIASES, PARSHA_SPELLING_WORDS } from "@/lib/parsha-search-aliases";
import { matchesParshaSearch } from "@/lib/parsha-normalize";
import { matchesWeeklySearch } from "@/lib/weekly-discovery";
import { PARSHIYOS } from "@/lib/parshiyos";

const record = (parshaKey: string, title = "Wellsprings") => ({ parshaKey, title, year: 5787 });

describe("parsha spelling aliases in search", () => {
  it("covers every reading on the site's list", () => {
    const named = new Set(Object.keys(PARSHA_SEARCH_ALIASES));
    for (const reading of PARSHIYOS) {
      for (const part of reading.split("-")) expect(named.has(part), part).toBe(true);
    }
  });

  it("finds Vayechi and Shemos under the spellings from the review", () => {
    for (const q of ["Vayechi", "Vayechy", "Vayehi", "vayichi", "Parshas Vayehi"]) {
      expect(matchesParshaSearch(q, record("Vayechi")), q).toBe(true);
    }
    for (const q of ["shemos", "shemot", "Shmot", "SHEMOT 5787"]) {
      expect(matchesParshaSearch(q, record("Shemos")), q).toBe(true);
    }
    expect(matchesParshaSearch("shemot", record("Vayechi"))).toBe(false);
    expect(matchesParshaSearch("vayehi", record("Shemos"))).toBe(false);
  });

  it("handles Sefardi spellings, apostrophes, hyphens and two-word names", () => {
    expect(matchesParshaSearch("Ki Tisa", record("Ki Sisa"))).toBe(true);
    expect(matchesParshaSearch("ki teitzei", record("Ki Seitzei"))).toBe(true);
    expect(matchesParshaSearch("Vaera", record("Va'eira"))).toBe(true);
    expect(matchesParshaSearch("Behaalotecha", record("Beha'aloscha"))).toBe(true);
    expect(matchesParshaSearch("Lech-Lecha", record("Lech Lecha"))).toBe(true);
    expect(matchesParshaSearch("acharei mot", record("Acharei Mos-Kedoshim"))).toBe(true);
    expect(matchesParshaSearch("Sukkot", record("Sukkos"))).toBe(true);
    expect(matchesParshaSearch("Miketz", record("Mikeitz"))).toBe(true);
    expect(matchesParshaSearch("vayera", record("Vayeira"))).toBe(true);
  });

  it("never changes unrelated words", () => {
    expect(foldParshaSpellings("Noahide resources")).toBe("noahide resources");
    expect(foldParshaSpellings("Acharei Mos")).toBe("acharei mos");
    expect(matchesParshaSearch("noahide", record("Noach", "Noahide Resources"))).toBe(true);
  });

  it("names the reading for a 'showing results for' line", () => {
    expect(parshaSpellingCorrection("Vayehi")).toEqual({ typed: "vayehi", display: "Vayechi" });
    expect(parshaSpellingCorrection("shemot 5787")?.display).toBe("Shemos");
    expect(parshaSpellingCorrection("Vayechi")).toBeNull();
    expect(parshaSpellingCorrection("moshe")).toBeNull();
  });

  it("suggests a close reading name only for near misses", () => {
    expect(suggestParshaName("Vayechhi")).toBe("Vayechi");
    expect(suggestParshaName("Shemoss")).toBe("Shemos");
    expect(suggestParshaName("Beshalah")).toBe("Beshalach");
    expect(suggestParshaName("rambam")).toBeNull();
    expect(suggestParshaName("Vayechi")).toBeNull();
    expect(suggestParshaName("the dead man started talking")).toBeNull();
  });

  it("gives the homepage search the same help word by word", () => {
    expect(PARSHA_SPELLING_WORDS["tisa"]).toBe("sisa");
    expect(matchesWeeklySearch(["Wellsprings", "Parshas Vayechi"], "vayehi")).toBe(true);
    expect(matchesWeeklySearch(["Wellsprings", "Parshas Shemos"], "shmot")).toBe(true);
    expect(matchesWeeklySearch(["Wellsprings", "Parshas Ki Sisa"], "ki tisa")).toBe(true);
    expect(matchesWeeklySearch(["Wellsprings", "Parshas Shemos"], "vayehi")).toBe(false);
  });
});
