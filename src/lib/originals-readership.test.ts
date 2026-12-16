import { describe, expect, it } from "vitest";
import { summarizeOriginalsReadership, readershipSeries, MIN_EXPOSED_FOR_RATE } from "./originals-readership";

const r = (event_name: string, visitor_id: string | null, title: string, at: string, publication_id: string | null = "pdf-" + title) =>
  ({ event_name, visitor_id, session_id: "s-" + visitor_id, occurred_at: at, publication_id, publication_title: title, parsha: "Vayeishev" });

describe("originals readership", () => {
  it("maps aliases to the current series names", () => {
    expect(readershipSeries({ publication_title: "Parsha Challenge" })).toBe("Parsha Questions & Answers");
    expect(readershipSeries({ publication_title: "Chizkuni Insights" })).toBe("Insights from the Chizkuni");
    expect(readershipSeries({ publication_title: "The Weekly Dvar" })).toBeNull();
  });
  it("counts distinct clickers once, cohort clicks only after exposure, and multi-original readers", () => {
    const rows = [
      r("publication_impression", "a", "The Illustrated Parsha", "1"),
      r("pdf_open", "a", "The Illustrated Parsha", "2"),
      r("pdf_open", "a", "The Illustrated Parsha", "3"),
      r("pdf_open", "a", "In the Margins", "4"),
      r("pdf_open", "b", "The Illustrated Parsha", "5"),
      r("publication_impression", null, "In the Margins", "6"),
    ];
    const out = summarizeOriginalsReadership(rows);
    const pics = out.series.find((s) => s.title === "The Illustrated Parsha")!;
    expect(pics).toMatchObject({ exposedVisitors: 1, distinctClickers: 2, exposedClickers: 1, uniquePdfAccesses: 2 });
    expect(pics.clickThrough).toBeNull();
    expect(out.multiOriginalReaders).toBe(1);
    expect(out.excludedMissingIdentifiers).toBe(1);
  });
  it("counts direct Open PDF requests separately from viewer loads and downloads, with no redirect duplication", () => {
    const pics = "The Illustrated Parsha";
    const margins = "In the Margins";
    const click = { ...r("publication_click", "a", pics, "1"), event_id: "click-1", metadata: { action: "open_pdf", action_id: "a1" } };
    const repeat = { ...click, event_id: "click-2", metadata: { action: "open_pdf", action_id: "a2" } };
    const preview = { ...r("pdf_open", "a", pics, "2"), event_id: "preview-1" };
    const download = { ...r("download", "a", margins, "3"), event_id: "download-1", metadata: { action_id: "d1" } };
    const served = { ...r("download_served", "a", margins, "4"), event_id: "served-1", metadata: { action_id: "d1" } };
    const result = summarizeOriginalsReadership([
      click, click, repeat, preview, preview, download, served,
      { ...r("pdf_route_result", "a", pics, "2"), metadata: { action_id: "a1", http_status: 302 } },
      r("publication_click", "b", margins, "5"),
      { ...r("publication_click", "c", "Torah Wellsprings", "6"), metadata: { action: "open_pdf" } },
    ]);
    expect(result.series.find(s => s.title === pics)).toMatchObject({ uniquePdfAccesses: 1, openRequests: 2, viewerLoads: 1, downloadRequests: 0 });
    expect(result.series.find(s => s.title === margins)).toMatchObject({ uniquePdfAccesses: 1, openRequests: 0, viewerLoads: 0, downloadRequests: 1, historicalRedirects: 0, distinctClickers: 2 });
    expect(result.totals).toEqual({ openRequests: 2, viewerLoads: 1, downloadRequests: 1, historicalRedirects: 0 });
    expect(result.openingVisitors).toBe(1);
    expect(result.multiOriginalReaders).toBe(1);
  });
  it("reproduces the nine direct requests and one embedded load pattern across eight originals", () => {
    const titles = ["The Illustrated Parsha", "Parsha Questions & Answers", "Stories for the Shabbos Table", "Questions Beneath the Surface", "Parsha Pearls from the Ramban", "Insights from the Chizkuni", "Treasures from the Medrash", "In the Margins", "Stories for the Shabbos Table"];
    const clicks = titles.map((title, i) => ({ ...r("publication_click", "a", title, `2026-12-16T13:33:${String(i).padStart(2, "0")}Z`), event_id: `click-${i}`, metadata: { action: "open_pdf", action_id: `action-${i}` } }));
    const redirects = clicks.map(click => ({ ...click, event_name: "pdf_route_result", event_id: `route-${click.event_id}`, metadata: { action_id: click.metadata.action_id, http_status: 302 } }));
    const result = summarizeOriginalsReadership([...clicks, ...redirects, r("pdf_open", "b", titles[0], "2026-12-16T13:16:43Z")]);
    expect(result.totals).toEqual({ openRequests: 9, viewerLoads: 1, downloadRequests: 0, historicalRedirects: 0 });
    expect(result.series.reduce((n, s) => n + s.uniquePdfAccesses, 0)).toBe(9);
    expect(result.openingVisitors).toBe(2);
    expect(result.multiOriginalReaders).toBe(1);
  });
  it("uses the report’s canonical access decisions instead of recounting excluded rows", () => {
    const click = { ...r("publication_click", "a", "In the Margins", "1"), metadata: { action: "open_pdf" } };
    expect(summarizeOriginalsReadership([click], undefined, []).totals.openRequests).toBe(0);
    expect(summarizeOriginalsReadership([click], undefined, [{ key: "click:1", kind: "open_pdf_click", row: click }]).totals.openRequests).toBe(1);
  });
  it("shows a rate only with enough exposed visitors", () => {
    const rows = Array.from({ length: MIN_EXPOSED_FOR_RATE }, (_, i) => r("publication_impression", `v${i}`, "In the Margins", "1"));
    rows.push(r("pdf_open", "v0", "In the Margins", "2"));
    expect(summarizeOriginalsReadership(rows).series.find((s) => s.title === "In the Margins")!.clickThrough).toBeCloseTo(1 / MIN_EXPOSED_FOR_RATE);
  });
});
