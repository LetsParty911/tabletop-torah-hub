/**
 * Counted PDF opens — the single canonical PDF-access metric for admin reports.
 *
 * A "PDF-access action" is a deliberate reader request to open a PDF:
 *  - a tagged `publication_click` with metadata.action = "open_pdf" (current
 *    Open PDF button; an attempted open, not proof the file loaded or was read),
 *  - a historical user-initiated `download` action,
 *  - a `download_served` redirect ONLY when it carries an action_id that no
 *    `download` action in the same rows carries, unless it could overlap a
 *    historical click lacking an action ID. Uncertain historical redirects
 *    are audit-only; they are not asserted to be exact matches.
 *
 * Automatic embedded viewer previews (`pdf_open`) are NEVER counted here.
 *
 * Rules (applied in this order):
 *  1. Collapse retried deliveries (same event_id) and pair download +
 *     download_served by action_id so one action counts once.
 *  2. Keep only rows from sessions the shared human classifier kept.
 *  3. Drop rows without a visitor_id (kept in raw audit only).
 *  4. Count EVERY distinct deliberate action from a qualifying visitor,
 *     across all sessions and PDFs in the reporting window, without a cap.
 * Visitors are never merged by IP or location.
 */
export type PdfAccessRow = {
  event_name: string | null;
  event_id?: string | null;
  occurred_at: string;
  visitor_id: string | null;
  session_id: string | null;
  publication_id?: string | null;
  publication_title?: string | null;
  publication_series?: string | null;
  parsha?: string | null;
  source_group?: string | null;
  device_type?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Server-only report projection, never accepted from analytics metadata. */
  pdfAccessAttribution?: { key: string; kind: PdfAccessKind; counted: boolean; possibleLegacyOverlap: boolean };
};

export type PdfAccessKind = "open_pdf_click" | "download" | "download_served";

export type CountedPdfAccess<T extends PdfAccessRow = PdfAccessRow> = {
  key: string;
  kind: PdfAccessKind;
  row: T;
};

export type PdfAccessPublication = {
  publicationId: string;
  title: string;
  series: string | null;
  parsha: string | null;
  opens: number;
  uniqueVisitors: number;
  topSource: string | null;
  lastAt: string;
};

export type PdfAccessSummary<T extends PdfAccessRow = PdfAccessRow> = {
  /** Headline: human-qualified, identified, unlimited distinct actions. */
  counted: number;
  countedActions: CountedPdfAccess<T>[];
  /** All deduplicated access actions before any filter. */
  rawActions: number;
  excludedNonHuman: number;
  excludedNoVisitorId: number;
  visitors: number;
  sessionsWithAccess: Set<string>;
  uniquePublications: number;
  countedMissingPublicationId: number;
  byKind: Record<PdfAccessKind, number>;
  byPublication: PdfAccessPublication[];
  /** Automatic embedded viewer previews from kept sessions (separate, never in counted). */
  automaticPreviews: number;
  /** Human-qualified served IDs excluded from the headline as possible legacy duplicates. */
  possibleLegacyOverlapRedirects: number;
  /** Explicit historical download requests with no shared action ID. */
  legacyDownloadRequestsWithoutActionId: number;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function isTaggedOpenPdfClick(row: Pick<PdfAccessRow, "event_name" | "metadata">): boolean {
  return row.event_name === "publication_click" && str(row.metadata?.["action"]) === "open_pdf";
}

/**
 * Historical clicks before action-ID coverage can overlap server redirects.
 * Use matching visitor/session/publication and a narrow asymmetric time window
 * only to flag possible overlap, never to invent a shared action ID. Keep all
 * explicit clicks, but withhold ambiguous server-only rows from the headline.
 * This matches the administrator-only fsr_download_action_evidence view.
 */
export function possibleLegacyOverlapRedirectIds(rows: PdfAccessRow[]): Set<string> {
  const taggedDownloads = new Set<string>();
  const legacyByContext = new Map<string, number[]>();
  const context = (row: PdfAccessRow): string | null => {
    const keys = [str(row.visitor_id), str(row.session_id), str(row.publication_id)];
    return keys.every(Boolean) ? JSON.stringify(keys) : null;
  };
  for (const row of rows) {
    if (row.event_name !== "download") continue;
    const id = str(row.metadata?.["action_id"]);
    if (id) { taggedDownloads.add(id); continue; }
    const key = context(row);
    const time = Date.parse(row.occurred_at);
    if (!key || !Number.isFinite(time)) continue;
    const times = legacyByContext.get(key) ?? [];
    times.push(time);
    legacyByContext.set(key, times);
  }
  for (const times of legacyByContext.values()) times.sort((a, b) => a - b);
  const overlaps = new Set<string>();
  for (const row of rows) {
    if (row.event_name !== "download_served") continue;
    const id = str(row.metadata?.["action_id"]);
    const key = context(row);
    const time = Date.parse(row.occurred_at);
    if (!id || taggedDownloads.has(id) || !key || !Number.isFinite(time)) continue;
    const times = legacyByContext.get(key) ?? [];
    // The buckets are sorted once below, not scanned for every redirect.
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] < time - 10000) lo = mid + 1;
      else hi = mid;
    }
    if (lo < times.length && times[lo] <= time + 3000) overlaps.add(id);
  }
  return overlaps;
}

