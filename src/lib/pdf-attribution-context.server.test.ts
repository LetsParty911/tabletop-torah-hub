import { describe, expect, it } from "vitest";
import { withGlobalPdfAttribution } from "./pdf-attribution-context.server";
import { pdfAccessActions, type PdfAccessRow } from "./pdf-access";

const row = (event_name: string, occurred_at: string, event_id: string): PdfAccessRow => ({ event_name, occurred_at, event_id, visitor_id: "v", session_id: "s", publication_id: "p", metadata: { action_id: "a" } });
describe("admin-only global attribution reads", () => {
  it("uses unbounded-in-time related context before filtering, not a finite boundary padding", async () => {
    const first = row("download", "2026-10-01T23:59:59Z", "client");
    const late = row("download_served", "2026-12-01T00:00:01Z", "server");
    const calls: string[] = [];
    const query: any = { select: () => query, in: (field: string) => { calls.push(field); return query; }, order: () => query, range: async () => ({ data: [first, late], error: null }) };
    const rows = await withGlobalPdfAttribution([late], { from: () => query });
    expect(pdfAccessActions(rows)).toHaveLength(0);
    expect(calls).toContain("session_id");
    expect(calls).toContain("metadata->>action_id");
    expect(rows[0]?.occurred_at).toBe(late.occurred_at);
  });
  it("fails the report rather than silently double-counting when global evidence is unavailable", async () => {
    const query: any = { select: () => query, in: () => query, order: () => query, range: async () => ({ data: null, error: { message: "unavailable" } }) };
    await expect(withGlobalPdfAttribution([row("download", "2026-12-03T00:00:00Z", "one")], { from: () => query })).rejects.toThrow("PDF attribution context unavailable");
  });
  it("performs no extra read for ordinary public clicks or non-download evidence", async () => {
    const click = row("publication_click", "2026-12-03T00:00:00Z", "one");
    const rows = [click];
    expect(await withGlobalPdfAttribution(rows, { from: () => { throw new Error("Should not query"); } })).toBe(rows);
  });
});