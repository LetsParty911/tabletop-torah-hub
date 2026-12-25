import { describe, expect, it } from "vitest";
import { buildAnalyticsReport, summarizeCanonical, type EventRow } from "./admin-analytics-canonical";
import { buildObservations } from "@/lib/admin-reports";
import { attributePdfAccessRows } from "@/lib/pdf-access";

let n = 0;
const ev = (o: Partial<EventRow> = {}): EventRow => ({
  event_name: "publication_click",
  event_id: `e-${++n}`,
  occurred_at: `2026-10-08T18:${String(n % 60).padStart(2, "0")}:00Z`,
  visitor_id: "v1",
  session_id: "s1",
  is_new_visitor: true,
  path: "/",
  publication_id: `pdf-${n}`,
  publication_title: `PDF ${n}`,
  device_type: "mobile",
  source_group: "WhatsApp",
  metadata: { action: "open_pdf" },
  ...o,
});
const win = { start: "2026-10-08T00:00:00Z", end: "2026-10-09T00:00:00Z" };

describe("Counted PDF attempted opens wired into canonical reports", () => {
  it("keeps daily and combined canonical headline, publication and since-last totals reconciled", () => {
    const context = [
      ev({ event_id: "before-midnight", event_name: "download", occurred_at: "2026-10-08T23:59:59Z", metadata: { action_id: "boundary" }, publication_id: "p" }),
      ev({ event_id: "after-midnight", event_name: "download_served", occurred_at: "2026-10-09T00:00:01Z", metadata: { action_id: "boundary" }, publication_id: "p" }),
      ev({ event_id: "qualifying-evidence", event_name: "publication_click", occurred_at: "2026-10-09T00:00:02Z", metadata: { action: "read_now" }, publication_id: "p" }),
    ];
    const first = attributePdfAccessRows(context.slice(0, 1), context);
    const second = attributePdfAccessRows(context.slice(1), context);
    const combined = attributePdfAccessRows(context, context);
    expect(buildAnalyticsReport(first, new Set()).metrics.countedPdfOpens).toBe(1);
    expect(buildAnalyticsReport(second, new Set()).metrics.countedPdfOpens).toBe(0);
    expect(buildAnalyticsReport(combined, new Set()).metrics.countedPdfOpens).toBe(1);
    expect(buildAnalyticsReport(second, new Set()).publicationActivity.publications.reduce((sum, p) => sum + p.deliberateOpens + p.historicalDownloads + p.historicalRedirects, 0)).toBe(0);
    expect(summarizeCanonical(second).countedPdfOpens).toBe(0);
    // The historical/raw redirect remains available, even when not a new action.
    expect(buildAnalyticsReport(second, new Set()).metrics.downloadsServed).toBe(1);
  });
  it("reports requests, redirects and automatic loads as separate stages without changing the headline", () => {
    n = 0;
    const rows = [
      ev({ publication_id: "p", metadata: { action: "open_pdf", action_id: "c1" } }),
      ev({ event_name: "pdf_route_result", publication_id: "p", metadata: { action_id: "c1", http_status: 302 } }),
      ev({ event_name: "pdf_open", publication_id: "p", metadata: null }),
      ev({ event_name: "download", publication_id: "p", metadata: { action_id: "d1" } }),
      ev({ event_name: "download_served", publication_id: "p", metadata: { action_id: "d1" } }),
    ];
    const r = buildAnalyticsReport(rows, new Set(), win);
    expect(r.pdfAccess.stages.totals).toMatchObject({
      openRequests: 1, downloadRequests: 1, openRedirects: 1, downloadRedirects: 1,
      requestsWithRedirect: 2, requestsWithoutRedirect: 0, redirectsWithoutRequest: 0, viewerLoads: 1,
    });
    expect(r.pdfAccess.stages.byDevice.map((d) => d.key)).toEqual(["mobile"]);
    expect(r.pdfAccess.stages.bySource.map((d) => d.label)).toEqual(["WhatsApp"]);
    // Two deliberate actions, exactly as before: the stages add nothing to the headline.
    expect(r.metrics.countedPdfOpens).toBe(2);
  });
  it("keeps a click, viewer load, paired request/redirect and route outcome separate", () => {
    n = 0;
    const rows = [
      ev({ publication_id: "p" }),
      ev({ event_name: "pdf_open", publication_id: "p", metadata: null }),
      ev({ event_name: "download", publication_id: "p", metadata: { action_id: "d1" } }),
      ev({ event_name: "download_served", publication_id: "p", metadata: { action_id: "d1" } }),
      ev({ event_name: "pdf_route_result", publication_id: "p", metadata: { action_id: "c1", http_status: 302 } }),
    ];
    const r = buildAnalyticsReport(rows, new Set(), win);
    expect(r.metrics.countedPdfOpens).toBe(2);
    expect(r.metrics.openPdfClicks).toBe(1);
    expect(r.metrics.uniquePdfsOpened).toBe(1);
    expect(r.metrics.pdfOpens).toBe(1);
    expect(r.metrics.downloads).toBe(1);
    expect(r.metrics.downloadsServed).toBe(1);
    expect(r.metrics.pdfRedirectsIssued).toBe(1);
    expect(r.metrics.usedTorah).toBe(1);
    expect(r.details.downloadsServed[0]?.reason).toContain("not confirmed download");
  });

  it("counts every action across sessions and retains raw audit", () => {
    n = 0;
    const rows = [
      ...[0, 1, 2, 3].map(() => ev({ session_id: "s1" })),
      ...[0, 1, 2].map(() => ev({ session_id: "s2" })),
    ];
    const r = buildAnalyticsReport(rows, new Set(), win);
    expect(r.metrics.countedPdfOpens).toBe(7);
    expect(r.metrics.pdfAccessRaw).toBe(7);
    expect(r.metrics.openPdfClicks).toBe(7); // raw human click panel unchanged
    expect(r.details.countedPdfOpens).toHaveLength(7);
    // Overview, trend, funnel and journeys all agree with the headline.
    expect(r.overview.headline.countedPdfOpens).toBe(7);
    expect(r.overview.trend.reduce((a, t) => a + t.pdfOpens, 0)).toBe(7);
    expect(r.overview.journeys.reduce((a, j) => a + j.pdfOpens, 0)).toBe(7);
    expect(r.overview.funnels[0]!.stages.at(-1)!.label).toBe("Counted PDF open");
    expect(r.pdfAccess.byPublication.reduce((a, p) => a + p.opens, 0)).toBe(7);
    expect(r.pdfAccess.bySource).toEqual([{ label: "WhatsApp", opens: 7 }]);
  });

  it("counts different visitors independently and keeps since-last in sync", () => {
    n = 0;
    const rows = [ev({ visitor_id: "a", session_id: "sa" }), ev({ visitor_id: "b", session_id: "sb" })];
    expect(buildAnalyticsReport(rows, new Set(), win).metrics.countedPdfOpens).toBe(2);
    const since = summarizeCanonical(rows);
    expect(since.countedPdfOpens).toBe(2);
    expect(since.countedPdfOpenVisitors).toBe(2);
    expect(since.pdfOpenRate).toBe(1);
  });

  it("never counts PDF viewer loads (automatic); pairs download + served once; dedups retries", () => {
    n = 0;
    const dl = ev({ event_name: "download", metadata: { action_id: "a1" }, publication_id: "p" });
    const rows = [
      ev({ event_name: "pdf_open", metadata: null, publication_id: "p" }),
      dl,
      { ...dl }, // transport retry, same event_id
      ev({ event_name: "download_served", metadata: { action_id: "a1" }, publication_id: "p" }),
    ];
    const r = buildAnalyticsReport(rows, new Set(), win);
    expect(r.metrics.countedPdfOpens).toBe(1);
    expect(r.pdfAccess.automaticPreviews).toBe(1);
    expect(r.metrics.downloads).toBe(1); // historical audit retained
  });

  it("excludes internal sessions from human-qualified headline while retaining raw events", () => {
    n = 0;
    const rows = [ev(), ev({ session_id: "int", visitor_id: "iv", is_internal: true })];
    const r = buildAnalyticsReport(rows, new Set(), win);
    expect(r.metrics.countedPdfOpens).toBe(1);
    expect(r.metrics.pdfAccessExcludedNonHuman).toBe(1);
  });

  it("selected-period comparison uses counted attempted opens, and observations cite them", () => {
    n = 0;
    const cur = buildAnalyticsReport([ev(), ev()], new Set(), win);
    const prev = buildAnalyticsReport([ev()], new Set(), win);
    expect(cur.metrics.countedPdfOpens - prev.metrics.countedPdfOpens).toBe(1);
    const notes = buildObservations({
      people: 1, usedTorah: 1, pdfOpens: 0, countedPdfOpens: cur.metrics.countedPdfOpens, signups: 0, returningReaders: 0,
      topPublication: null, topSourcePdfOpens: cur.pdfAccess.bySource[0]!, searchesWithoutContent: 0, searchesTotal: 0, suspectedSessions: 0,
    });
    expect(notes[0]).toBe("WhatsApp produced 2 of 2 counted PDF attempted opens.");
  });
});
