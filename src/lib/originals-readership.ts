import { TFTT_ORIGINAL_EDITION_SERIES } from "@/lib/tftt-originals";

/**
 * Owner review of TFTT original readership (Sunday review; no auto-reorder).
 * Input: the report's existing human-qualified rows only (internal and
 * suspected automation already excluded). Events carry the PDF id plus
 * display titles, so series are matched by canonical title and known aliases;
 * this is reporting attribution only, never ownership.
 */
export type ReadershipRow = {
  event_name: string | null;
  visitor_id: string | null;
  session_id: string | null;
  occurred_at: string;
  publication_id: string | null;
  publication_title: string | null;
  publication_series?: string | null;
  parsha?: string | null;
};

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "");
const ALIASES: Record<string, string> = {
  theparshainpictures: "The Illustrated Parsha",
  parshainpictures: "The Illustrated Parsha",
  illustratedparsha: "The Illustrated Parsha",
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
const OPENS = new Set(["pdf_open", "download"]);
/** Below this many exposed visitors a click-through rate is not shown. */
export const MIN_EXPOSED_FOR_RATE = 20;

export function summarizeOriginalsReadership(rows: readonly ReadershipRow[], highConfidenceSessions?: ReadonlySet<string>) {
  let missingIds = 0;
  type Acc = { exposed: Set<string>; firstSeen: Map<string, string>; clickers: Set<string>; cohortClickers: Set<string>; highClickers: Set<string>; opens: Set<string>; editions: Set<string> };
  const acc = new Map<string, Acc>(TFTT_ORIGINAL_EDITION_SERIES.map((s) => [s.title, { exposed: new Set(), firstSeen: new Map(), clickers: new Set(), cohortClickers: new Set(), highClickers: new Set(), opens: new Set(), editions: new Set() }]));
  const seriesByVisitor = new Map<string, Set<string>>();
  const sorted = [...rows].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  for (const row of sorted) {
    const name = row.event_name ?? "";
    if (name !== "publication_impression" && !CLICKS.has(name)) continue;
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
    a.clickers.add(visitor);
    const seen = a.firstSeen.get(visitor);
    if (seen && seen <= row.occurred_at) a.cohortClickers.add(visitor);
    if (row.session_id && highConfidenceSessions?.has(row.session_id.trim())) a.highClickers.add(visitor);
    if (OPENS.has(name)) {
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
    uniquePdfOpens: a.opens.size,
    editionsSeen: a.editions.size,
  }));
  const openers = [...seriesByVisitor.values()];
  return {
    series,
    openingVisitors: openers.length,
    multiOriginalReaders: openers.filter((s) => s.size >= 2).length,
    excludedMissingIdentifiers: missingIds,
  };
}
