import { originalEditorialRank } from "@/lib/tftt-originals";
import { readingChronoIndex } from "@/lib/parshiyos";

export type LaunchEditionRow = { publication_id: string | null; parsha_key: string | null; jewish_year: number | null };

const key = (r: LaunchEditionRow) => `${(r.parsha_key ?? "").trim().toLowerCase()}|${r.jewish_year ?? ""}`;

/**
 * Restrained NEW badge for an active TFTT original: shown on exactly the
 * series' first three published weekly editions (by year, then reading order),
 * never later. Other stored badges and all non-original rows stay unchanged.
 */
export function originalLaunchBadge(row: LaunchEditionRow, storedBadge: string | null, published: readonly LaunchEditionRow[]): string | null {
  if (originalEditorialRank(row.publication_id) < 0 || !row.parsha_key || typeof row.jewish_year !== "number") return storedBadge;
  const editions = new Map<string, LaunchEditionRow>();
  for (const r of published) {
    if (r.publication_id === row.publication_id && r.parsha_key && typeof r.jewish_year === "number") editions.set(key(r), r);
  }
  editions.set(key(row), row);
  const ordered = [...editions.values()].sort((a, b) => {
    if (a.jewish_year !== b.jewish_year) return (a.jewish_year ?? 0) - (b.jewish_year ?? 0);
    const ia = readingChronoIndex(a.parsha_key!), ib = readingChronoIndex(b.parsha_key!);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  const rank = ordered.findIndex((r) => key(r) === key(row));
  if (rank >= 0 && rank < 3) return "NEW";
  return storedBadge?.trim().toUpperCase() === "NEW" ? null : storedBadge;
}
