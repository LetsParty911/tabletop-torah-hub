import { describe, expect, it } from "vitest";
import { CONTENT_SEARCH_PILOT, normalizePdfContentQuery, publicPdfContentHits, verifiedPdfSearchCoverage } from "./pdf-content-search";

describe("limited English PDF content search", () => {
  it("normalizes the same curated variants as the index", () => {
    expect(normalizePdfContentQuery("Joseph dreamed Hanukkah")).toEqual({ status: "ok", tokens: ["chanukah","dream","yosef"] });
    expect(normalizePdfContentQuery("Yosef dreams Chanukah")).toEqual(normalizePdfContentQuery("Joseph dreamed Hanukkah"));
    expect(normalizePdfContentQuery("Pharaoh, Miketz, mitzvos")).toEqual({ status: "ok", tokens: ["mikeitz","mitzvah","paroh"] });
    expect(normalizePdfContentQuery("dreamer")).toEqual({ status: "ok", tokens: ["dreamer"] });
    expect(normalizePdfContentQuery("constructor")).toEqual({ status: "ok", tokens: ["constructor"] });
  });
  it("rejects unsupported scripts and excessive queries instead of dropping terms", () => {
    for (const query of ["יוסף", "Yosef יוסף", "Greek α", "פַּרְעֹה"]) {
      expect(normalizePdfContentQuery(query)).toEqual({ status: "unsupported" });
    }
    for (const query of ["", "a b c d e f g h i", "x".repeat(101), "a".repeat(201)]) {
      expect(normalizePdfContentQuery(query)).toEqual({ status: "invalid" });
    }
  });
  it("returns only exact allowlisted IDs, canonical titles and validated page numbers", () => {
    const id = "0f80d083-0969-4f2d-8cc2-0900ba92c0fd";
    expect(Object.keys(CONTENT_SEARCH_PILOT)).toHaveLength(9);
    expect(Object.values(CONTENT_SEARCH_PILOT).reduce((n, row) => n + row.pages, 0)).toBe(18);
    expect(publicPdfContentHits([{ pdf_id:id, page_numbers:[1,3], matching_pages:2, page_tokens:["secret"] }]))
      .toEqual([{ id, title:"In the Margins", pageNumbers:[1,3] }]);
    expect(publicPdfContentHits([])).toEqual([]);
    for (const row of [{pdf_id:"unknown",page_numbers:[1],matching_pages:1},
      {pdf_id:id,page_numbers:[4],matching_pages:1}, {pdf_id:id,page_numbers:[2,1],matching_pages:2},
      {pdf_id:id,page_numbers:[1,1],matching_pages:2},{pdf_id:id,page_numbers:[1],matching_pages:2}]) {
      expect(() => publicPdfContentHits([row])).toThrow();
    }
  });
});

describe("verified coverage", () => {
  it("counts exact eligible editions, including zero", () => {
    const rows = Object.entries(CONTENT_SEARCH_PILOT).map(([pdf_id, meta]) => ({ pdf_id, page_count: meta.pages }));
    expect(verifiedPdfSearchCoverage(rows)).toBe(9);
    expect(verifiedPdfSearchCoverage(rows.slice(0, 6))).toBe(6);
    expect(verifiedPdfSearchCoverage([])).toBe(0);
    expect(verifiedPdfSearchCoverage(null)).toBeNull();
    expect(verifiedPdfSearchCoverage([rows[0], rows[0]])).toBeNull();
    expect(verifiedPdfSearchCoverage([{...rows[0], page_count: 99}])).toBeNull();
    expect(verifiedPdfSearchCoverage([{pdf_id:"unknown", page_count:1}])).toBeNull();
  });
});