/** Resolve against global context BEFORE slicing any reporting window.
 * Shared IDs use the earliest recorded evidence instant (the existing DB view's
 * rule), with explicit requests taking precedence for kind. Legacy clicks keep
 * their own event identities; uncertain redirects never manufacture a match.
 * The raw rows and timestamps remain unchanged. */
export function attributePdfAccessRows<T extends PdfAccessRow>(rows: T[], context: PdfAccessRow[]): T[] {
  const ordered = [...context].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || str(a.event_id).localeCompare(str(b.event_id)));
  const overlaps = possibleLegacyOverlapRedirectIds(ordered);
  const first = new Map<string, PdfAccessRow>();
  const downloads = new Set<string>();
  const identity = (r: PdfAccessRow): string => str(r.metadata?.["action_id"]) || `legacy:${str(r.event_id) || `${r.session_id ?? ""}|${r.publication_id ?? ""}|${r.occurred_at}`}`;
  for (const row of ordered) {
    if (row.event_name !== "download" && row.event_name !== "download_served") continue;
    if (row.event_name === "download_served" && !str(row.metadata?.["action_id"])) continue;
    const key = identity(row);
    if (!first.has(key)) first.set(key, row);
    if (row.event_name === "download") downloads.add(key);
  }
  return rows.map(row => {
    if (row.event_name !== "download" && row.event_name !== "download_served") return row;
    const key = identity(row);
    const canonical = first.get(key);
    const ambiguous = overlaps.has(key) && !downloads.has(key);
    const same = canonical && Date.parse(row.occurred_at) === Date.parse(canonical.occurred_at) && str(row.event_id) === str(canonical.event_id);
    return { ...row, pdfAccessAttribution: {
      key: `action:${key}`,
      kind: downloads.has(key) ? "download" : "download_served",
      counted: Boolean(same && !ambiguous && (row.event_name === "download" || str(row.metadata?.["action_id"]))),
      possibleLegacyOverlap: ambiguous,
    } };
  });
}

/** Deduplicated PDF-access actions (all sessions, unfiltered), chronological. */
export function pdfAccessActions<T extends PdfAccessRow>(rows: T[]): CountedPdfAccess<T>[] {
  const downloadActionIds = new Set<string>();
  for (const row of rows) {
    const id = str(row.metadata?.["action_id"]);
    if (row.event_name === "download" && id) downloadActionIds.add(id);
  }
  const possibleOverlaps = possibleLegacyOverlapRedirectIds(rows);
  const seen = new Set<string>();
  const out: CountedPdfAccess<T>[] = [];
  for (const row of rows) {
    let kind: PdfAccessKind | null = null;
    let key = "";
    const eventId = str(row.event_id);
    const actionId = str(row.metadata?.["action_id"]);
    const fallback = `${row.session_id ?? ""}|${row.publication_id ?? ""}|${row.occurred_at}`;
    if (row.pdfAccessAttribution) {
      if (!row.pdfAccessAttribution.counted) continue;
      kind = row.pdfAccessAttribution.kind;
      key = row.pdfAccessAttribution.key;
    } else if (isTaggedOpenPdfClick(row)) {
      kind = "open_pdf_click";
      key = `click:${eventId || fallback}`;
    } else if (row.event_name === "download") {
      kind = "download";
      key = actionId ? `action:${actionId}` : `download:${eventId || fallback}`;
    } else if (row.event_name === "download_served") {
      // Only solidly-correlated, unpaired served redirects count.
      if (!actionId || downloadActionIds.has(actionId) || possibleOverlaps.has(actionId)) continue;
      kind = "download_served";
      key = `action:${actionId}`;
    }
    if (!kind || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, kind, row });
  }
  return out.sort((a, b) => a.row.occurred_at.localeCompare(b.row.occurred_at) || a.key.localeCompare(b.key));
}

