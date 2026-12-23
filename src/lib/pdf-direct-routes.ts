/**
 * Pure summary of the daily counts of PDF and download links requested without
 * validated click tracking. These are requests, not people: nothing here is a
 * visitor, a session, a deliberate click, a finished download or a reading.
 */
export const UNKNOWN_PUBLICATION_ID = "00000000-0000-0000-0000-000000000000";
export const UNKNOWN_PUBLICATION_LABEL = "Unknown or removed publication";

export type DirectRouteRow = {
  day: string;
  publication_id: string;
  route: string;
  outcome: string;
  request_class: string;
  requests: number;
};
export type DirectRouteCatalogEntry = { id: string; title?: string | null; parsha_key?: string | null; jewish_year?: number | null };

export type DirectRouteSummary = {
  totalRequests: number;
  openLinksIssued: number;
  downloadLinksIssued: number;
  notFound: number;
  failed: number;
  unverifiedLinks: number;
  byDay: { label: string; count: number }[];
  publications: { publicationId: string; title: string; parsha: string | null; year: number | null; openLinksIssued: number; downloadLinksIssued: number; notFound: number; failed: number; total: number }[];
};

export function summarizeDirectRoutes(rows: readonly DirectRouteRow[], catalog: readonly DirectRouteCatalogEntry[]): DirectRouteSummary {
  const byId = new Map(catalog.map((entry) => [entry.id.toLowerCase(), entry]));
  const summary: DirectRouteSummary = { totalRequests: 0, openLinksIssued: 0, downloadLinksIssued: 0, notFound: 0, failed: 0, unverifiedLinks: 0, byDay: [], publications: [] };
  const days = new Map<string, number>();
  const pubs = new Map<string, DirectRouteSummary["publications"][number]>();
  for (const row of rows) {
    const n = Number.isFinite(row.requests) && row.requests > 0 ? Math.trunc(row.requests) : 0;
    if (!n) continue;
    const id = row.publication_id.toLowerCase();
    const entry = id === UNKNOWN_PUBLICATION_ID ? undefined : byId.get(id);
    const key = entry ? id : UNKNOWN_PUBLICATION_ID;
    const pub = pubs.get(key) ?? {
      publicationId: key, title: entry?.title?.trim() || UNKNOWN_PUBLICATION_LABEL,
      parsha: entry?.parsha_key ?? null, year: entry?.jewish_year ?? null,
      openLinksIssued: 0, downloadLinksIssued: 0, notFound: 0, failed: 0, total: 0,
    };
    summary.totalRequests += n; pub.total += n;
    if (row.request_class === "unverified_link") summary.unverifiedLinks += n;
    if (row.outcome === "redirect_issued") {
      if (row.route === "download") { summary.downloadLinksIssued += n; pub.downloadLinksIssued += n; }
      else { summary.openLinksIssued += n; pub.openLinksIssued += n; }
    } else if (row.outcome === "not_found") { summary.notFound += n; pub.notFound += n; }
    else { summary.failed += n; pub.failed += n; }
    pubs.set(key, pub);
    days.set(row.day, (days.get(row.day) ?? 0) + n);
  }
  summary.byDay = [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([label, count]) => ({ label, count }));
  summary.publications = [...pubs.values()].sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
  return summary;
}
