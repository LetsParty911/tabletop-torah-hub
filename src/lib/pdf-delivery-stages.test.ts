import { describe, expect, it } from "vitest";
import { pdfDeliveryStagesCsv, summarizePdfDeliveryStages, type StageRow, type StageSession } from "./pdf-delivery-stages";

const sessions: StageSession[] = [
  { id: "m1", device: "mobile", source: "WhatsApp", visitorId: "v-phone" },
  { id: "d1", device: "desktop", source: "Direct", visitorId: "v-desk" },
];
let n = 0;
const row = (event_name: string, session_id: string, extra: Partial<StageRow> = {}): StageRow => ({
  event_name, session_id, event_id: `e${++n}`, visitor_id: session_id === "m1" ? "v-phone" : "v-desk", publication_id: "pub-1", publication_title: "Parsha Puzzles", ...extra,
});
const open = (session: string, action: string, extra: Partial<StageRow> = {}) =>
  row("publication_click", session, { metadata: { action: "open_pdf", action_id: action }, ...extra });
const redirect = (session: string, action: string, status = 302) =>
  row("pdf_route_result", session, { event_id: `pdf-outcome-${action}`, metadata: { action_id: action, http_status: status, outcome: status === 302 ? "redirect_issued" : "route_failed" } });

describe("summarizePdfDeliveryStages", () => {
  it("counts an Open PDF press and its redirect as one request with a redirect, never two actions", () => {
    const result = summarizePdfDeliveryStages(sessions, [open("m1", "a1"), redirect("m1", "a1")], new Set());
    expect(result.totals).toMatchObject({ openRequests: 1, openRedirects: 1, requestsWithRedirect: 1, requestsWithoutRedirect: 0, redirectsWithoutRequest: 0, visits: 1, visitors: 1 });
  });

  it("pairs a Download PDF press with its served redirect and keeps downloads apart from opens", () => {
    const result = summarizePdfDeliveryStages(sessions, [
      row("download", "d1", { metadata: { action: "download", action_id: "a2" } }),
      row("download_served", "d1", { event_id: "served-a2", metadata: { action_id: "a2" } }),
      open("d1", "a3"),
    ], new Set());
    expect(result.totals).toMatchObject({ downloadRequests: 1, downloadRedirects: 1, openRequests: 1, openRedirects: 0, requestsWithRedirect: 1, requestsWithoutRedirect: 1 });
  });

  it("counts a retried delivery of the same record once", () => {
    const press = open("m1", "a1");
    const result = summarizePdfDeliveryStages(sessions, [press, { ...press }, redirect("m1", "a1"), redirect("m1", "a1")], new Set());
    expect(result.totals).toMatchObject({ openRequests: 1, openRedirects: 1 });
  });

  it("reports a redirect without a recorded press separately and never as a request", () => {
    const result = summarizePdfDeliveryStages(sessions, [redirect("m1", "lost")], new Set());
    expect(result.totals).toMatchObject({ openRequests: 0, openRedirects: 1, redirectsWithoutRequest: 1 });
  });

  it("keeps automatic viewer loads out of explicit requests", () => {
    const result = summarizePdfDeliveryStages(sessions, [row("pdf_open", "d1"), row("publication_click", "d1", { metadata: {} })], new Set());
    expect(result.totals).toMatchObject({ viewerLoads: 1, openRequests: 0, downloadRequests: 0 });
    expect(result.byDevice).toEqual([expect.objectContaining({ key: "desktop", viewerLoads: 1 })]);
  });

  it("counts route failures on both routes without calling them redirects", () => {
    const result = summarizePdfDeliveryStages(sessions, [
      redirect("m1", "a1", 404),
      row("download_route_failed", "d1", { event_id: "download-failed-a9", metadata: { action_id: "a9", http_status: 500, outcome: "route_failed" } }),
    ], new Set());
    expect(result.totals).toMatchObject({ routeFailures: 2, openRedirects: 0, downloadRedirects: 0 });
  });

  it("counts an assembled print copy once per preparation and a save press as a press only", () => {
    const table = (action: string, attempt: string) => row("my_table_pdf", "m1", { publication_id: null, publication_title: null, metadata: { action, attempt_id: attempt } });
    const result = summarizePdfDeliveryStages(sessions, [table("prepare", "t1"), table("ready", "t1"), table("ready", "t1"), table("save", "t1"), table("save", "t1"), table("failed", "t2")], new Set());
    expect(result.totals).toMatchObject({ printCopiesReady: 1, printCopySavePresses: 1, openRequests: 0 });
    expect(result.byPublication).toEqual([]);
    expect(result.missingPublicationId).toBe(0);
  });

  it("counts TFTT's own save/print presses (print copy Open, Print buttons, iPhone save/print help) as presses, never as opens", () => {
    const table = (action: string, attempt: string) => row("my_table_pdf", "m1", { publication_id: null, publication_title: null, metadata: { action, attempt_id: attempt } });
    const result = summarizePdfDeliveryStages(sessions, [
      table("ready", "t1"), table("open", "t1"), table("open", "t1"),
      row("print_click", "m1", { publication_id: null, publication_title: null, metadata: { placement: "my_table_review_bar" } }),
      row("print_click", "d1", { publication_id: null, metadata: { placement: "hidden_gem" } }),
      row("pdf_options_click", "d1", { metadata: { action: "save_print_help", placement: "publication_page" } }),
      row("pdf_options_click", "d1", { metadata: { action: "something_else" } }),
    ], new Set());
    expect(result.totals).toMatchObject({ printCopiesReady: 1, printCopyOpens: 1, printClicks: 2, saveHelpOpens: 1, openRequests: 0, downloadRequests: 0 });
    expect(result.missingPublicationId).toBe(0);
    expect(result.byDevice.map((g) => [g.key, g.printClicks])).toEqual([["mobile", 1], ["desktop", 1]]);
  });

  it("ignores save/print presses from visits the report does not keep", () => {
    const result = summarizePdfDeliveryStages(sessions, [row("print_click", "internal-visit", { metadata: {} })], new Set());
    expect(result.totals.printClicks).toBe(0);
  });

  it("splits by publication, device, new or returning reader and source", () => {
    const result = summarizePdfDeliveryStages(sessions, [
      open("m1", "a1"), redirect("m1", "a1"),
      open("d1", "a2", { publication_id: "pub-2", publication_title: "Stories" }), row("pdf_open", "d1", { publication_id: "pub-2", publication_title: "Stories" }),
    ], new Set(["v-desk"]));
    expect(result.byPublication.map((p) => [p.label, p.openRequests, p.openRedirects, p.viewerLoads])).toEqual([["Parsha Puzzles", 1, 1, 0], ["Stories", 1, 0, 1]]);
    expect(result.byDevice.map((d) => [d.key, d.openRequests, d.visits])).toEqual([["mobile", 1, 1], ["desktop", 1, 1]]);
    expect(result.byVisitorType.map((t) => [t.key, t.openRequests])).toEqual([["new", 1], ["returning", 1]]);
    expect(result.bySource.map((s) => [s.label, s.openRequests]).sort()).toEqual([["Direct", 1], ["WhatsApp", 1]]);
  });

  it("ignores every record from a visit the report did not keep", () => {
    const result = summarizePdfDeliveryStages(sessions, [open("qa-visit", "a1"), redirect("qa-visit", "a1"), row("pdf_open", "qa-visit")], new Set());
    expect(result.totals).toMatchObject({ openRequests: 0, openRedirects: 0, viewerLoads: 0, visits: 0 });
  });

  it("flags requests with no publication ID instead of guessing one from the title", () => {
    const result = summarizePdfDeliveryStages(sessions, [open("m1", "a1", { publication_id: null })], new Set());
    expect(result.missingPublicationId).toBe(1);
    expect(result.byPublication).toEqual([]);
    expect(result.totals.openRequests).toBe(1);
  });

  it("exports a breakdown with one row per group", () => {
    const result = summarizePdfDeliveryStages(sessions, [open("m1", "a1"), redirect("m1", "a1")], new Set());
    const csv = pdfDeliveryStagesCsv(result.byDevice, "device", String);
    expect(csv.split("\n")).toHaveLength(2);
    expect(csv.split("\n")[1]).toBe("mobile,1,0,1,0,1,0,0,0,0,0,0,1,1");
  });
});
