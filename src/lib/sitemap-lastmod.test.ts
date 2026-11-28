import { describe, expect, it } from "vitest";
import { latestSitemapDate } from "./sitemap-lastmod";

describe("sitemap hub lastmod aggregation", () => {
  it("uses the newest real published edition modification date", () => {
    const dates = ["2026-10-29", "2026-11-05", "2026-10-31"];
    expect(dates.reduce<string | null>((last, date) => latestSitemapDate(last, date), null)).toBe("2026-11-05");
  });
  it("does not invent a date when none was recorded", () => {
    expect(latestSitemapDate(null, null)).toBeNull();
    expect(latestSitemapDate("2026-11-05", null)).toBe("2026-11-05");
    expect(latestSitemapDate(null, "2026-11-05")).toBe("2026-11-05");
  });
});

describe("sitemap reading identities", () => {
  it("uses canonical combined readings and aliases without merging Yom Tov into Parsha", async () => {
    const { canonicalLibraryReading } = await import("./reading-library");
    const { readingSlug, readingPagePath, isYomTovReading } = await import("./reading-page");
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../routes/sitemap[.]xml.ts", import.meta.url), "utf8");
    expect(source).toContain("canonicalLibraryReading(row.parsha_key)");
    expect(source).toContain("canonical && !isYomTovReading(reading)");
    expect(source).toContain("readingPagePath(reading, row.jewish_year)");
    for (const [raw, slug] of [["Acharei Mot-Kedoshim", "acharei-mos-kedoshim"], ["Matos-Masei", "matos-masei"], ["Nitzavim-Vayeilech", "nitzavim-vayeilech"]]) {
      expect(readingSlug(canonicalLibraryReading(raw)!)).toBe(slug);
    }
    expect(readingPagePath(canonicalLibraryReading("Vayeitzei")!, 5787)).toBe("/parsha/vayetzei/5787");
    expect(isYomTovReading(canonicalLibraryReading("Sukkot")!)).toBe(true);
  });
});
