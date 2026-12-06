import { describe, it, expect } from "vitest";
import { chanukahRelevance, CHANUKAH_CANDIDATE_FILTER, CHANUKAH_INSIGHTS, CHANUKAH_PATH } from "./chanukah-content";
import { permanentParshaSlug } from "./reading-library";

describe("evergreen Chanukah discovery", () => {
  it.each(["Chanukah", "Chanuka", "Chanukkah", "Hanukah", "Hanukkah", "חנוכה", "חֲנוּכָּה"])("recognizes explicit title spellings: %s", title => {
    expect(chanukahRelevance({ title: "Torah for " + title, parsha_key: "Vayeishev" })).toBe("dedicated");
  });
  it("keeps mixed publications distinct, preserves their original archive keys", () => {
    const edition = { title: "ArtScroll by the Shabbos Table", description: "Includes a Chanukah menorah essay", parsha_key: "Vayetzei" };
    expect(chanukahRelevance(edition)).toBe("related");
    expect(permanentParshaSlug(edition.parsha_key)).toBe("vayetzei");
    expect(edition.parsha_key).toBe("Vayetzei");
  });
  it("does not label ordinary weekly editions as Chanukah solely by their parsha", () => {
    expect(chanukahRelevance({ title: "Weekly Dvar", parsha_key: "Mikeitz" })).toBeNull();
    expect(chanukahRelevance({ title: "AchanukahExtra" })).toBeNull();
    expect(chanukahRelevance({ title: null, description: null })).toBeNull();
  });
  it("uses fixed candidate fields and maintains permanent source-linked content", () => {
    expect(CHANUKAH_PATH).toBe("/chanukah");
    expect(CHANUKAH_CANDIDATE_FILTER).toContain("description.ilike.%chanuk%");
    expect(CHANUKAH_CANDIDATE_FILTER).toContain("title.ilike.%hanuk%");
    expect(CHANUKAH_INSIGHTS).toHaveLength(3);
    expect(CHANUKAH_INSIGHTS.every(v => v.text && v.discussion && v.sourceUrl.startsWith("https://www.sefaria.org/"))).toBe(true);
  });
});

describe("canonical permanent parsha links", () => {
  it.each(["Miketz", "Mikeitz", "Mikketz", "Mikaitz"])("uses Mikeitz for %s", reading => {
    expect(permanentParshaSlug(reading)).toBe("mikeitz");
  });
  it("does not manufacture parsha URLs for holiday or unknown labels", () => {
    for (const key of [null, "", "Chanukah", "Pesach", "Unknown collection"]) expect(permanentParshaSlug(key)).toBeUndefined();
    expect(permanentParshaSlug("Vayeitzei")).toBe("vayetzei");
    expect(permanentParshaSlug("Vayakhel-Pekudei")).toBe("vayakhel-pekudei");
  });
});