export function summarizePdfAccess<T extends PdfAccessRow>(
  rows: T[],
  keptSessionIds: Set<string>,
): PdfAccessSummary<T> {
  const all = pdfAccessActions(rows);
  const isKept = (r: PdfAccessRow) => Boolean(r.session_id && keptSessionIds.has(r.session_id.trim()));
  const human = all.filter((a) => isKept(a.row));
  const identified = human.filter((a) => str(a.row.visitor_id));
  // Every independent reader action counts. Only retries of the same event
  // and paired download/redirect records have already been deduplicated.
  const counted = identified;
  const visitors = new Set(identified.map((action) => str(action.row.visitor_id)));

  const byKind: Record<PdfAccessKind, number> = { open_pdf_click: 0, download: 0, download_served: 0 };
  const pubs = new Map<string, { title: string; series: string | null; parsha: string | null; opens: number; visitors: Set<string>; sources: Map<string, number>; lastAt: string }>();
  const sessions = new Set<string>();
  let missing = 0;
  for (const a of counted) {
    byKind[a.kind] += 1;
    const sid = str(a.row.session_id);
    if (sid) sessions.add(sid);
    const id = str(a.row.publication_id);
    if (!id) {
      missing += 1;
      continue;
    }
    const p = pubs.get(id) ?? { title: str(a.row.publication_title) || id, series: null, parsha: null, opens: 0, visitors: new Set<string>(), sources: new Map<string, number>(), lastAt: a.row.occurred_at };
    if (str(a.row.publication_title)) p.title = str(a.row.publication_title);
    p.series = str(a.row.publication_series) || p.series;
    p.parsha = str(a.row.parsha) || p.parsha;
    p.opens += 1;
    p.visitors.add(str(a.row.visitor_id));
    const src = str(a.row.source_group) || "Direct";
    p.sources.set(src, (p.sources.get(src) ?? 0) + 1);
    if (a.row.occurred_at > p.lastAt) p.lastAt = a.row.occurred_at;
    pubs.set(id, p);
  }

  return {
    counted: counted.length,
    countedActions: counted,
    rawActions: all.length,
    excludedNonHuman: all.length - human.length,
    excludedNoVisitorId: human.length - identified.length,
    visitors: visitors.size,
    sessionsWithAccess: sessions,
    uniquePublications: pubs.size,
    countedMissingPublicationId: missing,
    byKind,
    byPublication: [...pubs.entries()]
      .map(([publicationId, p]) => ({
        publicationId,
        title: p.title,
        series: p.series,
        parsha: p.parsha,
        opens: p.opens,
        uniqueVisitors: p.visitors.size,
        topSource: [...p.sources.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null,
        lastAt: p.lastAt,
      }))
      .sort((x, y) => y.opens - x.opens || y.lastAt.localeCompare(x.lastAt)),
    automaticPreviews: rows.filter((r) => r.event_name === "pdf_open" && isKept(r)).length,
    possibleLegacyOverlapRedirects: new Set([
      ...possibleLegacyOverlapRedirectIds(rows.filter(isKept)),
      ...rows.filter(r => isKept(r) && r.pdfAccessAttribution?.possibleLegacyOverlap).map(r => str(r.metadata?.["action_id"])),
    ]).size,
    legacyDownloadRequestsWithoutActionId: counted.filter((a) => a.kind === "download" && !str(a.row.metadata?.["action_id"])).length,
  };
}

/** PDF-open rate: human sessions with ≥1 counted action ÷ human sessions. */
export function pdfOpenRate(sessionsWithAccess: number, humanSessions: number): number {
  return humanSessions > 0 ? sessionsWithAccess / humanSessions : 0;
}

/** Audit only. Never add a route response to the attempted-open count. */
export function reconcilePdfRoutes(rows: PdfAccessRow[], counted: CountedPdfAccess[]) {
  const key = (r: PdfAccessRow) => {
    const id = str(r.metadata?.["action_id"]);
    const pdf = str(r.publication_id);
    return id && pdf ? JSON.stringify([id, pdf]) : null;
  };
  const clicks = new Set<string>();
  const redirects = new Set<string>();
  let unkeyedClicks = 0, unkeyedRedirects = 0;
  for (const a of counted) {
    if (a.kind !== "open_pdf_click") continue;
    const k = key(a.row);
    if (k) clicks.add(k);
    else unkeyedClicks++;
  }
  for (const r of rows) {
    if (r.event_name !== "pdf_route_result" || r.metadata?.["http_status"] !== 302) continue;
    const k = key(r);
    if (k) redirects.add(k);
    else unkeyedRedirects++;
  }
  let matched = 0;
  for (const k of clicks) if (redirects.has(k)) matched++;
  return { matched, clickOnly: clicks.size - matched, redirectOnly: redirects.size - matched,
    unkeyedClicks, unkeyedRedirects };
}
