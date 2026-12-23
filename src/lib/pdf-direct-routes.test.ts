import { describe, expect, it } from "vitest";
import { summarizeDirectRoutes, UNKNOWN_PUBLICATION_ID, UNKNOWN_PUBLICATION_LABEL } from "./pdf-direct-routes";
import { repairPublicationIdentity } from "./pdf-title-repair";

const A = "11111111-2222-3333-4444-555555555555";
const B = "99999999-2222-3333-4444-555555555555";
const catalog = [{ id: A, title: "Against All Odds", publication: "Torah Wellsprings", parsha_key: "Vayechi", jewish_year: 5787 }];
const base = { day: "2026-12-23", publication_id: A, route: "pdf", outcome: "redirect_issued", request_class: "direct", requests: 1 };

describe("direct PDF link summary", () => {
  it("joins titles by exact publication id and keeps open, download and failure counts apart", () => {
    const s = summarizeDirectRoutes([
      { ...base, requests: 3 },
      { ...base, route: "download", requests: 2, request_class: "unverified_link" },
      { ...base, day: "2026-12-22", outcome: "not_found", requests: 1 },
      { ...base, publication_id: B, requests: 4 },
      { ...base, publication_id: UNKNOWN_PUBLICATION_ID, outcome: "route_failed", requests: 1 },
      { ...base, requests: 0 },
    ], catalog);
    expect(s).toMatchObject({ totalRequests: 11, openLinksIssued: 7, downloadLinksIssued: 2, notFound: 1, failed: 1, unverifiedLinks: 2 });
    expect(s.byDay).toEqual([{ label: "2026-12-23", count: 10 }, { label: "2026-12-22", count: 1 }]);
    expect(s.publications.find((p) => p.publicationId === A)).toMatchObject({ title: "Against All Odds", parsha: "Vayechi", year: 5787, openLinksIssued: 3, downloadLinksIssued: 2, notFound: 1 });
    // An id with no catalogue row is never given a guessed title.
    expect(s.publications.find((p) => p.publicationId === UNKNOWN_PUBLICATION_ID)).toMatchObject({ title: UNKNOWN_PUBLICATION_LABEL, total: 5 });
  });
});

describe("report-time title repair", () => {
  it("fills missing titles only from an exact id match and leaves the input rows untouched", () => {
    const rows = [
      { event_name: "pdf_route_result", publication_id: A, publication_title: null, parsha: null },
      { event_name: "pdf_route_result", publication_id: A.toUpperCase(), publication_title: "  " },
      { event_name: "pdf_route_result", publication_id: B, publication_title: null },
      { event_name: "pdf_open", publication_id: A, publication_title: "Stored title", parsha: "Stored" },
      { event_name: "page_view", publication_id: null, publication_title: null },
    ];
    const snapshot = JSON.stringify(rows);
    const { rows: out, stats } = repairPublicationIdentity(rows, catalog);
    expect(stats).toEqual({ missingTitle: 3, recovered: 2, unmatched: 1 });
    expect(out[0]).toMatchObject({ publication_title: "Against All Odds", publication_series: "Torah Wellsprings", parsha: "Vayechi" });
    expect(out[1]).toMatchObject({ publication_title: "Against All Odds" });
    expect(out[2]).toBe(rows[2]);
    expect(out[3]).toBe(rows[3]);
    expect(out[4]).toBe(rows[4]);
    expect(out).toHaveLength(rows.length);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });
});
