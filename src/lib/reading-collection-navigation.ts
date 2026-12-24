import { parseArchiveSearch, type ArchiveSearch } from "@/lib/archive-search";
import type { ReaderBackLink } from "@/lib/reader-back-link";
import { WEEKLY_LENGTH_OPTIONS, type WeeklyLengthFilter } from "@/lib/weekly-reader-tools";
import type { ChooserKey } from "@/lib/table-chooser";

export type CollectionFilters = Pick<ArchiveSearch, "audience" | "length" | "type">;

/** Each year collection owns its filters in its URL, not in transient component state. */
export function parseCollectionFilters(input: Record<string, unknown>): CollectionFilters {
  const { audience, length, type } = parseArchiveSearch(input);
  return {
    ...(audience !== "All" ? { audience } : {}),
    ...(length !== "All" ? { length } : {}),
    ...(type !== "All" ? { type } : {}),
  };
}

export type HomepageReturn = {
  weekKey: string;
  audience: "All" | "Children" | "Families" | "Adults";
  length: WeeklyLengthFilter;
  contentType: string;
  publication: string;
  guide: ChooserKey | null;
  favorites: boolean;
  search?: string;
};

/** Only restore entry-specific filters for the same available edition. */
export function restoreHomepageFilters(value: HomepageReturn | undefined, weekKey: string | null): HomepageReturn | undefined {
  if (!value || !weekKey || value.weekKey !== weekKey) return undefined;
  if (!["All", "Children", "Families", "Adults"].includes(value.audience) ||
    !WEEKLY_LENGTH_OPTIONS.some(option => option.key === value.length) ||
    typeof value.contentType !== "string" || typeof value.publication !== "string" ||
    (value.guide !== null && !["quick", "kids", "family", "story", "deeper"].includes(value.guide)) ||
    typeof value.favorites !== "boolean" ||
    (value.search !== undefined && (typeof value.search !== "string" || value.search.length > 120))) return undefined;
  return value;
}

export type ReaderListOrigin =
  | { kind: "home"; resourceId: string; home: HomepageReturn }
  | { kind: "archive"; resourceId: string; search: ArchiveSearch }
  | { kind: "parsha" | "yom-tov"; resourceId: string; slug: string; year: string; search: CollectionFilters };

declare module "@tanstack/react-router" {
  interface HistoryState {
    tfttReaderOrigin?: ReaderListOrigin;
    tfttHomeReturn?: HomepageReturn;
  }
}

/** History state is entry-specific, and never changes the fallback for unrelated PDFs. */
export function matchingReaderOrigin(
  origin: ReaderListOrigin | undefined,
  resourceId: string,
  canonicalCollection: ReaderBackLink,
): ReaderListOrigin | undefined {
  if (!origin || origin.resourceId !== resourceId) return undefined;
  if (origin.kind === "archive") return origin;
  if (origin.kind === "home") return restoreHomepageFilters(origin.home, origin.home?.weekKey ?? null) ? origin : undefined;
  if (
    canonicalCollection.kind === origin.kind &&
    canonicalCollection.slug === origin.slug &&
    canonicalCollection.year === origin.year
  ) return origin;
  return undefined;
}

type PickResource = { id: string; page_count: number | null; content_type: string | null };

/** Choose distinct, genuinely available resources; a multi-audience item cannot consume two slots. */
export function chooseCollectionQuickPicks<T extends PickResource>(
  resources: readonly T[],
  hasAudience: (resource: T, audience: "Children" | "Families") => boolean,
): Array<{ label: string; resource: T }> {
  const picks: Array<{ label: string; resource: T }> = [];
  const unused = (r: T) => !picks.some((p) => p.resource.id === r.id);
  const add = (label: string, resource: T | undefined) => {
    if (resource && unused(resource)) picks.push({ label, resource });
  };
  add("For Kids", resources.find((r) => unused(r) && hasAudience(r, "Children")));
  add("For the Family", resources.find((r) => unused(r) && hasAudience(r, "Families")));
  const short = [...resources].filter((r) => unused(r) && typeof r.page_count === "number" &&
    Number.isFinite(r.page_count) && r.page_count > 0).sort((a, b) => (a.page_count ?? Infinity) - (b.page_count ?? Infinity))[0];
  if (short) add(short.content_type === "Questions & Answers" ? "Questions & Answers" :
    short.page_count === 1 ? "1-Page Short Vort" : "Quick Read", short);
  while (picks.length < 3) {
    const resource = resources.find(unused);
    if (!resource) break;
    add("More to Explore", resource);
  }
  return picks;
}
