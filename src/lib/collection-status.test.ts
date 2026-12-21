import { describe, expect, it } from "vitest";
import { currentBriefInsights, collectionCountLine, displayContentType, hasDisplayedCollectionChanged, isCollectionComplete, pdfActionHrefs, publishedEditionYear } from "./collection-status";
import { formatTypeLabel } from "./format-labels";

describe("collection status", () => {
  it("is complete only at 100% with live published items", () => {
    expect(isCollectionComplete(100, false, 23)).toBe(true);
    expect(isCollectionComplete(95, false, 23)).toBe(false);
    expect(isCollectionComplete(100, true, 23)).toBe(false);
    expect(isCollectionComplete(100, false, 0)).toBe(false);
    expect(isCollectionComplete(null, false, 23)).toBe(false);
  });
  it("never says more coming once complete", () => {
    const done = collectionCountLine(23, true);
    expect(done).toContain("All 23");
    expect(done).toContain("complete");
    expect(done).not.toMatch(/more coming/i);
    expect(collectionCountLine(5, false)).toMatch(/more coming/);
  });
});

describe("PDF actions", () => {
  it("use the existing open and download routes", () => {
    expect(pdfActionHrefs("a b")).toEqual({ open: "/view/a%20b/pdf", download: "/view/a%20b/download" });
  });
});

describe("Questions & Answers label", () => {
  it("wins over Short Vorts/Brief Insights format", () => {
    expect(displayContentType("Questions & Answers", "Short Vorts", formatTypeLabel)).toBe("Questions & Answers");
    expect(displayContentType("Brief Insights", "Short Vorts", formatTypeLabel)).toBe("Brief Insights");
    expect(displayContentType(null, "Stories", formatTypeLabel)).toBe("Stories");
    expect(displayContentType(null, "Puzzles & Activities", formatTypeLabel)).toBe("Puzzles & Activities");
    expect(displayContentType(null, "Illustrated Torah", formatTypeLabel)).toBe("Illustrated Torah");
    for (const format of ["Parsha Summaries", "Poetry on the Parsha", "Meforshim & Medrash", "Mixed Collections"]) {
      expect(displayContentType(null, format, formatTypeLabel)).toBe(format);
    }
    expect(displayContentType(null, "Essays", formatTypeLabel)).toBe("Parsha Essays");
    expect(displayContentType(null, "Questions & Answers", formatTypeLabel)).toBe("Questions & Answers");
    expect(displayContentType("Questions & Answers", "Questions & Answers", formatTypeLabel)).toBe("Questions & Answers");
  });
});

describe("home collection identity after hydration", () => {
  it("invalidates the route when the next parsha is published", () => {
    expect(hasDisplayedCollectionChanged(
      { isFallback: true, fallbackParshaKey: "Noach" },
      { isFallback: false, fallbackParshaKey: null },
    )).toBe(true);
  });

  it("invalidates when an existing live collection becomes a fallback", () => {
    expect(hasDisplayedCollectionChanged(
      { isFallback: false, fallbackParshaKey: null },
      { isFallback: true, fallbackParshaKey: "Noach" },
    )).toBe(true);
  });

  it("invalidates when the fallback collection switches", () => {
    expect(hasDisplayedCollectionChanged(
      { isFallback: true, fallbackParshaKey: "Bereishis" },
      { isFallback: true, fallbackParshaKey: "Noach" },
    )).toBe(true);
  });

  it("updates PDFs without routing when collection identity is unchanged", () => {
    expect(hasDisplayedCollectionChanged(
      { isFallback: true, fallbackParshaKey: "Noach" },
      { isFallback: true, fallbackParshaKey: "Noach" },
    )).toBe(false);
    expect(hasDisplayedCollectionChanged(
      { isFallback: false, fallbackParshaKey: null },
      { isFallback: false, fallbackParshaKey: null },
    )).toBe(false);
  });
});

describe("current Brief Insights editions", () => {
  const resources = [
    { id: "a", format_type: "Short Vorts", content_type: null },
    { id: "b", format_type: "Brief Insights", content_type: null },
    { id: "c", format_type: null, content_type: "Brief Insights" },
    { id: "d", format_type: "Short Vorts", content_type: "Questions & Answers" },
    { id: "e", format_type: "Essays", content_type: null },
  ];
  it("returns every matching edition in canonical weekly order using the same filter as the homepage", () => {
    expect(currentBriefInsights({ isFallback: false, resources }).map(r => r.id)).toEqual(["a", "b", "c"]);
  });
  it("does not show last year's or last week's fallback as current", () => {
    expect(currentBriefInsights({ isFallback: true, resources })).toEqual([]);
    expect(currentBriefInsights({ isFallback: false, resources: [] })).toEqual([]);
  });
});

 describe("published collection year", () => {
  it("uses actual published metadata, never the upcoming calendar or the first row only", () => {
    expect(publishedEditionYear([{ jewish_year: null }, { jewish_year: 5787 }, { jewish_year: 5787 }])).toBe(5787);
    expect(publishedEditionYear([{ jewish_year: 5786 }, { jewish_year: 5787 }])).toBeNull();
    expect(publishedEditionYear([])).toBeNull();
    expect(publishedEditionYear([{ jewish_year: 0 }])).toBeNull();
  });
});
