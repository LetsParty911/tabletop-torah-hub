import { describe, expect, it } from "vitest";
import {
  groupSearchTerms,
  percentChange,
  isSukkahSignSeason,
  pageLabel,
  publicationTitleMap,
  seriesAddsInfo,
} from "./analytics-display-extras";

describe("analytics display extras", () => {
  it("shows a title for /view/<id> paths when known", () => {
    const titles = publicationTitleMap([
      { publicationId: "5CB050F5-9F99-489E-98D0-DF98F03286BB", title: "Parsha in Rhyme" },
    ]);
    expect(pageLabel("/view/5cb050f5-9f99-489e-98d0-df98f03286bb", titles)).toEqual({
      label: "Parsha in Rhyme",
      path: "/view/5cb050f5-9f99-489e-98d0-df98f03286bb",
    });
    expect(pageLabel("/view/5cb050f5-9f99-489e-98d0-df98f03286bb/pdf?a=1", titles).label).toBe(
      "Parsha in Rhyme",
    );
    expect(pageLabel("/view/00000000-0000-4000-8000-000000000000", titles)).toEqual({
      label: "/view/00000000-0000-4000-8000-000000000000",
      path: null,
    });
    expect(pageLabel("/", titles)).toEqual({ label: "/", path: null });
  });
  it("groups repeated searches with a count", () => {
    const g = groupSearchTerms([
      { term: "torah sweets shemos" },
      { term: "Torah  sweets shemos" },
      { term: "yosef" },
      { term: "torah sweets shemos" },
      { term: "torah sweets shemos" },
    ]);
    expect(g.map((x) => [x.term, x.count])).toEqual([
      ["torah sweets shemos", 4],
      ["yosef", 1],
    ]);
  });
  it("hides the series column when it only repeats the publication", () => {
    expect(seriesAddsInfo([{ title: "Toras Avigdor", series: "Toras Avigdor" }])).toBe(false);
    expect(seriesAddsInfo([{ title: "Shemos 5787", series: "Toras Avigdor" }])).toBe(true);
  });
  it("gives a % change only when the earlier figure is big enough", () => {
    expect(percentChange(92, 63)).toBe("+46%");
    expect(percentChange(351, 308)).toBe("+14%");
    expect(percentChange(5, 3)).toBeNull();
  });
  it("shows the Sukkah sign only from Elul through Simchas Torah", () => {
    expect(isSukkahSignSeason(new Date("2026-09-01T16:00:00Z"))).toBe(true); // 19 Elul
    expect(isSukkahSignSeason(new Date("2026-10-04T16:00:00Z"))).toBe(true); // 23 Tishrei
    expect(isSukkahSignSeason(new Date("2026-10-05T16:00:00Z"))).toBe(false); // 24 Tishrei
    expect(isSukkahSignSeason(new Date("2026-12-30T16:00:00Z"))).toBe(false); // Tevet
  });
});
