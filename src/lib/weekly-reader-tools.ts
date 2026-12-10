import { matchesPageLength, type LengthFilter } from "@/lib/length-filter";

export type WeeklyLengthFilter = LengthFilter | "one-two";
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
  return value === "one-two" ? isOneOrTwoPages(pages) : matchesPageLength(pages, value);
}

export function followingShabbosDate(readingDate: string | null | undefined): string | null {
  if (!readingDate || !/^\d{4}-\d{2}-\d{2}$/.test(readingDate)) return null;
  const date = new Date(readingDate + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== readingDate) return null;
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}
