import { describe, expect, it } from "vitest";
import { chooseCollectionQuickPicks, matchingReaderOrigin, parseCollectionFilters, restoreHomepageFilters, type ReaderListOrigin } from "./reading-collection-navigation";
import { readerBackLink } from "./reader-back-link";

describe("collection navigation", () => {
  it("round trips all collection filters and drops defaults or invalid values", () => {
    expect(parseCollectionFilters({ audience: "Children", length: "short", type: "Questions & Answers" })).toEqual({ audience: "Children", length: "short", type: "Questions & Answers" });
    expect(parseCollectionFilters({ audience: "invalid", length: "All", type: "All" })).toEqual({});
  });

  it("recognizes the exact collection of a PDF even if it is this week's PDF", () => {
    const collection = readerBackLink({ isCurrentWeek: false, parshaKey: "Vayishlach", jewishYear: 5787 });
    const origin: ReaderListOrigin = { kind: "parsha", resourceId: "a", slug: "vayishlach", year: "5787", search: { audience: "Children" } };
    expect(matchingReaderOrigin(origin, "a", collection)).toEqual(origin);
    expect(matchingReaderOrigin(origin, "b", collection)).toBeUndefined();
    expect(matchingReaderOrigin({ ...origin, year: "5786" }, "a", collection)).toBeUndefined();
    expect(matchingReaderOrigin(undefined, "a", collection)).toBeUndefined();
  });

  it("returns global archive results with the original search, audience and page", () => {
    const origin: ReaderListOrigin = { kind: "archive", resourceId: "a", search: { audience: "Children", q: "stories", page: 2 } };
    const fallback = readerBackLink({ isCurrentWeek: false, parshaKey: null, jewishYear: null });
    expect(matchingReaderOrigin(origin, "a", fallback)).toEqual(origin);
    expect(matchingReaderOrigin(origin, "b", fallback)).toBeUndefined();
  });
});

describe("distinct collection starter links", () => {
  const items = [
    { id: "both", audience: ["Children", "Families"], page_count: 1, content_type: null },
    { id: "family", audience: ["Families"], page_count: 5, content_type: null },
    { id: "short", audience: ["Adults"], page_count: 2, content_type: null },
    { id: "long", audience: ["Adults"], page_count: 20, content_type: null },
  ];
  const hasAudience = (item: typeof items[number], audience: "Children" | "Families") => item.audience.includes(audience);
  it("finds the next distinct family and shortest unused PDF instead of dropping links", () => {
    expect(chooseCollectionQuickPicks(items, hasAudience).map((p) => p.resource.id)).toEqual(["both", "family", "short"]);
  });
  it("never fabricates a third item if fewer are available", () => {
    expect(chooseCollectionQuickPicks(items.slice(0, 2), hasAudience)).toHaveLength(2);
    expect(chooseCollectionQuickPicks([], hasAudience)).toEqual([]);
  });
  it("fills available slots even when page counts are missing", () => {
    const unknown = items.slice(0, 3).map((r) => ({ ...r, page_count: null }));
    expect(new Set(chooseCollectionQuickPicks(unknown, hasAudience).map((p) => p.resource.id)).size).toBe(3);
  });
});

 it("restores homepage results only for the same available edition and reader", () => {
  const home = { weekKey: "vayigash-5787", audience: "Children", length: "one-two", contentType: "All", publication: "All", guide: null, favorites: false } as const;
  const origin: ReaderListOrigin = { kind: "home", resourceId: "a", home };
  const collection = readerBackLink({ isCurrentWeek: false, parshaKey: "Vayigash", jewishYear: 5787 });
  expect(matchingReaderOrigin(origin, "a", collection)).toEqual(origin);
  expect(matchingReaderOrigin(origin, "b", collection)).toBeUndefined();
  expect(restoreHomepageFilters(home, "vayigash-5787")).toEqual(home);
  expect(restoreHomepageFilters(home, "vayechi-5787")).toBeUndefined();
});

it("restores bounded weekly search text alongside entry-specific filters", () => {
  const home = { weekKey: "vayechi-5787", audience: "All", length: "All", contentType: "All", publication: "All", guide: null, favorites: false, search: "Ramban blessings" } as const;
  expect(restoreHomepageFilters(home, home.weekKey)).toEqual(home);
  expect(restoreHomepageFilters(home, "shemos-5787")).toBeUndefined();
  expect(restoreHomepageFilters({ ...home, search: "x".repeat(121) }, home.weekKey)).toBeUndefined();
});
