import { describe, expect, it } from "vitest";
import { reconcilePdfRoutes, attributePdfAccessRows, pdfAccessActions, pdfOpenRate, summarizePdfAccess, type PdfAccessRow } from "./pdf-access";

let n = 0;
const at = (m: number) => new Date(Date.UTC(2026, 9, 8, 12, m)).toISOString();
const click = (o: Partial<PdfAccessRow> = {}): PdfAccessRow => ({
  event_name: "publication_click",
  event_id: `e${n++}`,
  occurred_at: at(n),
  visitor_id: "v1",
  session_id: "s1",
  publication_id: "pdf-a",
  publication_title: "A",
  metadata: { action: "open_pdf" },
  ...o,
});
const kept = (...ids: string[]) => new Set(ids);

describe("counted PDF opens", () => {
  const periodCount = (context: PdfAccessRow[], start: string, end: string) => {
    const rows = context.filter(r => Date.parse(r.occurred_at) >= Date.parse(start) && Date.parse(r.occurred_at) < Date.parse(end));
    return summarizePdfAccess(attributePdfAccessRows(rows, context), kept("s1", "s2")).counted;
  };

  it.each([
    ["midnight Eastern", "2026-12-03T23:59:59-05:00", "2026-12-04T00:00:00-05:00", "2026-12-04T00:00:01-05:00"],
    ["Sunday weekly boundary", "2026-12-05T23:59:59-05:00", "2026-12-06T00:00:00-05:00", "2026-12-06T00:00:01-05:00"],
    ["monthly boundary", "2026-11-30T23:59:59-05:00", "2026-12-01T00:00:00-05:00", "2026-12-01T00:00:01-05:00"],
    ["DST spring gap", "2026-03-08T01:59:59-05:00", "2026-03-08T03:00:00-04:00", "2026-03-08T03:00:01-04:00"],
    ["DST repeated hour", "2026-11-01T01:59:59-04:00", "2026-11-01T01:00:00-05:00", "2026-11-01T01:00:01-05:00"],
  ])("assigns one action to one instant across %s", (_label, before, boundary, after) => {
    const rows = [
      click({ event_name: "download", event_id: "client", occurred_at: before, metadata: { action_id: "one" } }),
      click({ event_name: "download_served", event_id: "server", occurred_at: after, metadata: { action_id: "one" } }),
    ];
    const start = new Date(Date.parse(before) - 1000).toISOString();
    const end = new Date(Date.parse(after) + 1000).toISOString();
    expect(periodCount(rows, start, boundary)).toBe(1);
    expect(periodCount(rows, boundary, end)).toBe(0);
    expect(periodCount(rows, start, end)).toBe(1);
    expect(rows[0]?.pdfAccessAttribution).toBeUndefined();
  });

  it("keeps delayed redirects and retries in the original period without losing repeated legitimate clicks", () => {
    const rows = [
      click({ event_name: "download", event_id: "first", occurred_at: "2026-10-01T23:59:59Z", metadata: { action_id: "a" } }),
      click({ event_name: "download", event_id: "retry", occurred_at: "2026-10-02T00:00:01Z", metadata: { action_id: "a" } }),
      click({ event_name: "download", event_id: "legitimate", occurred_at: "2026-10-02T00:00:02Z", metadata: { action_id: "b" } }),
      click({ event_name: "download_served", session_id: "s2", occurred_at: "2026-11-15T12:00:00Z", metadata: { action_id: "a" } }),
    ];
    expect(periodCount(rows, "2026-10-01T00:00:00Z", "2026-10-02T00:00:00Z")).toBe(1);
    expect(periodCount(rows, "2026-10-02T00:00:00Z", "2026-12-01T00:00:00Z")).toBe(1);
    expect(periodCount(rows, "2026-10-01T00:00:00Z", "2026-12-01T00:00:00Z")).toBe(2);
  });

  it("matches the existing view's earliest evidence date even when the server precedes the client", () => {
    const rows = [
      click({ event_name: "download_served", event_id: "server-first", occurred_at: "2026-12-03T23:59:59Z", metadata: { action_id: "a" } }),
      click({ event_name: "download", event_id: "client-later", occurred_at: "2026-12-04T00:00:01Z", metadata: { action_id: "a" } }),
    ];
    expect(periodCount(rows, "2026-12-03T00:00:00Z", "2026-12-04T00:00:00Z")).toBe(1);
    expect(periodCount(rows, "2026-12-04T00:00:00Z", "2026-12-05T00:00:00Z")).toBe(0);
  });

  it("keeps ambiguous historical redirects audit-only on both sides of midnight", () => {
    const rows = [
      click({ event_name: "download", event_id: "old-1", occurred_at: "2026-12-03T23:59:58Z", metadata: {} }),
      click({ event_name: "download", event_id: "old-2", occurred_at: "2026-12-03T23:59:59Z", metadata: {} }),
      click({ event_name: "download_served", event_id: "ambiguous", occurred_at: "2026-12-04T00:00:01Z", metadata: { action_id: "uncertain" } }),
    ];
    expect(periodCount(rows, "2026-12-03T00:00:00Z", "2026-12-04T00:00:00Z")).toBe(2);
    expect(periodCount(rows, "2026-12-04T00:00:00Z", "2026-12-05T00:00:00Z")).toBe(0);
    const projected = attributePdfAccessRows([rows[2]], rows);
    expect(summarizePdfAccess(projected, kept("s1")).possibleLegacyOverlapRedirects).toBe(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.metadata).toEqual({});
  });

  it("reconciles daily, weekly, monthly and custom windows on identical qualifying evidence", () => {
    const rows: PdfAccessRow[] = Array.from({ length: 90 }, (_, day) => {
      const at = new Date(Date.UTC(2026, 8, 1 + day, 23, 59, 59)).toISOString();
      return click({ event_id: `day-${day}`, event_name: "download", occurred_at: at, metadata: { action_id: `day-${day}` } });
    });
    const context = rows.flatMap((r, i) => [r, { ...r, event_name: "download_served", event_id: `served-${i}`, occurred_at: new Date(Date.parse(r.occurred_at) + 2000).toISOString() }]);
    const countChunks = (days: number) => {
      let count = 0;
      for (let d = 0; d < 90; d += days) count += periodCount(context, new Date(Date.UTC(2026, 8, 1 + d)).toISOString(), new Date(Date.UTC(2026, 8, 1 + Math.min(d + days, 90))).toISOString());
      return count;
    };
    expect(countChunks(1)).toBe(90);
    expect(countChunks(7)).toBe(90);
    expect(countChunks(30)).toBe(90);
    expect(countChunks(90)).toBe(90);
    const months = ["2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z", "2026-11-30T00:00:00Z"];
    expect(months.slice(0, -1).reduce((total, start, i) => total + periodCount(context, start, months[i + 1]), 0)).toBe(90);
    const custom = ["2026-09-01T00:00:00Z", "2026-09-17T08:43:21Z", "2026-10-22T17:12:00Z", "2026-11-30T00:00:00Z"];
    expect(custom.slice(0, -1).reduce((total, start, i) => total + periodCount(context, start, custom[i + 1]), 0)).toBe(90);
  });
  it("counts tagged clicks but never automatic pdf_open previews or untagged clicks", () => {
    const s = summarizePdfAccess(
      [click(), click({ event_name: "pdf_open", metadata: null }), click({ metadata: {} })],
      kept("s1"),
    );
    expect(s.counted).toBe(1);
    expect(s.automaticPreviews).toBe(1);
  });

  it("pairs legacy download + download_served by action_id and counts unmatched served once", () => {
    const rows = [
      click({ event_name: "download", metadata: { action_id: "a1" } }),
      click({ event_name: "download_served", metadata: { action_id: "a1" } }),
      click({ event_name: "download_served", metadata: { action_id: "a2" } }),
      click({ event_name: "download_served", metadata: {} }),
    ];
    const actions = pdfAccessActions(rows);
    expect(actions.map((a) => a.kind)).toEqual(["download", "download_served"]);
    expect(summarizePdfAccess(rows, kept("s1")).counted).toBe(2);
  });

  it("withholds possible historical overlaps without inventing action IDs", () => {
    const t = "2026-11-22T12:00:00.000Z";
    const rows = [
      click({ event_name: "download", occurred_at: t, metadata: null }),
      click({ event_name: "download", occurred_at: "2026-11-22T12:00:01.000Z", metadata: {} }),
      click({ event_name: "download_served", occurred_at: "2026-11-22T12:00:02.000Z", metadata: { action_id: "old1" } }),
      click({ event_name: "download_served", occurred_at: "2026-11-22T12:00:03.000Z", metadata: { action_id: "old2" } }),
      click({ event_name: "download_served", occurred_at: "2026-11-22T12:00:20.000Z", metadata: { action_id: "separate" } }),
      click({ event_name: "download_served", occurred_at: "2026-11-22T12:00:02.000Z", publication_id: "other", metadata: { action_id: "other" } }),
    ];
    const summary = summarizePdfAccess(rows, kept("s1"));
    expect(summary.counted).toBe(4);
    expect(summary.possibleLegacyOverlapRedirects).toBe(2);
    expect(summary.legacyDownloadRequestsWithoutActionId).toBe(2);
    expect(summary.byKind.download_served).toBe(2);
  });

  it("does not suppress an independent explicitly tagged action near legacy clicks", () => {
    const rows = [
      click({ event_name: "download", occurred_at: "2026-11-22T12:00:00Z", metadata: {} }),
      click({ event_name: "download", occurred_at: "2026-11-22T12:00:01Z", metadata: { action_id: "new" } }),
      click({ event_name: "download_served", occurred_at: "2026-11-22T12:00:02Z", metadata: { action_id: "new" } }),
    ];
    const summary = summarizePdfAccess(rows, kept("s1"));
    expect(summary.counted).toBe(2);
    expect(summary.possibleLegacyOverlapRedirects).toBe(0);
  });

  it("collapses duplicate event IDs but keeps repeat deliberate clicks distinct", () => {
    const first = click({ event_id: "same" });
    const s = summarizePdfAccess([first, { ...first }, click(), click()], kept("s1"));
    expect(s.counted).toBe(3);
    expect(s.uniquePublications).toBe(1);
  });

  it("counts all eight actions by one visitor across sessions and PDFs", () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      click({ session_id: i < 4 ? "s1" : "s2", publication_id: i < 3 ? "pdf-a" : "pdf-b", occurred_at: at(i) }),
    );
    const s = summarizePdfAccess(rows.reverse(), kept("s1", "s2"));
    expect(s.counted).toBe(8);
    expect(s.rawActions).toBe(8);
    expect(s.byPublication.find((p) => p.publicationId === "pdf-a")?.opens).toBe(3);
    expect(s.byPublication.find((p) => p.publicationId === "pdf-b")?.opens).toBe(5);
    expect(s.byPublication.reduce((x, p) => x + p.opens, 0)).toBe(s.counted);
  });

  it("does not impose a cap even after 1,500 repeated actions", () => {
    const rows = Array.from({ length: 1500 }, (_, i) =>
      click({ occurred_at: new Date(Date.UTC(2026, 9, 8, 12, 0, 0, i)).toISOString() }),
    );
    const s = summarizePdfAccess(rows, kept("s1"));
    expect(s.counted).toBe(1500);
    expect(s.visitors).toBe(1);
    expect(s.byPublication[0]?.opens).toBe(1500);
  });

  it("does not merge two visitor IDs that share an IP or location", () => {
    const rows = [
      ...Array.from({ length: 5 }, () => click({ visitor_id: "v1", metadata: { action: "open_pdf", ip: "1.1.1.1" } })),
      ...Array.from({ length: 5 }, () => click({ visitor_id: "v2", session_id: "s2", metadata: { action: "open_pdf", ip: "1.1.1.1" } })),
    ];
    const s = summarizePdfAccess(rows, kept("s1", "s2"));
    expect(s.counted).toBe(10);
    expect(s.visitors).toBe(2);
  });

  it("applies the human filter without capping actions, and audits unidentified visitors", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => click({ session_id: "bot" })),
      ...Array.from({ length: 5 }, () => click()),
      click({ visitor_id: null }),
    ];
    const s = summarizePdfAccess(rows, kept("s1"));
    expect(s.counted).toBe(5);
    expect(s.excludedNonHuman).toBe(4);
    expect(s.excludedNoVisitorId).toBe(1);
    expect(s.rawActions).toBe(10);
  });

  it("counts every action in independent period windows", () => {
    const rows = Array.from({ length: 7 }, (_, i) => click({ occurred_at: i < 3 ? at(i) : at(100 + i) }));
    const inWindow = (s: string, e: string) => rows.filter((r) => r.occurred_at >= s && r.occurred_at < e);
    const prior = summarizePdfAccess(inWindow(at(0), at(50)), kept("s1"));
    const current = summarizePdfAccess(inWindow(at(50), at(200)), kept("s1"));
    expect(prior.counted).toBe(3);
    expect(current.counted).toBe(4);
  });

  it("keeps missing publication ids out of rankings but in the total", () => {
    const s = summarizePdfAccess([click({ publication_id: null }), click()], kept("s1"));
    expect(s.counted).toBe(2);
    expect(s.countedMissingPublicationId).toBe(1);
    expect(s.uniquePublications).toBe(1);
  });

  it("computes PDF-open rate from sessions", () => {
    expect(pdfOpenRate(2, 8)).toBe(0.25);
    expect(pdfOpenRate(0, 0)).toBe(0);
  });
});

it("pairs redirects once by action and PDF, excluding failures and previews", () => {
  const c = click({ metadata: { action: "open_pdf", action_id: "a" } });
  const r = click({ event_name: "pdf_route_result", metadata: { http_status: 302, action_id: "a" } });
  const rows = [c, click(), r, r, { ...r, publication_id: "other" },
    { ...r, metadata: { http_status: 404 } }, { ...r, event_name: "pdf_open" }];
  const counted = summarizePdfAccess(rows, new Set(["s1"])).countedActions;
  expect(reconcilePdfRoutes(rows, counted)).toEqual({
    matched: 1, clickOnly: 0, redirectOnly: 1, unkeyedClicks: 1, unkeyedRedirects: 0,
  });
});
