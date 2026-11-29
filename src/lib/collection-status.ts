import { formatTypeLabel } from "./format-labels";

/**
 * Pure helpers for the public weekly-collection status and PDF action links.
 * The collection counts as finished only when the admin progress meter reads
 * 100% AND the live (non-fallback) collection actually has published items.
 */
export function isCollectionComplete(
  fillStep: number | null | undefined,
  isFallback: boolean,
  publishedCount: number,
): boolean {
  return fillStep === 100 && !isFallback && publishedCount > 0;
}

/** Visitor-facing count line: never says "more coming" once complete. */
export function collectionCountLine(count: number, complete: boolean): string {
  const noun = count === 1 ? "Dvar Torah" : "Divrei Torah";
  return complete
    ? `All ${count} ${noun} are posted — this week's collection is complete.`
    : `${count} ${count === 1 ? "Dvar Torah is" : "Divrei Torah are"} already posted — more coming.`;
}

/** Existing server routes: inline viewer and attachment download. */
export function pdfActionHrefs(publicationId: string) {
  const id = encodeURIComponent(publicationId);
  return { open: `/view/${id}/pdf`, download: `/view/${id}/download` };
}

/** "Questions & Answers" content type always wins over brief-insight format labels. */
export function displayContentType(
  contentType: string | null | undefined,
  formatType: string | null | undefined,
  formatLabel: (v: string | null | undefined) => string | null,
): string | null {
  if (contentType === "Questions & Answers") return "Questions & Answers";
  return formatLabel(formatType) ?? formatLabel(contentType);
}

/**
 * The loader owns the displayed parsha label and fallback identity. If the
 * client refresh observes a different collection (e.g. newly published PDFs
 * replace last week's fallback), invalidate the entire route before showing
 * those resources. Otherwise the heading and WhatsApp share text can continue
 * to identify last week's collection while the cards show the new week.
 */
export function hasDisplayedCollectionChanged(
  previous: { isFallback: boolean; fallbackParshaKey: string | null },
  latest: { isFallback: boolean; fallbackParshaKey: string | null },
): boolean {
  return previous.isFallback !== latest.isFallback ||
    (latest.isFallback && previous.fallbackParshaKey !== latest.fallbackParshaKey);
}

/** Only a current-week ETA binds unscoped legacy progress to this reading. */
export function isProgressForReading(eta: string | null | undefined, readingDate: string | null): boolean {
  if (!eta || !readingDate) return false;
  const date = new Date(eta);
  const reading = new Date(`${readingDate}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(reading.getTime())) return false;
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  reading.setUTCDate(reading.getUTCDate() - 6);
  return local >= reading.toISOString().slice(0, 10) && local <= readingDate;
}

/**
 * A saved 100% must bind to the week it was saved in. The admin ETA field is
 * optional, so when a completed save has no ETA, or one dated before this
 * Sunday (New York), use the save time. Partial progress keeps its ETA as-is.
 */
export function bindCompletedProgressEta(fillStep: number, eta: string | null, now: number): string | null {
  if (fillStep !== 100) return eta;
  const nyDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  const today = nyDate(now);
  const sunday = new Date(`${today}T12:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
  const weekStart = sunday.toISOString().slice(0, 10);
  const etaMs = eta ? Date.parse(eta) : NaN;
  if (Number.isFinite(etaMs) && nyDate(etaMs) >= weekStart) return eta;
  return new Date(now).toISOString();
}

/** Historical PDFs for the same parsha are not evidence of this year's release. */
export function currentYearRows<T extends { parsha_key: string; jewish_year: number | null }>(rows: T[], comparableKeys: string[], year: number | null, normalize: (key: string) => string): T[] {
  if (!year) return [];
  const wanted = new Set(comparableKeys);
  return rows.filter(row => row.jewish_year === year && wanted.has(normalize(row.parsha_key)));
}

/** Match the weekly filters exactly and never label a historical fallback as current. */
export function currentBriefInsights<T extends { content_type?: string | null; format_type?: string | null }>(week: { isFallback: boolean; resources: T[] }): T[] {
  if (week.isFallback) return [];
  return week.resources.filter(resource => displayContentType(resource.content_type, resource.format_type, formatTypeLabel) === "Brief Insights");
}

/**
 * Availability-first Brief Insights view. The caller must supply only published
 * rows from the existing public weekly/archival loaders. A fallback is never
 * relabeled as the upcoming reading, and its identity comes from its own rows.
 */
export function availableBriefInsights<T extends { content_type?: string | null; format_type?: string | null; parsha_key?: string | null; jewish_year?: number | null }>(
  week: { isFallback: boolean; fallbackParshaKey: string | null; resources: T[] },
  liveParshaKey: string | null,
): { parshaKey: string; year: number | null; isFallback: boolean; resources: T[] } | null {
  const resources = currentBriefInsights({ isFallback: false, resources: week.resources });
  if (!resources.length) return null;
  const parshaKey = week.isFallback ? week.fallbackParshaKey : liveParshaKey;
  if (!parshaKey) return null;
  const first = resources[0];
  const year = typeof first.jewish_year === "number" ? first.jewish_year : null;
  return { parshaKey, year, isFallback: week.isFallback, resources };
}
