/**
 * Report-time only: fills a missing publication title, series or parsha on an
 * analytics row from the catalogue row with exactly the same publication id.
 * Stored records are never rewritten, and a title is never guessed from a
 * path, a query parameter or another publication.
 */
export type TitleRepairCatalogEntry = { id: string; title?: string | null; publication?: string | null; parsha_key?: string | null };
export type TitleRepairRow = {
  publication_id?: string | null;
  publication_title?: string | null;
  publication_series?: string | null;
  parsha?: string | null;
};
export type TitleRepairStats = {
  /** Rows that name a publication id but carry no title. */
  missingTitle: number;
  /** Of those, rows whose id matches a catalogue row exactly. */
  recovered: number;
  /** Of those, rows whose id matches no catalogue row (deleted or never valid). */
  unmatched: number;
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function repairPublicationIdentity<T extends TitleRepairRow>(
  rows: readonly T[],
  catalog: readonly TitleRepairCatalogEntry[],
): { rows: T[]; stats: TitleRepairStats } {
  const byId = new Map<string, TitleRepairCatalogEntry>();
  for (const entry of catalog) if (text(entry.id)) byId.set(text(entry.id).toLowerCase(), entry);
  const stats: TitleRepairStats = { missingTitle: 0, recovered: 0, unmatched: 0 };
  const out = rows.map((row) => {
    const id = text(row.publication_id).toLowerCase();
    if (!id || text(row.publication_title)) return row;
    stats.missingTitle += 1;
    const entry = byId.get(id);
    if (!entry || !text(entry.title)) { stats.unmatched += 1; return row; }
    stats.recovered += 1;
    const fixed: T = { ...row, publication_title: text(entry.title) };
    if (!text(row.publication_series) && text(entry.publication)) fixed.publication_series = text(entry.publication);
    if ("parsha" in row && !text(row.parsha) && text(entry.parsha_key)) fixed.parsha = text(entry.parsha_key);
    return fixed;
  });
  return { rows: out, stats };
}
