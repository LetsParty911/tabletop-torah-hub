// Small display helpers for the owner's analytics page. Display only: nothing
// here changes a count, a classification or a stored row.

const VIEW_PATH =
  /^\/view\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(?:pdf|download))?\/?$/i;

/** Readable label for a landing path: the publication title when known, else the path. */
export function pageLabel(
  path: string,
  titles: ReadonlyMap<string, string>,
): { label: string; path: string | null } {
  const match = VIEW_PATH.exec(path.split(/[?#]/)[0] ?? "");
  const title = match ? titles.get(match[1]!.toLowerCase()) : undefined;
  return title ? { label: title, path } : { label: path, path: null };
}

/** Builds id -> title from rows that carry both, first title wins. */
export function publicationTitleMap(
  rows: Iterable<{
    publicationId?: string | null;
    publication?: string | null;
    title?: string | null;
  }>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of rows) {
    const id = row.publicationId?.trim().toLowerCase();
    const title = (row.title ?? row.publication)?.trim();
    if (id && title && !out.has(id)) out.set(id, title);
  }
  return out;
}

/** Same search typed several times becomes one entry with a count, most frequent first. */
export function groupSearchTerms<T extends { term: string }>(
  rows: readonly T[],
): Array<{ term: string; count: number; rows: T[] }> {
  const groups = new Map<string, { term: string; count: number; rows: T[] }>();
  for (const row of rows) {
    const key = row.term.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key) continue;
    const g = groups.get(key) ?? { term: row.term.trim(), count: 0, rows: [] };
    g.count += 1;
    g.rows.push(row);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

/** Series column is shown only when it adds something beyond the publication name. */
export function seriesAddsInfo(
  rows: ReadonlyArray<{ title: string; series?: string | null }>,
): boolean {
  return rows.some(
    (r) => r.series && r.series.trim().toLowerCase() !== r.title.trim().toLowerCase(),
  );
}

/**
 * The Sukkos sign is seasonal: from 1 Elul through 23 Tishrei (Simchas Torah
 * outside Israel), New York date.
 */
export function isSukkahSignSeason(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-u-ca-hebrew", {
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  }).formatToParts(now);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = Number(parts.find((p) => p.type === "day")?.value ?? 0);
  if (month === "Elul") return true;
  return (month === "Tishri" || month === "Tishrei") && day <= 23;
}

/** "+46%" style change; null when the earlier figure is too small to be meaningful. */
export function percentChange(now: number, before: number): string | null {
  if (!Number.isFinite(now) || !Number.isFinite(before) || before < 5) return null;
  const d = Math.round(((now - before) / before) * 100);
  return `${d > 0 ? "+" : ""}${d}%`;
}
