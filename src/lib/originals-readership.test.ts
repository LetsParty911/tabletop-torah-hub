import { describe, expect, it } from "vitest";
import { summarizeOriginalsReadership, readershipSeries, MIN_EXPOSED_FOR_RATE } from "./originals-readership";

const r = (event_name: string, visitor_id: string | null, title: string, at: string, publication_id: string | null = "pdf-" + title) =>
  ({ event_name, visitor_id, session_id: "s-" + visitor_id, occurred_at: at, publication_id, publication_title: title, parsha: "Vayeishev" });

describe("originals readership", () => {
  it("maps aliases to the current series names", () => {
    expect(readershipSeries({ publication_title: "Parsha Challenge" })).toBe("Parsha Questions & Answers");
    expect(readershipSeries({ publication_title: "Chizkuni Insights" })).toBe("Insights from the Chizkuni");
    expect(readershipSeries({ publication_title: "The Parsha in Pictures" })).toBe("The Illustrated Parsha");
    expect(readershipSeries({ publication_title: "Parsha in Pictures — Vayeishev" })).toBe("The Illustrated Parsha");
    expect(readershipSeries({ publication_title: "The Illustrated Parsha" })).toBe("The Illustrated Parsha");
    expect(readershipSeries({ publication_title: "The Weekly Dvar" })).toBeNull();
  });
  it("counts distinct clickers once, cohort clicks only after exposure, and multi-original readers", () => {
    const rows = [
      r("publication_impression", "a", "The Parsha in Pictures", "1"),
      r("pdf_open", "a", "The Parsha in Pictures", "2"),
      r("pdf_open", "a", "The Parsha in Pictures", "3"),
      r("pdf_open", "a", "In the Margins", "4"),
      r("pdf_open", "b", "The Parsha in Pictures", "5"),
      r("publication_impression", null, "In the Margins", "6"),
    ];
    const out = summarizeOriginalsReadership(rows);
    const pics = out.series.find((s) => s.title === "The Illustrated Parsha")!;
    expect(pics).toMatchObject({ exposedVisitors: 1, distinctClickers: 2, exposedClickers: 1, uniquePdfOpens: 2 });
    expect(pics.clickThrough).toBeNull();
    expect(out.multiOriginalReaders).toBe(1);
    expect(out.excludedMissingIdentifiers).toBe(1);
  });
  it("shows a rate only with enough exposed visitors", () => {
    const rows = Array.from({ length: MIN_EXPOSED_FOR_RATE }, (_, i) => r("publication_impression", `v${i}`, "In the Margins", "1"));
    rows.push(r("pdf_open", "v0", "In the Margins", "2"));
    expect(summarizeOriginalsReadership(rows).series.find((s) => s.title === "In the Margins")!.clickThrough).toBeCloseTo(1 / MIN_EXPOSED_FOR_RATE);
  });
});
