import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCatalogContextCache, fillPublicationContext, idsNeedingContext, pdfsCatalogReader, resolveCatalogContext,
  type CatalogContext,
} from "./event-publication-context.server";

// Two editions of the same parsha in different years: the case P33 protects.
const SHEMOS_5787 = "11111111-1111-4111-8111-111111111111";
const SHEMOS_5788 = "22222222-2222-4222-8222-222222222222";
const catalog = new Map<string, CatalogContext>([
  [SHEMOS_5787, { parsha: "Shemos", jewish_year: 5787 }],
  [SHEMOS_5788, { parsha: "Shemos", jewish_year: 5788 }],
]);

beforeEach(() => clearCatalogContextCache());

describe("P33 catalogue fallback for publication context", () => {
  it("fills a missing year from that publication's own catalogue row (5787 vs 5788 isolation)", () => {
    const rows = [
      { event_id: "a", event_name: "publication_click", publication_id: SHEMOS_5787, parsha: "Shemos", jewish_year: null, metadata: {} },
      { event_id: "b", event_name: "publication_click", publication_id: SHEMOS_5788, parsha: "Shemos", jewish_year: null, metadata: {} },
    ];
    const out = fillPublicationContext(rows, catalog);
    expect(out[0]!.jewish_year).toBe(5787);
    expect(out[1]!.jewish_year).toBe(5788);
    expect(out[0]!.metadata).toEqual({ context_source: "catalog", context_filled: "jewish_year" });
  });

  it("never replaces a year the browser sent, even if it differs", () => {
    const row = { event_id: "c", publication_id: SHEMOS_5787, parsha: "Shemos", jewish_year: 5788, metadata: { action: "open_pdf" } };
    const [out] = fillPublicationContext([row], catalog);
    expect(out).toBe(row);
    expect(out!.jewish_year).toBe(5788);
  });

  it("fills a missing parsha too, and leaves unknown or non-publication rows alone", () => {
    const rows = [
      { event_id: "d", publication_id: SHEMOS_5788.toUpperCase(), parsha: null, jewish_year: null, metadata: null },
      { event_id: "e", publication_id: "33333333-3333-4333-8333-333333333333", parsha: null, jewish_year: null },
      { event_id: "f", publication_id: null, parsha: null, jewish_year: null },
    ];
    const before = JSON.stringify(rows);
    const out = fillPublicationContext(rows, catalog);
    expect(out[0]).toMatchObject({ parsha: "Shemos", jewish_year: 5788, metadata: { context_source: "catalog", context_filled: "jewish_year,parsha" } });
    expect(out[1]).toBe(rows[1]);
    expect(out[2]).toBe(rows[2]);
    expect(JSON.stringify(rows)).toBe(before);
  });

  it("asks the catalogue only for valid ids that are missing something", () => {
    expect(idsNeedingContext([
      { publication_id: SHEMOS_5787, parsha: "Shemos", jewish_year: 5787 },
      { publication_id: SHEMOS_5788, parsha: "Shemos", jewish_year: null },
      { publication_id: SHEMOS_5788, parsha: null, jewish_year: null },
      { publication_id: "not-a-uuid", jewish_year: null },
      { publication_id: null },
    ])).toEqual([SHEMOS_5788]);
  });

  it("caches lookups, and a failing or slow catalogue never throws", async () => {
    const read = vi.fn(async (ids: string[]) => new Map(ids.filter((id) => catalog.has(id)).map((id) => [id, catalog.get(id)!])));
    const first = await resolveCatalogContext([SHEMOS_5787, SHEMOS_5788], read);
    expect(first.get(SHEMOS_5788)?.jewish_year).toBe(5788);
    await resolveCatalogContext([SHEMOS_5787], read);
    expect(read).toHaveBeenCalledTimes(1);

    clearCatalogContextCache();
    await expect(resolveCatalogContext([SHEMOS_5787], async () => { throw new Error("down"); })).resolves.toEqual(new Map());
    const slow = await resolveCatalogContext([SHEMOS_5787], () => new Promise(() => {}), Date.now, 10);
    expect(slow.size).toBe(0);
  });

  it("reads only id, parsha_key and jewish_year from pdfs", async () => {
    const inFn = vi.fn(async () => ({ data: [{ id: SHEMOS_5787, parsha_key: "Shemos", jewish_year: 5787 }], error: null }));
    const select = vi.fn(() => ({ in: inFn }));
    const from = vi.fn(() => ({ select }));
    const map = await pdfsCatalogReader({ from })([SHEMOS_5787]);
    expect(from).toHaveBeenCalledWith("pdfs");
    expect(select).toHaveBeenCalledWith("id, parsha_key, jewish_year");
    expect(map.get(SHEMOS_5787)).toEqual({ parsha: "Shemos", jewish_year: 5787 });
  });
});
