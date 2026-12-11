import { matchesPageLength, type LengthFilter } from "@/lib/length-filter";

export type WeeklyLengthFilter = LengthFilter | "one-two" | "three-four";

// Weekly facets are disjoint; keep the archive’s existing length URLs intact.
export const WEEKLY_LENGTH_OPTIONS = [
  { key: "All", label: "All lengths" },
  { key: "one-two", label: "1–2 Pages" },
  { key: "three-four", label: "3–4 Pages" },
  { key: "medium", label: "5–19 Pages" },
  { key: "study", label: "20+ Pages" },
] as const;
export const FAVORITE_SERIES_STORAGE_KEY = "tftt:favorite-series:v1";

const SERIES_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validFavoriteSeriesId(value: unknown): value is string {
  return typeof value === "string" && SERIES_ID.test(value);
}

/** Store only explicit user-selected canonical series IDs, never edition IDs,
 * visitor IDs, analytics identifiers, or private reading history. */
export function parseFavoriteSeries(raw: string | null): string[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter(validFavoriteSeriesId).map(id => id.toLowerCase()))].slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

export function toggleFavoriteSeries(ids: readonly string[], publicationId: string): string[] {
  if (!validFavoriteSeriesId(publicationId)) return [...ids];
  const id = publicationId.toLowerCase();
  return ids.includes(id) ? ids.filter(saved => saved !== id) : [...ids, id].slice(0, 200);
}

/** Exact, known positive page counts only; never classify an unknown PDF length. */
export function isOneOrTwoPages(pages: number | null | undefined): boolean {
  return pages === 1 || pages === 2;
}

export function matchesWeeklyLength(pages: number | null | undefined, value: WeeklyLengthFilter): boolean {
  if (value === "All") return true;
  if (typeof pages !== "number" || !Number.isInteger(pages) || pages < 1) return false;
  if (value === "one-two") return isOneOrTwoPages(pages);
  if (value === "three-four") return pages === 3 || pages === 4;
  return matchesPageLength(pages, value);
}

export function followingShabbosDate(readingDate: string | null | undefined): string | null {
  if (!readingDate || !/^\d{4}-\d{2}-\d{2}$/.test(readingDate)) return null;
  const date = new Date(readingDate + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== readingDate) return null;
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

/** Curated weekly questions are tied to the exact published issue and week.
 * Do not carry a previous year's question into a new collection automatically.
 * Source: matching published Miketz 5787 Illustrated Parsha Color_Rev PDF,
 * checked against the catalog filename and byte size on 2026-12-10.
 */
export const WEEKLY_DISCUSSION_QUESTIONS = [
  {
    pdfId: "f5037cf3-a24a-47f6-9cee-6c999f15c066",
    parshaKey: "Mikeitz",
    jewishYear: 5787,
    question: "Yosef trusted Hashem and prepared for famine. How can we do both in our own lives?",
    sourceTitle: "The Illustrated Parsha",
    sourceReference: "Bereishis 41:16, 33–36",
  },
] as const;

export function currentDiscussionQuestion(
  resources: readonly { id: string; parsha_key?: string | null; jewish_year?: number | null }[],
  currentParshaKey: string | null | undefined,
  isFallback: boolean,
) {
  if (isFallback || !currentParshaKey) return null;
  return WEEKLY_DISCUSSION_QUESTIONS.find(question =>
    question.parshaKey.toLowerCase() === currentParshaKey.toLowerCase() &&
    resources.some(resource => resource.id === question.pdfId &&
      resource.parsha_key?.toLowerCase() === question.parshaKey.toLowerCase() &&
      resource.jewish_year === question.jewishYear)
  ) ?? null;
}
