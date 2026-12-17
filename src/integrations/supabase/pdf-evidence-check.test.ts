import { it, expect } from "vitest";
import { pdfEvidenceCheck, type EventRow } from "./admin-analytics-canonical";

const route: EventRow = {
  event_name: "pdf_route_result", occurred_at: "2026-12-17T10:02:00Z",
  visitor_id: "v", session_id: "s", publication_id: "p", publication_title: null,
  is_new_visitor: null, path: null, device_type: null, source_group: null,
  metadata: { action_id: "a", http_status: 302 },
};
const view = { visitor_id: "v", session_id: "s", created_at: "2026-12-17T10:01:00Z", utm_source: null, utm_campaign: null };

it("deduplicates actions and page views while preserving distinct requests", async () => {
  const result = await pdfEvidenceCheck([route, route, { ...route, metadata: { action_id: "b", http_status: 302 } }], async () => [view, view]);
  expect(result.detail).toContain("2 belong to 1 sessions");
  expect(result.status).toBe("warning");
});

it("does not look up normal, internal, failed or incomplete records", async () => {
  let calls = 0;
  for (const batch of [[route, { ...route, event_name: "publication_click" }], [{ ...route, is_internal: true }],
    [{ ...route, visitor_id: null }], [{ ...route, metadata: { http_status: 404, action_id: "a" } }]]) {
    await pdfEvidenceCheck(batch, async () => { calls++; return []; });
  }
  expect(calls).toBe(0);
});

it("requires both identifiers and a nearby view, suppressing tests", async () => {
  for (const row of [{ ...view, visitor_id: "x" }, { ...view, session_id: "x" },
    { ...view, created_at: "2026-12-16T10:00:00Z" }, { ...view, utm_campaign: "qa_android_incognito" }]) {
    expect((await pdfEvidenceCheck([route], async () => [row])).detail).toContain("0 belong");
  }
});

it("withholds totals on lookup failure", async () => {
  const result = await pdfEvidenceCheck([route], async () => { throw new Error("offline"); });
  expect(result.detail).toContain("incomplete");
});
