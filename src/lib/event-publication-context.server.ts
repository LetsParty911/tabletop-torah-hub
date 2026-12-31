// P33: server-side fallback for publication context on ingested events.
//
// Some publication events reach /api/events without jewish_year (and, rarely,
// without parsha). The catalogue row for that publication_id is the authority
// for which edition it is, so the ingest fills ONLY the missing fields from it.
// A value the browser already sent is never replaced, and an unknown id is left
// alone, so Shemos 5787 can never be stored as Shemos 5788 or the other way.
// The lookup is bounded and best-effort: if it fails or is slow, events are
// stored exactly as before.

export type CatalogContext = { parsha: string | null; jewish_year: number | null };
export type CatalogLookup = (ids: string[]) => Promise<Map<string, CatalogContext>>;
type Row = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOOKUP_TIMEOUT_MS = 1500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 1000;

const validYear = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
const validText = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** Publication ids on rows that are missing a year or a parsha. */
export function idsNeedingContext(rows: Row[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    const id = validText(row.publication_id);
    if (!id || !UUID.test(id)) continue;
    if (validYear(row.jewish_year) === null || validText(row.parsha) === null) ids.add(id.toLowerCase());
  }
  return [...ids];
}

/**
 * Fill only null fields from the catalogue. Returns new rows; the input is not
 * changed. Filled rows say so in metadata.context_source = "catalog".
 */
export function fillPublicationContext(rows: Row[], catalog: Map<string, CatalogContext>): Row[] {
  return rows.map((row) => {
    const id = validText(row.publication_id)?.toLowerCase();
    const entry = id ? catalog.get(id) : undefined;
    if (!entry) return row;
    const filled: string[] = [];
    const next: Row = { ...row };
    if (validYear(row.jewish_year) === null && validYear(entry.jewish_year) !== null) {
      next.jewish_year = entry.jewish_year;
      filled.push("jewish_year");
    }
    if (validText(row.parsha) === null && validText(entry.parsha) !== null) {
      next.parsha = entry.parsha;
      filled.push("parsha");
    }
    if (!filled.length) return row;
    const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>) : {};
    next.metadata = { ...metadata, context_source: "catalog", context_filled: filled.join(",") };
    return next;
  });
}

const cache = new Map<string, { at: number; value: CatalogContext | null }>();

/** Cached, bounded lookup around a raw catalogue reader. Never throws. */
export async function resolveCatalogContext(
  ids: string[],
  read: CatalogLookup,
  now: () => number = Date.now,
  timeoutMs = LOOKUP_TIMEOUT_MS,
): Promise<Map<string, CatalogContext>> {
  const out = new Map<string, CatalogContext>();
  const missing: string[] = [];
  const t = now();
  for (const id of ids.slice(0, 50)) {
    const hit = cache.get(id);
    if (hit && t - hit.at < CACHE_TTL_MS) {
      if (hit.value) out.set(id, hit.value);
    } else missing.push(id);
  }
  if (!missing.length) return out;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fresh = await Promise.race([
      read(missing),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (timer) clearTimeout(timer);
    if (!fresh) return out;
    for (const id of missing) {
      const value = fresh.get(id) ?? null;
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
      cache.set(id, { at: t, value });
      if (value) out.set(id, value);
    }
  } catch { /* Best effort: store the events as they came. */ }
  return out;
}

/** Test hook. */
export function clearCatalogContextCache() { cache.clear(); }

/** Read parsha_key + jewish_year for these ids from the pdfs catalogue (read-only). */
export function pdfsCatalogReader(admin: { from: (t: string) => any }): CatalogLookup {
  return async (ids) => {
    const { data, error } = await admin.from("pdfs").select("id, parsha_key, jewish_year").in("id", ids);
    if (error) throw new Error(error.message);
    const map = new Map<string, CatalogContext>();
    for (const r of (data ?? []) as Array<{ id: string; parsha_key: string | null; jewish_year: number | null }>) {
      map.set(String(r.id).toLowerCase(), { parsha: validText(r.parsha_key), jewish_year: validYear(r.jewish_year) });
    }
    return map;
  };
}
