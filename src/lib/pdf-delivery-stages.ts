// Pure helper: PDF activity split into the stages the website can actually
// observe, per publication, device, new/returning reader and source.
//
// The stages are different facts and are never added together:
//   1. Explicit request   - a reader pressed Open PDF or Download PDF.
//   2. Redirect issued    - the server checked the publication and sent the
//                           browser on to the file. Not a finished transfer.
//   3. Automatic load     - the on-page viewer frame finished loading without
//                           a click (larger screens only).
//   4. Observable delivery- a My Shabbos Table print copy was assembled in the
//                           browser, which requires every file to have arrived.
//   5. Save/print presses - TFTT's own Save PDF, Open (print copy), Print
//                           buttons and the iPhone save/print help. A press,
//                           never a confirmed save or print.
// A saved file, a native-viewer download and printing are not observable.
//
// One action ID is shared by the browser record and the server record, so a
// request and its redirect are one action seen twice, not two actions.

export type StageRow = {
  event_name: string | null;
  event_id?: string | null;
  session_id: string | null;
  visitor_id: string | null;
  publication_id?: string | null;
  publication_title?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type StageSession = { id: string; device: string; source: string; visitorId: string | null };

export type StageCounts = {
  /** Open PDF presses (button, cover or shortcut). */
  openRequests: number;
  /** Download PDF presses (only offered on a publication's own page). */
  downloadRequests: number;
  /** Server redirects issued for Open PDF. */
  openRedirects: number;
  /** Server redirects issued for Download PDF. */
  downloadRedirects: number;
  /** Explicit requests whose action ID also has a recorded redirect. */
  requestsWithRedirect: number;
  /** Open PDF presses whose action ID also has a recorded redirect (Open PDF only). */
  openRequestsWithRedirect: number;
  /** Explicit requests with no recorded redirect for the same action ID. */
  requestsWithoutRedirect: number;
  /** Redirects with no recorded request for the same action ID. Never added to requests. */
  redirectsWithoutRequest: number;
  /** On-page viewer frame loads. Automatic, not a click. */
  viewerLoads: number;
  /** Recorded 404/500 outcomes on the open and download routes. */
  routeFailures: number;
  /** My Shabbos Table print copies assembled in the browser (all files arrived). */
  printCopiesReady: number;
  /** Presses of Save PDF on an assembled print copy. The save itself is not observable. */
  printCopySavePresses: number;
  /** Presses of Open on an assembled print copy (the reader prints from the viewer). */
  printCopyOpens: number;
  /** Presses of TFTT's own Print buttons (My Shabbos Table review bar, Hidden Gems). Printing itself is not observable. */
  printClicks: number;
  /** Openings of the "Saving or printing on iPhone or iPad?" help under Download PDF. */
  saveHelpOpens: number;
  /** Visits with at least one of the above. */
  visits: number;
  /** Distinct readers with at least one of the above. */
  visitors: number;
};

export type StageGroup = StageCounts & { key: string; label: string };

export type PdfDeliveryStages = {
  totals: StageCounts;
  byPublication: StageGroup[];
  byDevice: StageGroup[];
  byVisitorType: StageGroup[];
  bySource: StageGroup[];
  /** Explicit requests or redirects whose record names no publication. */
  missingPublicationId: number;
};

type Stage = "openRequests" | "downloadRequests" | "openRedirects" | "downloadRedirects" | "viewerLoads" | "routeFailures" | "printCopiesReady" | "printCopySavePresses" | "printCopyOpens" | "printClicks" | "saveHelpOpens";
type Fact = { stage: Stage; actionId: string; sessionId: string; visitorId: string; publicationId: string; title: string };

const DEVICE_ORDER = ["mobile", "tablet", "desktop"];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function emptyCounts(): StageCounts {
  return {
    openRequests: 0, downloadRequests: 0, openRedirects: 0, downloadRedirects: 0,
    requestsWithRedirect: 0, openRequestsWithRedirect: 0, requestsWithoutRedirect: 0, redirectsWithoutRequest: 0,
    viewerLoads: 0, routeFailures: 0, printCopiesReady: 0, printCopySavePresses: 0,
    printCopyOpens: 0, printClicks: 0, saveHelpOpens: 0, visits: 0, visitors: 0,
  };
}

/** Which stage a record belongs to and the key that makes a repeat delivery count once. */
function classify(row: StageRow): { stage: Stage; dedupe: string; actionId: string } | null {
  const meta = row.metadata ?? {};
  const actionId = text(meta["action_id"]);
  const eventId = text(row.event_id);
  const fallback = eventId || `${text(row.session_id)}|${text(row.publication_id)}|${row.event_name ?? ""}`;
  switch (row.event_name) {
    case "publication_click":
      return text(meta["action"]) === "open_pdf" ? { stage: "openRequests", dedupe: actionId || fallback, actionId } : null;
    case "download":
      return { stage: "downloadRequests", dedupe: actionId || fallback, actionId };
    case "download_served":
      return { stage: "downloadRedirects", dedupe: actionId || fallback, actionId };
    case "download_route_failed":
      return { stage: "routeFailures", dedupe: `download:${actionId || fallback}`, actionId };
    case "pdf_route_result": {
      const status = Number(meta["http_status"]);
      if (status === 302 || meta["outcome"] === "redirect_issued") return { stage: "openRedirects", dedupe: actionId || fallback, actionId };
      if (status === 404 || status === 500 || meta["outcome"] === "route_failed") return { stage: "routeFailures", dedupe: `open:${actionId || fallback}`, actionId };
      return null;
    }
    case "pdf_open":
      return { stage: "viewerLoads", dedupe: fallback, actionId: "" };
    case "my_table_pdf": {
      const action = text(meta["action"]);
      const attempt = text(meta["attempt_id"]) || fallback;
      if (action === "ready") return { stage: "printCopiesReady", dedupe: attempt, actionId: "" };
      if (action === "save") return { stage: "printCopySavePresses", dedupe: attempt, actionId: "" };
      if (action === "open") return { stage: "printCopyOpens", dedupe: attempt, actionId: "" };
      return null;
    }
    case "print_click":
      return { stage: "printClicks", dedupe: fallback, actionId: "" };
    case "pdf_options_click":
      return text(meta["action"]) === "save_print_help" ? { stage: "saveHelpOpens", dedupe: fallback, actionId: "" } : null;
    default:
      return null;
  }
}

/**
 * `rows` must already be limited to the visits the report keeps (owner, test,
 * automated and uncertain visits removed). Rows from a visit that is not in
 * `sessions` are ignored, so nothing here can widen that filter.
 */
export function summarizePdfDeliveryStages(
  sessions: readonly StageSession[],
  rows: readonly StageRow[],
  returningVisitors: ReadonlySet<string>,
): PdfDeliveryStages {
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const seen = new Set<string>();
  const facts: Fact[] = [];
  for (const row of rows) {
    const sessionId = text(row.session_id);
    const session = sessionById.get(sessionId);
    if (!session) continue;
    const kind = classify(row);
    if (!kind) continue;
    const key = `${kind.stage}:${kind.dedupe}`;
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({
      stage: kind.stage, actionId: kind.actionId, sessionId,
      visitorId: text(row.visitor_id) || text(session.visitorId),
      publicationId: text(row.publication_id), title: text(row.publication_title),
    });
  }

  const requestActions = new Set<string>();
  const redirectActions = new Set<string>();
  for (const fact of facts) {
    if (!fact.actionId) continue;
    if (fact.stage === "openRequests" || fact.stage === "downloadRequests") requestActions.add(fact.actionId);
    if (fact.stage === "openRedirects" || fact.stage === "downloadRedirects") redirectActions.add(fact.actionId);
  }

  type Bucket = { counts: StageCounts; label: string; sessions: Set<string>; visitors: Set<string> };
  const bucket = (map: Map<string, Bucket>, key: string, label: string): Bucket => {
    let entry = map.get(key);
    if (!entry) { entry = { counts: emptyCounts(), label, sessions: new Set(), visitors: new Set() }; map.set(key, entry); }
    return entry;
  };
  const apply = (entry: Bucket, fact: Fact) => {
    entry.counts[fact.stage] += 1;
    if (fact.stage === "openRequests" || fact.stage === "downloadRequests") {
      if (fact.actionId && redirectActions.has(fact.actionId)) {
        entry.counts.requestsWithRedirect += 1;
        if (fact.stage === "openRequests") entry.counts.openRequestsWithRedirect += 1;
      } else entry.counts.requestsWithoutRedirect += 1;
    } else if ((fact.stage === "openRedirects" || fact.stage === "downloadRedirects") && !(fact.actionId && requestActions.has(fact.actionId))) {
      entry.counts.redirectsWithoutRequest += 1;
    }
    entry.sessions.add(fact.sessionId);
    if (fact.visitorId) entry.visitors.add(fact.visitorId);
  };

  const total = bucket(new Map(), "all", "All");
  const publications = new Map<string, Bucket>();
  const devices = new Map<string, Bucket>();
  const visitorTypes = new Map<string, Bucket>();
  const sources = new Map<string, Bucket>();
  let missingPublicationId = 0;

  for (const fact of facts) {
    const session = sessionById.get(fact.sessionId)!;
    apply(total, fact);
    const isTableCopy = fact.stage === "printCopiesReady" || fact.stage === "printCopySavePresses" || fact.stage === "printCopyOpens";
    const noPublication = fact.stage === "viewerLoads" || fact.stage === "routeFailures" || fact.stage === "printClicks" || fact.stage === "saveHelpOpens";
    if (!isTableCopy) {
      // A combined print copy holds several publications and names none of them.
      if (fact.publicationId) {
        const entry = bucket(publications, fact.publicationId, fact.title || fact.publicationId);
        if (fact.title) entry.label = fact.title;
        apply(entry, fact);
      } else if (!noPublication) {
        missingPublicationId += 1;
      }
    }
    const device = text(session.device).toLowerCase() || "unknown";
    apply(bucket(devices, device, device), fact);
    const type = !fact.visitorId ? "unknown" : returningVisitors.has(fact.visitorId) ? "returning" : "new";
    apply(bucket(visitorTypes, type, type === "returning" ? "Returning readers" : type === "new" ? "New readers" : "Reader not identified"), fact);
    const source = text(session.source) || "Direct";
    apply(bucket(sources, source, source), fact);
  }

  const finish = (map: Map<string, Bucket>): StageGroup[] => [...map.entries()].map(([key, entry]) => ({
    key, label: entry.label, ...entry.counts, visits: entry.sessions.size, visitors: entry.visitors.size,
  }));
  const requests = (group: StageCounts) => group.openRequests + group.downloadRequests;
  const byActivity = (a: StageGroup, b: StageGroup) =>
    requests(b) - requests(a) || (b.openRedirects + b.downloadRedirects) - (a.openRedirects + a.downloadRedirects) || b.viewerLoads - a.viewerLoads || a.label.localeCompare(b.label);
  const deviceRank = (key: string) => { const index = DEVICE_ORDER.indexOf(key); return index === -1 ? DEVICE_ORDER.length : index; };
  const typeRank = (key: string) => ["new", "returning", "unknown"].indexOf(key);

  return {
    totals: { ...total.counts, visits: total.sessions.size, visitors: total.visitors.size },
    byPublication: finish(publications).sort(byActivity),
    byDevice: finish(devices).sort((a, b) => deviceRank(a.key) - deviceRank(b.key) || a.key.localeCompare(b.key)),
    byVisitorType: finish(visitorTypes).sort((a, b) => typeRank(a.key) - typeRank(b.key)),
    bySource: finish(sources).sort(byActivity),
    missingPublicationId,
  };
}

/** CSV of one breakdown, for the owner's own records. */
export function pdfDeliveryStagesCsv(groups: readonly StageGroup[], firstColumn: string, cell: (value: unknown) => string): string {
  const header = [firstColumn, "open_pdf_requests", "download_pdf_requests", "open_redirects_issued", "download_redirects_issued",
    "requests_with_recorded_redirect", "requests_without_recorded_redirect", "redirects_without_recorded_request",
    "viewer_loads_automatic", "route_failures", "print_copies_assembled", "print_copy_save_presses", "visits", "readers"];
  const lines = groups.map((g) => [g.label, g.openRequests, g.downloadRequests, g.openRedirects, g.downloadRedirects,
    g.requestsWithRedirect, g.requestsWithoutRedirect, g.redirectsWithoutRequest,
    g.viewerLoads, g.routeFailures, g.printCopiesReady, g.printCopySavePresses, g.visits, g.visitors].map(cell).join(","));
  return [header.join(","), ...lines].join("\n");
}
