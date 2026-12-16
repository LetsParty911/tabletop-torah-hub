import { TFTT_ORIGINAL_EDITION_SERIES } from "@/lib/tftt-originals";
import { pdfAccessActions, type CountedPdfAccess, type PdfAccessRow } from "./pdf-access";

/**
 * Owner review of TFTT original readership (Sunday review; no auto-reorder).
 * Input: the report's existing human-qualified rows only (internal and
 * suspected automation already excluded). Events carry the PDF id plus
 * display titles, so series are matched by canonical title and known aliases;
 * this is reporting attribution only, never ownership.
 */
export type ReadershipRow = PdfAccessRow;

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "");
const ALIASES: Record<string, string> = {
  theparshainpictures: "The Illustrated Parsha",
  parshainpictures: "The Illustrated Parsha",
  parshachallenge: "Parsha Questions & Answers",
  parshaquestionsandanswers: "Parsha Questions & Answers",
  parshaqa: "Parsha Questions & Answers",
  chizkuniinsights: "Insights from the Chizkuni",
  parshapearls: "Parsha Pearls from the Ramban",
  parshapearlsontheramban: "Parsha Pearls from the Ramban",
  treasuresofthemedrash: "Treasures from the Medrash",
};
const BY_KEY = new Map<string, string>(TFTT_ORIGINAL_EDITION_SERIES.map((s) => [norm(s.title), s.title]));

export function readershipSeries(row: Pick<ReadershipRow, "publication_series" | "publication_title">): string | null {
  for (const raw of [row.publication_series, row.publication_title]) {
    if (!raw) continue;
    const k = norm(raw);
    const hit = BY_KEY.get(k) ?? ALIASES[k];
    if (hit) return hit;
    // Edition titles such as "The Illustrated Parsha — Vayeishev" start with the series name.
    for (const [key, title] of [...BY_KEY.entries(), ...Object.entries(ALIASES)]) if (k.startsWith(key)) return title;
  }
  return null;
}

const CLICKS = new Set(["publication_click", "pdf_open", "download"]);

/** Below this many exposed visitors a click-through rate is not shown. */
export const MIN_EXPOSED_FOR_RATE = 20;

export function summarizeOriginalsReadership(
  rows: readonly ReadershipRow[],
  highConfidenceSessions?: ReadonlySet<string>,
  canonicalActions: readonly CountedPdfAccess<ReadershipRow>[] = pdfAccessActions([...rows]),
) {
  // Reuse the report’s already-deduplicated, human-qualified PDF-access actions.
  // A route redirect does not prove that a PDF loaded or was read.
  const actionKinds = new Map(canonicalActions.map(a => [a.row, a.kind]));
  let missingIds = 0;
  type Acc = { exposed: Set<string>; firstSeen: Map<string, string>; clickers: Set<string>; cohortClickers: Set<string>; highClickers: Set<string>; opens: Set<string>; openRequests: number; viewerLoads: Set<string>; downloadRequests: number; historicalRedirects: number; editions: Set<string> };
  const acc = new Map<string, Acc>(TFTT_ORIGINAL_EDITION_SERIES.map((s) => [s.title, { exposed: new Set(), firstSeen: new Map(), clickers: new Set(), cohortClickers: new Set(), highClickers: new Set(), opens: new Set(), openRequests: 0, viewerLoads: new Set(), downloadRequests: 0, historicalRedirects: 0, editions: new Set() }]));
  const seriesByVisitor = new Map<string, Set<string>>();
  const sorted = [...rows].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  for (const row of sorted) {
    const name = row.event_name ?? "";
    const kind = actionKinds.get(row);
    // The same object may be supplied twice in a replay; consume it once.
    actionKinds.delete(row);
    if (name !== "publication_impression" && !CLICKS.has(name) && !kind) continue;
    const series = readershipSeries(row);
    if (!series) continue;
    const a = acc.get(series)!;
    const visitor = row.visitor_id?.trim();
    if (!visitor || !row.publication_id) { missingIds += 1; continue; }
    if (row.parsha) a.editions.add(row.parsha);
    if (name === "publication_impression") {
      a.exposed.add(visitor);
      if (!a.firstSeen.has(visitor)) a.firstSeen.set(visitor, row.occurred_at);
      continue;
    }
    if (CLICKS.has(name)) {
      a.clickers.add(visitor);
      const seen = a.firstSeen.get(visitor);
      if (seen && seen <= row.occurred_at) a.cohortClickers.add(visitor);
      if (row.session_id && highConfidenceSessions?.has(row.session_id.trim())) a.highClickers.add(visitor);
    }
    if (kind === "open_pdf_click") a.openRequests++;
    if (kind === "download") a.downloadRequests++;
    if (kind === "download_served") a.historicalRedirects++;
    if (name === "pdf_open") a.viewerLoads.add(row.event_id?.trim() || `${row.session_id}|${row.publication_id}|${row.occurred_at}`);
    if (kind || name === "pdf_open") {
      a.opens.add(`${visitor}|${row.publication_id}`);
      const set = seriesByVisitor.get(visitor) ?? new Set<string>();
      set.add(series);
      seriesByVisitor.set(visitor, set);
    }
  }
  const series = [...acc.entries()].map(([title, a]) => ({
    title,
    exposedVisitors: a.exposed.size,
    distinctClickers: a.clickers.size,
    exposedClickers: a.cohortClickers.size,
    highConfidenceClickers: a.highClickers.size,
    clickThrough: a.exposed.size >= MIN_EXPOSED_FOR_RATE ? a.cohortClickers.size / a.exposed.size : null,
    uniquePdfAccesses: a.opens.size,
    openRequests: a.openRequests,
    viewerLoads: a.viewerLoads.size,
    downloadRequests: a.downloadRequests,
    historicalRedirects: a.historicalRedirects,
    editionsSeen: a.editions.size,
  }));
  const openers = [...seriesByVisitor.values()];
  return {
    series,
    totals: {
      openRequests: series.reduce((n, s) => n + s.openRequests, 0),
      viewerLoads: series.reduce((n, s) => n + s.viewerLoads, 0),
      downloadRequests: series.reduce((n, s) => n + s.downloadRequests, 0),
      historicalRedirects: series.reduce((n, s) => n + s.historicalRedirects, 0),
    },
    openingVisitors: openers.length,
    multiOriginalReaders: openers.filter((s) => s.size >= 2).length,
    excludedMissingIdentifiers: missingIds,
  };
}
