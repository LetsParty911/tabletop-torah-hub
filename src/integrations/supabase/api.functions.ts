import { originalLaunchBadge, type LaunchEditionRow } from "@/lib/original-launch-badge";
import { TFTT_ORIGINAL_EDITION_SERIES, editorialSortValue, tfttOriginalSeriesById, renameLegacySeriesText, originalDescriptionFallback } from "@/lib/tftt-originals";
import { originalPublicationError, originalPublicationEditError } from "@/lib/original-upload-validation";
import { publicationQualityError, publishedMetadataEditError } from "@/lib/publication-quality";
import { FORMAT_TYPE_OPTIONS } from "@/lib/pdf-constants";
import { activeOriginalSeriesIds, groupOriginalEditions, type OriginalEditionRow } from "@/lib/original-editions";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { getSupabaseAdmin, getSupabaseForUser } from "@/integrations/supabase/ext.server";
import { toParshaComparableKey, toParshaComparableKeys } from "@/lib/parsha-normalize";
import { fetchHebcalShabbatData, resolveReadingFromHebcal } from "@/lib/hebcal";

import { standardizeCopy } from "@/lib/standardize-copy";
import { pdfDisplayTitle } from "@/lib/pdf-display-title";
import { purgePdfEdgeCache, warmPdfEdgeCache } from "@/lib/pdf-edge-cache";
import { checkRateLimit } from "@/lib/rate-limit.server";
import { isSupabaseQuotaRestricted } from "@/lib/supabase-quota";
import { isOverrideCurrent, validateParshaOverride } from "@/lib/parsha-override";
import { bindCompletedProgressEta, currentYearRows } from "@/lib/collection-status";
import { missingWeeklySources } from "@/lib/publication-identity";
import { CatalogueFailure, failureKind, canFallback, retryRead, optionalRead, retryPublicQuery } from "@/lib/weekly-reliability";
import { weeklyDiagnostic } from "@/lib/weekly-diagnostics.server";

// Recompresses safe embedded JPEGs (grayscale/RGB, never CMYK) via MozJPEG.
// Small PDFs and files without actual image savings remain byte-identical. See
// src/lib/pdf-image-optimize.server.ts for the full safety rules (SMask
// protection, component-count detection from the JPEG bitstream itself,
// minimum size/savings thresholds). Always falls back to the original bytes
// on any failure, so this can never make an upload fail or grow.
async function optimizePdfForStorage(buf: Buffer): Promise<Buffer> {
  const { optimizePdfImages } = await import("@/lib/pdf-image-optimize.server");
  return optimizePdfImages(buf);
}

// Normalize a publication/source title so small punctuation or spacing
// differences ("R' Yehuda" vs "R'Yehuda") still match the admin-set order.
export function sortTitleKey(title: string | null | undefined): string {
  return (renameLegacySeriesText(title) ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[^a-z0-9]+/g, "");
}

// Build a map of normalized title -> sort_order.
// checklist_sources is the admin-managed weekly order and wins; publications
// sort_order is used as a fallback for titles not present in the checklist.
// Unknown titles should be sorted last by callers.
async function getTitleSortOrderMap(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const pubs = await admin.from("publications").select("name, sort_order");
    for (const row of pubs.data ?? []) {
      const t = sortTitleKey(row.name as string | null);
      const v = row.sort_order as number | null;
      if (t && typeof v === "number") map.set(t, v);
    }
  } catch {
    /* publications table may not exist yet */
  }
  try {
    const { data, error } = await admin
      .from("checklist_sources")
      .select("title, sort_order");
    if (error) {
      console.error("getTitleSortOrderMap error", error);
      return map;
    }
    for (const row of data ?? []) {
      const t = sortTitleKey(row.title as string | null);
      const v = row.sort_order as number | null;
      if (t && typeof v === "number") map.set(t, v);
    }
  } catch (e) {
    console.error("getTitleSortOrderMap unexpected", e);
  }
  return map;
}


// Canonical publications: maps pdfs.id -> { name, publisher } via pdfs.publication_id.
// Tolerates the table/column not existing yet (pre-migration) by returning an empty map,
// in which case callers fall back to pdfs.title.
type CanonicalInfo = { name: string; publisher: string | null };
async function getCanonicalByPdfId(
  admin: ReturnType<typeof getSupabaseAdmin>,
  knownRows?: readonly { id: string; publication_id?: string | null }[],
): Promise<Map<string, CanonicalInfo>> {
  const out = new Map<string, CanonicalInfo>();
  try {
    const pubs = await admin.from("publications").select("id, name, publisher");
    if (pubs.error) return out;
    const byId = new Map<string, CanonicalInfo>(
      (pubs.data ?? []).map((p: any) => [
        p.id as string,
        { name: tfttOriginalSeriesById(p.id as string)?.title ?? renameLegacySeriesText(p.name as string), publisher: (p.publisher as string | null) ?? null },
      ]),
    );
    // Weekly catalogue rows already contain the publication foreign key.
    // Reuse them rather than fetching another full, potentially truncated list.
    const links = knownRows === undefined
      ? await admin.from("pdfs").select("id, publication_id")
      : { data: knownRows, error: null };
    if (links.error) return out;
    for (const r of links.data ?? []) {
      const info = r.publication_id ? byId.get(r.publication_id as string) : undefined;
      if (info?.name) out.set(r.id as string, info);
    }
  } catch {
    /* pre-migration: fall back to titles */
  }
  return out;
}


export type CanonicalPublication = {
  id: string;
  name: string;
  publisher: string | null;
  default_audience: string | null;
  default_format_type: string | null;
  default_description?: string | null;
  sort_order: number;
  active: boolean;
};

function displayCanonicalPublications(rows: any[]): CanonicalPublication[] {
  return rows.map((p: any) => ({
    ...p,
    name: tfttOriginalSeriesById(p.id as string)?.title ?? renameLegacySeriesText(p.name as string),
    default_description: renameLegacySeriesText((p.default_description as string | null) ?? null),
  })) as CanonicalPublication[];
}

// Public list of canonical publications (empty before the migration runs).
export const listCanonicalPublications = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ publications: CanonicalPublication[] }> => {
    const admin = getSupabaseAdmin();
    const baseCols =
      "id, name, publisher, default_audience, default_format_type, sort_order, active";
    try {
      const withDesc = await admin
        .from("publications")
        .select(`${baseCols}, default_description`)
        .order("name", { ascending: true });
      if (!withDesc.error) {
        return { publications: displayCanonicalPublications(withDesc.data ?? []) };
      }
      const { data, error } = await admin
        .from("publications")
        .select(baseCols)
        .order("name", { ascending: true });
      if (error) return { publications: [] };
      return { publications: displayCanonicalPublications(data ?? []) };
    } catch {
      return { publications: [] };
    }
  },
);


// Fetch the current Shabbos date (YYYY-MM-DD, NYC timezone) from Hebcal.
// Works on Yom Tov weeks where Hebcal returns no `parashat` item.
async function fetchCurrentShabbosDate(): Promise<string | null> {
  try {
    return resolveReadingFromHebcal(await fetchHebcalShabbatData()).readingDate;
  } catch {
    return null;
  }
}


// An override is "for the current week" if its New York calendar date is on or
// after the Sunday before the upcoming Shabbos and no later than that Shabbos.
// If the override is older than that, it's considered stale and ignored so
// Hebcal automatically takes over.
// Read the parsha override only if it is still active for the current week.
// Stale overrides (set for a previous Shabbos) return null so Hebcal wins.
async function readActiveParshaOverride(
  admin: ReturnType<typeof getSupabaseAdmin>,
  shabbosDate: string | null,
): Promise<string | null> {
  const { data, error } = await admin
    .from("settings")
    .select("parsha_override, updated_at")
    .eq("id", 1)
    .abortSignal(AbortSignal.timeout(3500))
    .maybeSingle();
  if (error) throw new CatalogueFailure(failureKind(error));
  const override = (data?.parsha_override as string | null) ?? null;
  const updatedAt = (data?.updated_at as string | null) ?? null;
  if (!override) return null;
  if (!isOverrideCurrent(updatedAt, shabbosDate)) return null;
  return override;
}

// Resolve the currently-featured parsha (key + Hebrew year) the same way the
// homepage does: settings override first (only if active for this week),
// otherwise Hebcal. Used to exclude the live week from the archive.
async function resolveCurrentFeatured(): Promise<{
  comparableKey: string | null;
  jewishYear: number | null;
  readingVerified: boolean;
}> {
  let parshaKey: string | null = null;
  let jewishYear: number | null = null;
  let shabbosDate: string | null = null;

  try {
    // Shared resolver: handles Shabbos Yom Tov weeks with no `parashat` item.
    const data = await fetchHebcalShabbatData();
    const resolved = resolveReadingFromHebcal(data);
    shabbosDate = resolved.readingDate;
    parshaKey = resolved.parshaKey;

    // Derive Hebrew year from an hdate on the relevant Shabbos when possible.
    const items = data.items;
    const hdate = items.find((i) => i.hdate && i.date.slice(0, 10) === shabbosDate)?.hdate;
    if (hdate) {
      const m = hdate.match(/(\d{4,5})\s*$/);
      if (m) jewishYear = Number(m[1]);
    }
  } catch {
    // ignore

  }

  let readingVerified = Boolean(shabbosDate && parshaKey);
  // Override only wins if it was set during this Hebcal week.
  try {
    const admin = getSupabaseAdmin();
    const activeOverride = await readActiveParshaOverride(admin, shabbosDate);
    if (activeOverride) parshaKey = activeOverride;
  } catch {
    readingVerified = false;
  }

  // Calendar-based year, not an approximate Gregorian cutoff. Never guess
  // if neither the reading date nor the runtime Hebrew calendar is available.
  if (!jewishYear) {
    try {
      const date = shabbosDate ? new Date(shabbosDate + "T12:00:00Z") : new Date();
      const year = new Intl.DateTimeFormat("en-US-u-ca-hebrew", { timeZone: "America/New_York", year: "numeric" })
        .formatToParts(date).find(part => part.type === "year")?.value;
      if (year && /^\d{4}$/.test(year)) jewishYear = Number(year);
    } catch { /* unknown year: do not treat a past edition as current */ }
  }

  return {
    comparableKey: parshaKey ? toParshaComparableKey(parshaKey) : null,
    jewishYear,
    readingVerified,
  };
}

// ---------- Public: list published PDFs for a parsha key ----------
type PdfResource = {
  id: string;
  parsha_key: string | null;
  title: string;
  publisher: string | null;
  subtitle: string | null;
  url: string;
  summary_quick: string | null;
  content_type: string | null;
  summary_audio_path: string | null;
  primary_category: string | null;
  publication: string | null;
  publication_name: string | null;
  publication_id?: string | null;
  tags: string[];
  description: string | null;
  audience: string | null;
  format_type: string | null;
  page_count: number | null;
  badge: string | null;
  featured_slot: string | null;
};

// PostgREST caps each response; paginate to preserve the full historical index.
async function selectAllPublished(admin: ReturnType<typeof getSupabaseAdmin>, cols: string, ids?: readonly string[], table = "pdfs", signal?: AbortSignal) {
  const PAGE = 1000;
  const out: any[] = [];
  // Keep URL size bounded for the second-stage detail read.
  const batches = ids === undefined ? [undefined] : Array.from(
    { length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100),
  );
  for (const batch of batches) {
    for (let from = 0; from < 50_000; from += PAGE) {
      let query = admin.from(table).select(cols).eq("published", true);
      if (batch) query = query.in("id", [...batch]);
      query = query.order("created_at", { ascending: false }).order("id", { ascending: true });
      // The SDK may retry GETs itself. Disable nested retries where the
      // installed version supports it; our bounded retry policy owns attempts.
      if (typeof query.retry === "function") query = query.retry(false);
      if (signal) query = query.abortSignal(signal);
      const res = await query.range(from, from + PAGE - 1);
      if (res.error) throw new CatalogueFailure(failureKind(res.error, res.status));
      if (!Array.isArray(res.data)) throw new CatalogueFailure("permanent");
      out.push(...res.data as any[]);
      if (res.data.length < PAGE) break;
      if (from + PAGE >= 50_000) throw new CatalogueFailure("permanent");
    }
  }
  return { data: out, error: null };
}

const FULL_PUBLISHED_SELECTIONS = [
    "id, title, subtitle, file_path, parsha_key, jewish_year, created_at, summary_quick, content_type, summary_audio_path, primary_category, tags, publication, description, audience, format_type, page_count, badge, featured_slot, publication_id",
    "id, title, subtitle, file_path, parsha_key, jewish_year, created_at, summary_quick, content_type, summary_audio_path, primary_category, tags, publication, description, audience, format_type, page_count, badge, publication_id",
    "id, title, subtitle, file_path, parsha_key, jewish_year, created_at, summary_quick, content_type, summary_audio_path, primary_category, tags, publication, publication_id",
    "id, title, subtitle, file_path, parsha_key, jewish_year, created_at, summary_quick, content_type, summary_audio_path, primary_category, tags, publication_id",
    "id, title, subtitle, file_path, parsha_key, jewish_year, created_at, summary_quick, content_type, summary_audio_path, publication_id",
  ];
// Historical rows are needed for launch badges, weekly fallback and checklist
// matching, but not their descriptions, summaries, audio paths or other details.
const INDEX_PUBLISHED_SELECTIONS = [
  "id, title, publication, publication_id, parsha_key, jewish_year, created_at",
  "id, title, publication_id, parsha_key, jewish_year, created_at",
];

// Single-flight by projection, source and exact IDs. Cooldowns are isolated
// from the archive/direct PDF routes and the alternate snapshot source.
const pendingCatalogueReads = new Map<string, Promise<any[]>>();
const catalogueCooldowns = new Map<string, number>();

async function readPublishedRows(admin: ReturnType<typeof getSupabaseAdmin>, selections: readonly string[], ids?: readonly string[], table = "pdfs"): Promise<any[]> {
  const key = table + ":" + (selections === INDEX_PUBLISHED_SELECTIONS ? (ids ? "verify" : "index") : ids ? "details" : "full");
  const flightKey = key + ":" + (ids ? [...ids].sort().join(",") : "all");
  const pending = pendingCatalogueReads.get(flightKey);
  if (pending) return pending;
  if ((catalogueCooldowns.get(key) ?? 0) > Date.now()) {
    weeklyDiagnostic("failure", key, "cooldown");
    throw new CatalogueFailure("cooldown");
  }
  const request = (async () => {
    try {
      for (const columns of selections) {
        try {
          const result = await retryRead(
            async signal => (await selectAllPublished(admin, columns, ids, table, signal)).data,
            (event, kind, attempt) => weeklyDiagnostic(event, key, kind, attempt),
            { attempts: table === "pdfs" ? 3 : 1, timeoutMs: 2500, budgetMs: 6500 },
          );
          if (catalogueCooldowns.has(key)) weeklyDiagnostic("recovered", key, "cooldown");
          catalogueCooldowns.delete(key);
          return result;
        } catch (error) {
          // Only an actual missing column permits a legacy projection.
          if (failureKind(error) !== "schema" || table !== "pdfs") throw error;
        }
      }
      throw new CatalogueFailure("schema");
    } catch (error) {
      const kind = failureKind(error);
      // A quota/auth failure may never be converted into a fallback-eligible
      // cooldown. Store cooldown only for transient primary reads.
      if (canFallback(kind)) catalogueCooldowns.set(key, Date.now() + 1500);
      throw error;
    }
  })();
  pendingCatalogueReads.set(flightKey, request);
  try { return await request; }
  finally {
    if (pendingCatalogueReads.get(flightKey) === request) pendingCatalogueReads.delete(flightKey);
  }
}

async function fetchAllPublishedRows(admin: ReturnType<typeof getSupabaseAdmin>, indexOnly = false, table = "pdfs"): Promise<any[]> {
  return readPublishedRows(admin, indexOnly ? INDEX_PUBLISHED_SELECTIONS : FULL_PUBLISHED_SELECTIONS, undefined, table);
}

async function fetchDisplayedDetails(admin: ReturnType<typeof getSupabaseAdmin>, indexRows: any[], table = "pdfs"): Promise<any[] | null> {
  if (!indexRows.length) return [];
  const details = await readPublishedRows(admin, FULL_PUBLISHED_SELECTIONS, indexRows.map(r => r.id), table);
  const byId = new Map(details.map(r => [r.id, r]));
  const identityFields = ["title", "publication_id", "parsha_key", "jewish_year", "created_at"];
  // A concurrent unpublish or identity edit must not produce an inconsistent
  // weekly selection. Retry with a fresh index; PDF routes keep their own gates.
  if (details.length !== indexRows.length || indexRows.some(r => {
    const detail = byId.get(r.id);
    return !detail || identityFields.some(key => (detail[key] ?? null) !== (r[key] ?? null)) ||
      ("publication" in r && "publication" in detail && (detail.publication ?? null) !== (r.publication ?? null));
  })) return null;
  return indexRows.map(r => byId.get(r.id));
}

async function buildResources(
  admin: ReturnType<typeof getSupabaseAdmin>,
  rows: any[],
  allPublishedRows: readonly LaunchEditionRow[],
): Promise<PdfResource[]> {
  if (rows.length === 0) return [];
  const { readThumbnailInventory } = await import("@/lib/verified-thumbnails.server");
  // Reuse the full, freshly paginated published catalogue. This includes
  // earlier editions needed for launch badges without another database read,
  // and keeps the NEW badge and displayed selection on the same snapshot.
  const originalIds = new Set(TFTT_ORIGINAL_EDITION_SERIES.map((s) => s.id));
  const launchEditions = allPublishedRows.filter((r) => r.publication_id && originalIds.has(r.publication_id));
  const [inventory, orderMap, canonical] = await Promise.all([
    optionalRead(readThumbnailInventory(admin), { originalIds: null, smallPaths: new Map<string, string>(), originalVersions: new Map<string, string>() }),
    optionalRead(getTitleSortOrderMap(admin), new Map<string, number>()),
    optionalRead(getCanonicalByPdfId(admin, rows), new Map<string, CanonicalInfo>()),
  ]);
  const smallPaths = inventory.smallPaths;
  const displayTitle = (r: any): string => pdfDisplayTitle(r.title, tfttOriginalSeriesById(r.publication_id)?.title ?? canonical.get(r.id as string)?.name, r.publication_id);
  const orderFor = (title: string): number => {
    const v = orderMap.get(sortTitleKey(title));
    return typeof v === "number" ? v : 999999;
  };
  const rank = (r: any): number => editorialSortValue(r.publication_id as string | null, orderFor(displayTitle(r)));
  const sorted = [...rows].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    return displayTitle(a).localeCompare(displayTitle(b));
  });

  return Promise.all(
    sorted.map(async (r: any) => {
      return {
        id: r.id,
        parsha_key: (r.parsha_key as string | null) ?? null,
        jewish_year: typeof r.jewish_year === 'number' ? r.jewish_year : null,
        title: displayTitle(r),
        publisher: canonical.get(r.id as string)?.publisher ?? null,
        subtitle: renameLegacySeriesText(standardizeCopy(r.subtitle)),
        url: `/view/${r.id}/download`,
        summary_quick: renameLegacySeriesText(r.summary_quick),
        summary_audio_path: r.summary_audio_path ?? null,
        primary_category: (r.primary_category as string | null) ?? null,
        publication: renameLegacySeriesText((r.publication as string | null) ?? null),
        publication_name: tfttOriginalSeriesById(r.publication_id)?.title ?? canonical.get(r.id as string)?.name ?? null,
        publication_id: (r.publication_id as string | null) ?? null,
        tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
        description: originalDescriptionFallback(r.publication_id, renameLegacySeriesText(standardizeCopy((r.description as string | null) ?? null))),
        audience: (r.audience as string | null) ?? null,
        format_type: (r.format_type as string | null) ?? null,
        content_type: (r.content_type as string | null) ?? null,
        page_count: typeof r.page_count === "number" ? r.page_count : null,
        badge: launchEditions.length ? originalLaunchBadge(r, (r.badge as string | null) ?? null, launchEditions) : ((r.badge as string | null) ?? null),
        featured_slot: (r.featured_slot as string | null) ?? null,
        // Each published PDF has its own automatically uploaded first-page preview.
        thumb_url: pdfThumbUrl(r.id as string, (r.publication_id as string | null) ?? null, inventory.originalVersions.get(r.id)),
        small_thumb_url: smallPaths.has(r.id) ? pdfThumbUrl(r.id, r.publication_id)?.replace(`${r.id}.png`, smallPaths.get(r.id) ?? `${r.id}.png`) : null,
      };
    }),
  );
}

// Determines which (parsha_key, jewish_year) collection the homepage displays:
// live parsha if it has published PDFs, otherwise the most recent published
// (parsha_key, jewish_year) group (fallback).
async function resolveDisplayedCollection(
  admin: ReturnType<typeof getSupabaseAdmin>,
  liveComparableKeys: string[],
  currentYear?: number | null,
  publishedRows?: any[],
): Promise<{
  comparableKey: string | null;
  parshaKey: string | null;
  jewishYear: number | null;
  rows: any[];
  isFallback: boolean;
}> {
  const allRows = publishedRows ?? await fetchAllPublishedRows(admin);
  if (liveComparableKeys.length > 0) {
    const wanted = new Set(liveComparableKeys);
    const liveRows = currentYear === undefined
      ? allRows.filter((r: any) => wanted.has(toParshaComparableKey(r.parsha_key)))
      : currentYearRows(allRows, liveComparableKeys, currentYear, toParshaComparableKey);
    if (liveRows.length > 0) {
      let latestYear: number | null = null;
      for (const r of liveRows as any[]) {
        const y = typeof r.jewish_year === "number" ? r.jewish_year : null;
        if (y == null) continue;
        if (latestYear == null || y > latestYear) latestYear = y;
      }
      const yearRows = latestYear
        ? liveRows.filter((r: any) => r.jewish_year === latestYear)
        : liveRows;
      // De-duplicate by id: a combined week unions more than one collection.
      const seen = new Set<string>();
      const groupRows = yearRows.filter((r: any) => {
        const id = String(r.id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return {
        comparableKey: liveComparableKeys[0] ?? null,
        parshaKey: (groupRows[0]?.parsha_key as string) ?? null,
        jewishYear: latestYear,
        rows: groupRows,
        isFallback: false,
      };
    }
  }
  const head = allRows[0] as any | undefined;
  if (!head) return { comparableKey: null, parshaKey: null, jewishYear: null, rows: [], isFallback: true };
  const fbKey = head.parsha_key as string;
  const fbYear = (head.jewish_year as number | null) ?? null;
  const fbRows = allRows.filter(
    (r: any) => r.parsha_key === fbKey && r.jewish_year === fbYear,
  );
  return {
    comparableKey: toParshaComparableKey(fbKey),
    parshaKey: fbKey,
    jewishYear: fbYear,
    rows: fbRows,
    isFallback: true,
  };
}

export const listPublishedPdfs = createServerFn({ method: "GET" })
  .inputValidator((input: { parshaKey: string }) =>
    z.object({ parshaKey: z.string().min(1).max(120) }).parse(input),
  )
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();
    const target = toParshaComparableKey(data.parshaKey);
    const allRows = await fetchAllPublishedRows(admin);
    const matched = allRows.filter(
      (r: any) => toParshaComparableKey(r.parsha_key) === target,
    );
    const resources = await buildResources(admin, matched, allRows);
    return { resources };
  });

// Homepage loader: returns live-parsha collection, or the most recent
// published collection as a fallback when the live parsha has no PDFs.
export const listHomepageWeek = createServerFn({ method: "GET" })
  .inputValidator((input: { parshaKey: string | null }) =>
    z.object({ parshaKey: z.string().min(1).max(120).nullable() }).parse(input),
  )
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();
    let liveComparable = data.parshaKey ? toParshaComparableKeys(data.parshaKey) : [];
    // During the Sukkos season, keep the full Yom Tov collection available on
    // the homepage instead of narrowing readers to only Shmini Atzeres /
    // Simchas Torah. This unions all published 5787 Sukkos-season records while
    // preserving the normal single-parsha behavior the rest of the year.
    const currentKeys = new Set(liveComparable);
    const sukkosSeasonKeys = ["Sukkos", "Shemini Atzeres", "Simchas Torah"]
      .flatMap((key) => toParshaComparableKeys(key));
    if (sukkosSeasonKeys.some((key) => currentKeys.has(key))) {
      liveComparable = Array.from(new Set([...liveComparable, ...sukkosSeasonKeys]));
    }
    const current = await resolveCurrentFeatured();
    if (current.readingVerified && current.comparableKey && liveComparable.length && !liveComparable.includes(current.comparableKey)) {
      weeklyDiagnostic("failure", "reading-identity", "permanent");
      throw new CatalogueFailure("permanent");
    }
    const readCollection = async (table: string) => {
      let allRows = await fetchAllPublishedRows(admin, true, table);
      let displayed = await resolveDisplayedCollection(admin, liveComparable, current.jewishYear, allRows);
      let details = await fetchDisplayedDetails(admin, displayed.rows, table);
      if (details === null) {
        allRows = await fetchAllPublishedRows(admin, true, table);
        displayed = await resolveDisplayedCollection(admin, liveComparable, current.jewishYear, allRows);
        details = await fetchDisplayedDetails(admin, displayed.rows, table);
        if (details === null) throw new CatalogueFailure("transient");
      }
      return { allRows, displayed, details };
    };
    let collection;
    let recoveredFromSnapshot = false;
    try {
      collection = await readCollection("pdfs");
    } catch (error) {
      const kind = failureKind(error);
      weeklyDiagnostic("failure", "homepage", kind);
      if (!canFallback(kind)) throw error;
      // Never use an unverified client reading for the recovery path.
      if (!current.readingVerified || !current.comparableKey || !current.jewishYear || !liveComparable.includes(current.comparableKey)) throw error;
      // The snapshot is server-only, transactionally updated on every publication
      // mutation. Access still passes normal request middleware. Recheck persistent
      // maintenance directly; an unavailable setting may not authorize recovery.
      const { defaultMaintenanceReader } = await import("@/lib/maintenance.server");
      const allowed = await optionalRead(defaultMaintenanceReader().then(enabled => enabled === false), false);
      if (!allowed) throw error;
      try {
        collection = await readCollection("weekly_catalogue_snapshot");
        // Require a fresh, lightweight live authorization/identity check. A
        // broad catalogue timeout must not turn into a stale permission grant.
        if (!collection.details.length) throw new CatalogueFailure("permanent");
        {
          const live = await readPublishedRows(admin, INDEX_PUBLISHED_SELECTIONS,
            collection.details.map(row => row.id));
          const identities = new Map(live.map(row => [row.id, row]));
          if (live.length !== collection.details.length || collection.details.some(row => {
            const currentRow = identities.get(row.id);
            return !currentRow || ["title", "parsha_key", "jewish_year", "publication_id", "created_at"].some(
              field => (row[field] ?? null) !== (currentRow[field] ?? null));
          })) throw new CatalogueFailure("authorization");
        }
        // Recheck the gate after the potentially slow recovery read.
        if (!(await optionalRead(defaultMaintenanceReader().then(enabled => enabled === false), false))) throw new CatalogueFailure("authorization");
        recoveredFromSnapshot = true;
        weeklyDiagnostic("fallback", "homepage", kind);
      } catch (fallbackError) {
        weeklyDiagnostic("failure", "snapshot", failureKind(fallbackError));
        throw fallbackError;
      }
    }
    const { allRows, displayed, details } = collection;
    // Use only active recurring checklist entries and current-year published rows.
    // Hide expectations on query failures rather than making false promises.
    const missingPromise = (async (): Promise<string[]> => {
      if (!current.jewishYear || !data.parshaKey || !liveComparable.length || !allRows.length) return [];
      try {
        const [sources, skips] = await Promise.all([
          admin.from("checklist_sources").select("title, publication_id").eq("active", true).order("sort_order", { ascending: true }),
          admin.from("weekly_skips").select("parsha_key, title_key").eq("jewish_year", current.jewishYear),
        ]);
        if (sources.error || skips.error) return [];
        const expected = sources.data ?? [];
        const skipped = ((skips.data ?? []) as { parsha_key: string; title_key: string }[]).filter((row) => liveComparable.includes(toParshaComparableKey(row.parsha_key))).map((row) => row.title_key);
        const published = currentYearRows(allRows, liveComparable, current.jewishYear, toParshaComparableKey);
        return [...new Set(missingWeeklySources(expected, published, skipped).map((title) => renameLegacySeriesText(title)))];
      } catch {
        return [];
      }
    })();
    const [resources, missingPublications] = await Promise.all([
      buildResources(admin, details, allRows),
      optionalRead(missingPromise, [] as string[]),
    ]);
    if (recoveredFromSnapshot) weeklyDiagnostic("recovered", "homepage");
    return {
      resources,
      missingPublications,
      recoveredFromSnapshot,
      isFallback: displayed.isFallback,
      fallbackParshaKey: displayed.isFallback ? displayed.parshaKey : null,
    };
  });

// Best-effort browser transport diagnostics; fixed categories only, no visitor
// identifiers, URLs, raw messages or analytics table writes.
export const reportWeeklyHomepageDiagnostic = createServerFn({ method: "POST" })
  .inputValidator((input: { event: string; kind: string }) => z.object({
    event: z.enum(["retry", "failure", "recovered"]),
    kind: z.enum(["transient", "timeout", "authorization", "quota", "schema", "permanent", "cooldown"]),
  }).parse(input))
  .handler(async ({ data }) => {
    if (await checkRateLimit(getRequest(), "weekly-diagnostics", "TRACKING_RATE_LIMITER")) {
      weeklyDiagnostic(data.event, "browser-transport", data.kind);
    }
    return { ok: true };
  });

// ---------- Public: publications meta (one entry per unique title) ----------
export type PublicationMeta = {
  title: string;
  primary_category: string | null;
  tags: string[];
  summary: string | null;
};

export const listPublicationsMeta = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ publications: PublicationMeta[] }> => {
    const admin = getSupabaseAdmin();
    const res = await admin
      .from("pdfs")
      .select("title, primary_category, tags, summary_quick, created_at")
      .eq("published", true)
      .order("created_at", { ascending: false });
    if (res.error) {
      console.error("listPublicationsMeta error", res.error);
      return { publications: [] };
    }
    const orderMap = await getTitleSortOrderMap(admin);
    const orderFor = (title: string): number => {
      const v = orderMap.get(sortTitleKey(title));
      return typeof v === "number" ? v : 999999;
    };
    const map = new Map<string, PublicationMeta>();
    for (const r of (res.data ?? []) as any[]) {
      const t = renameLegacySeriesText((r.title as string | null)?.trim());
      if (!t) continue;
      const key = t.toLowerCase();
      const existing = map.get(key);
      const tags = Array.isArray(r.tags) ? (r.tags as string[]) : [];
      if (!existing) {
        map.set(key, {
          title: t,
          primary_category: (r.primary_category as string | null) ?? null,
          tags,
          summary: renameLegacySeriesText((r.summary_quick as string | null) ?? null),
        });
      } else {
        // Merge: prefer first non-null category/summary; union tags
        if (!existing.primary_category && r.primary_category)
          existing.primary_category = r.primary_category;
        if (!existing.summary && r.summary_quick)
          existing.summary = r.summary_quick;
        for (const tag of tags) {
          if (!existing.tags.includes(tag)) existing.tags.push(tag);
        }
      }
    }
    const publications = Array.from(map.values()).sort(
      (a, b) => editorialSortValue(null, orderFor(a.title), a.title) - editorialSortValue(null, orderFor(b.title), b.title),
    );
    return { publications };
  },
);

// ---------- Public: archive — all published PDFs grouped by year + parsha ----------
export type ArchivePdf = {
  id: string;
  title: string;
  publisher: string | null;
  publication: string | null;
  subtitle: string | null;
  summary_quick: string | null;
  description: string | null;
  audience: string | null;
  format_type: string | null;
  content_type: string | null;
  page_count: number | null;
  badge: string | null;
  thumb_url: string | null;
};
export type ArchiveParsha = { parshaKey: string; pdfs: ArchivePdf[] };
export type ArchiveYear = { year: number; parshiyos: ArchiveParsha[] };
export type ArchiveResult = { years: ArchiveYear[] };

export const listArchive = createServerFn({ method: "GET" }).handler(
  async (): Promise<ArchiveResult> => {
    const admin = getSupabaseAdmin();
    const selectWith = "id, title, subtitle, summary_quick, parsha_key, jewish_year, created_at, description, audience, format_type, content_type, page_count, badge, publication, publication_id";
    const selectBase = "id, title, subtitle, summary_quick, parsha_key, jewish_year, created_at";
    let rows: any[] | null = null;
    const withMeta = await admin
      .from("pdfs")
      .select(selectWith)
      .eq("published", true)
      .order("jewish_year", { ascending: false })
      .order("created_at", { ascending: false });
    if (!withMeta.error) {
      rows = withMeta.data ?? [];
    } else {
      const fb = await admin
        .from("pdfs")
        .select(selectBase)
        .eq("published", true)
        .order("jewish_year", { ascending: false })
        .order("created_at", { ascending: false });
      if (fb.error) {
        console.error("listArchive error", fb.error);
        return { years: [] };
      }
      rows = fb.data ?? [];
    }
    const current = await resolveCurrentFeatured();
    const displayed = await resolveDisplayedCollection(
      admin,
      current.comparableKey ? [current.comparableKey] : [],
    );
    const orderMap = await getTitleSortOrderMap(admin);
    const canonical = await getCanonicalByPdfId(admin);
    const orderFor = (title: string): number => {
      const v = orderMap.get(sortTitleKey(title));
      return typeof v === "number" ? v : 999999;
    };
    const { readThumbnailInventory } = await import("@/lib/verified-thumbnails.server");
    const inventory = await readThumbnailInventory(admin);
    const yearMap = new Map<
      number,
      Map<string, Array<ArchivePdf & { created_at: string; publication_id: string | null }>>
    >();
    for (const r of rows ?? []) {
      const year = (r.jewish_year ?? 0) as number;
      if (!year) continue;
      // Exclude whichever collection the homepage is actually displaying
      // (live parsha, or fallback to most recent when live is empty).
      if (
        displayed.comparableKey &&
        displayed.jewishYear === year &&
        toParshaComparableKey(r.parsha_key) === displayed.comparableKey
      ) {
        continue;
      }
      if (!yearMap.has(year)) yearMap.set(year, new Map());
      const pmap = yearMap.get(year)!;
      if (!pmap.has(r.parsha_key)) pmap.set(r.parsha_key, []);
      pmap.get(r.parsha_key)!.push({
        id: r.id,
        title: pdfDisplayTitle(r.title, tfttOriginalSeriesById(r.publication_id)?.title ?? canonical.get(r.id as string)?.name, r.publication_id),
        publisher: canonical.get(r.id as string)?.publisher ?? null,
        publication:
          tfttOriginalSeriesById(r.publication_id)?.title ?? canonical.get(r.id as string)?.name ??
          renameLegacySeriesText((r.publication as string | null) ?? null),
        subtitle: renameLegacySeriesText(standardizeCopy(r.subtitle)),
        summary_quick: renameLegacySeriesText(r.summary_quick),
        description: originalDescriptionFallback(r.publication_id, renameLegacySeriesText(standardizeCopy((r.description as string | null) ?? null))),
        audience: (r.audience as string | null) ?? null,
        format_type: (r.format_type as string | null) ?? null,
        content_type: (r.content_type as string | null) ?? null,
        page_count: typeof r.page_count === "number" ? r.page_count : null,
        badge: (r.badge as string | null) ?? null,
        thumb_url: pdfThumbUrl(r.id as string, (r.publication_id as string | null) ?? null, inventory.originalVersions.get(r.id)),
        created_at: r.created_at,
        publication_id: (r.publication_id as string | null) ?? null,
      });
    }
    const years: ArchiveYear[] = Array.from(yearMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, pmap]) => ({
        year,
        parshiyos: Array.from(pmap.entries())
          .map(([parshaKey, pdfs]) => {
            const latest = pdfs.reduce(
              (m, p) => (p.created_at > m ? p.created_at : m),
              pdfs[0].created_at,
            );
            const sortedPdfs = [...pdfs].sort(
              (a, b) => editorialSortValue(a.publication_id, orderFor(a.title)) - editorialSortValue(b.publication_id, orderFor(b.title)),
            );
            return {
              parshaKey,
              latest,
              pdfs: sortedPdfs.map(({ created_at: _c, publication_id: _p, ...rest }) => rest),
            };
          })
          .sort((a, b) => (a.latest < b.latest ? 1 : -1))
          .map(({ parshaKey, pdfs }) => ({ parshaKey, pdfs })),
      }));
    return { years };
  },
);

// ---------- Public: get a single PDF (signed URL + title) by id ----------
export type PublicPdf = {
  jewish_year?: number | null;
  id: string;
  title: string;
  publisher: string | null;
  subtitle: string | null;
  url: string;
  createdAt: string | null;
  updatedAt: string | null;
  weekOf: string | null;
  description: string | null;
  audience: string | null;
  format_type: string | null;
  page_count: number | null;
  badge: string | null;
  publication: string | null;
  parsha_key: string | null;
  thumb_url: string | null;
  summary_quick: string | null;
  summary_full: string | null;
  content_type?: string | null;
};

// Timeless publication-level covers, independent of each week's PDF title.
// Other publishers continue displaying the uploaded PDF's actual first page.
const PERMANENT_COVERS_BY_PUBLICATION_ID: Record<string, string> = {
  "0ba2f4bb-cd60-409b-b268-47ac4aae8c4f": "/publication-covers/torah-wellsprings-plaque-v2.jpg",
  "bd544c49-a810-478d-bf5c-38b94a81bc31": "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp",
};

export function pdfThumbUrl(id: string, publicationId?: string | null, version?: string): string | null {
  if (publicationId && PERMANENT_COVERS_BY_PUBLICATION_ID[publicationId]) {
    return PERMANENT_COVERS_BY_PUBLICATION_ID[publicationId];
  }
  const base = process.env.EXT_SUPABASE_URL || process.env.SUPABASE_URL;
  if (!base) return null;
  const original = `${base.replace(/\/$/, "")}/storage/v1/object/public/pdf-thumbs/${id}.png`;
  return version && /^[a-f0-9]{32}$/.test(version) ? `${original}?v=${version}` : original;
}

// Published editions only: permanent promotional artwork is served from the repository.
export const listOriginalEditions = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const admin = getSupabaseAdmin();
    const { readThumbnailInventory } = await import("@/lib/verified-thumbnails.server");
    const [{ data, error }, inventory] = await Promise.all([
      admin.from("pdfs")
        .select("id, parsha_key, jewish_year, publication_id, created_at")
        .eq("published", true)
        .in("publication_id", TFTT_ORIGINAL_EDITION_SERIES.map((s) => s.id))
        .order("created_at", { ascending: false })
        .limit(300),
      readThumbnailInventory(admin),
    ]);
    if (error) {
      console.error("listOriginalEditions error", error.message);
      throw new Error("Original editions temporarily unavailable");
    }
    const rows = (data as OriginalEditionRow[]) ?? [];
    // The shared cached inventory distinguishes missing PNGs from real ones;
    // on a storage outage preserve the previous original-URL behavior.
    const hasCover = (id: string) => inventory.originalIds === null || inventory.originalIds.has(id);
    const allGroups = groupOriginalEditions(rows, (id) => hasCover(id) ? pdfThumbUrl(id, null, inventory.originalVersions.get(id)) : null, 300);
    return {
      groups: allGroups.slice(0, 12),
      activeSeriesIds: activeOriginalSeriesIds(rows),
    };
  } catch (e) {
    console.error("listOriginalEditions failed", e instanceof Error ? e.message : e);
    throw new Error("Original editions temporarily unavailable");
  }
});

export const getPdfById = createServerFn({ method: "GET" })
  .inputValidator((input: { id: string }) =>
    z.object({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();
    // Try selecting the richest column set first (some columns may not exist in
    // all environments); fall back progressively to the base set.
    type PdfRow = {
      id: string;
      title: string;
      subtitle: string | null;
      file_path: string;
      published: boolean;
      created_at: string | null;
      week_of: string | null;
      updated_at?: string | null;
      description?: string | null;
      audience?: string | null;
      format_type?: string | null;
      page_count?: number | null;
      badge?: string | null;
      publication?: string | null;
      parsha_key?: string | null;
      jewish_year?: number | null;
      summary_quick?: string | null;
      summary_full?: string | null;
    };
    // Ladder degrades one optional column group at a time so a single missing
    // legacy column can't drop parsha_key/description from the response.
    // NOTE: updated_at does not exist on this table; keep it out of the base set.
    const selects = [
      "id, title, subtitle, file_path, published, created_at, week_of, description, audience, format_type, page_count, badge, publication, parsha_key, jewish_year, summary_quick, summary_full",
      "id, title, subtitle, file_path, published, created_at, week_of, description, audience, format_type, page_count, badge, publication, parsha_key, summary_quick, summary_full",
      "id, title, subtitle, file_path, published, created_at, week_of, description, audience, format_type, page_count, badge, publication, parsha_key, summary_quick",
      "id, title, subtitle, file_path, published, created_at, week_of, description, audience, format_type, page_count, badge, publication, parsha_key",
      "id, title, subtitle, file_path, published, created_at, week_of, description, audience, format_type, page_count, badge, parsha_key",
      "id, title, subtitle, file_path, published, created_at, week_of, description, parsha_key",
      "id, title, subtitle, file_path, published, created_at, week_of",
    ];
    let row: PdfRow | null = null;
    let resolved = false;
    for (const select of selects) {
      try {
        row = await retryPublicQuery<PdfRow>(
          () => admin.from("pdfs").select(select).eq("id", data.id).maybeSingle(),
          (event, kind, attempt) => weeklyDiagnostic(event, "reader_catalogue", kind, attempt),
          { attempts: 2, timeoutMs: 3000, budgetMs: 6500 },
        );
        resolved = true;
        break;
      } catch (error) {
        // Only a confirmed missing-column error may advance the legacy ladder.
        if (failureKind(error) !== "schema") break;
      }
    }
    if (!resolved) {
      // A failed lookup says nothing about whether this edition exists.
      throw new Error("This publication is temporarily unavailable. Please try again.");
    }
    if (!row || !row.published) {
      return { pdf: null as null | PublicPdf };
    }
    // Prefer the canonical publication name when the row is linked.
    let displayTitle = renameLegacySeriesText(row.title);
    let publisher: string | null = null;
    let publicationId: string | null = null;
    try {
      const link = await admin
        .from("pdfs")
        .select("publication_id")
        .eq("id", data.id)
        .maybeSingle();
      const pubId = (link.data as any)?.publication_id as string | null | undefined;
      publicationId = pubId ?? null;
      if (pubId) {
        const pub = await admin
          .from("publications")
          .select("name, publisher")
          .eq("id", pubId)
          .maybeSingle();
        const name = (pub.data as any)?.name as string | undefined;
        if (name) displayTitle = pdfDisplayTitle(row.title, tfttOriginalSeriesById(pubId)?.title ?? name, pubId);
        publisher = ((pub.data as any)?.publisher as string | null) ?? null;
      }
    } catch {
      /* pre-migration: keep pdfs.title */
    }
    const { readThumbnailInventory } = await import("@/lib/verified-thumbnails.server");
    const inventory = await readThumbnailInventory(admin);
    const { data: signed } = await admin.storage
      .from("pdfs")
      .createSignedUrl(row.file_path, 10 * 60);
    return {
      pdf: {
        id: row.id,
        title: displayTitle,
        publisher,
        subtitle: renameLegacySeriesText(standardizeCopy(row.subtitle)),

        url: signed?.signedUrl ?? "",
        createdAt: row.created_at ?? null,
        updatedAt: row.updated_at ?? null,
        weekOf: row.week_of ?? null,
        description: originalDescriptionFallback(publicationId, renameLegacySeriesText(standardizeCopy(row.description ?? null))),
        audience: row.audience ?? null,
        format_type: row.format_type ?? null,
        page_count: typeof row.page_count === "number" ? row.page_count : null,
        badge: row.badge ?? null,
        publication: renameLegacySeriesText(row.publication ?? null),
        parsha_key: row.parsha_key ?? null,
        thumb_url: pdfThumbUrl(row.id, publicationId, inventory.originalVersions.get(row.id)),
        jewish_year: row.jewish_year ?? null,
        summary_quick: renameLegacySeriesText(standardizeCopy(row.summary_quick ?? null)),
        summary_full: renameLegacySeriesText(standardizeCopy(row.summary_full ?? null)),
      } as PublicPdf,
    };
  });


// ---------- Public: live current parsha (Hebcal truth, ignores override) ----------
// The admin Weekly Upload Checklist uses this so it always tracks the actual
// current week's parsha and rolls forward automatically when the week changes,
// even if a stale display-override exists in settings.
export const getLiveCurrentParsha = createServerFn({ method: "GET" }).handler(async () => {
  try {
    // Shared resolver: Yom Tov is detected even with no `parashat` item.
    const data = await fetchHebcalShabbatData();
    const resolved = resolveReadingFromHebcal(data);
    const parshaKey = resolved.parshaKey;
    const displayLabel = resolved.label;

    let jewishYear: number | null = null;
    const items = data.items;
    const hdate =
      items.find((i) => i.hdate && i.date.slice(0, 10) === resolved.readingDate)?.hdate ??
      items.find((i) => i.hdate)?.hdate;
    if (hdate) {
      const m = hdate.match(/(\d{4,5})\s*$/);
      if (m) jewishYear = Number(m[1]);
    }
    if (!jewishYear) {
      const d = new Date();
      const month = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      jewishYear =
        d.getUTCFullYear() + 3760 + (month > 9 || (month === 9 && day >= 15) ? 1 : 0);
    }

    return { parshaKey, displayLabel, jewishYear, shabbosDate: resolved.readingDate };

  } catch (e) {
    console.error("getLiveCurrentParsha error", e);
    return { parshaKey: null, displayLabel: "Parshas Hashavua", jewishYear: null, shabbosDate: null };
  }
});

// ---------- Public: read parsha override ----------
// Returns the raw saved override plus whether it is still active for the
// current Hebcal week. The homepage should only use `override` when
// `isActive` is true; the admin UI displays the raw value regardless so
// the admin can see (and clear) a stale override.
export const getParshaOverride = createServerFn({ method: "GET" }).handler(async () => {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("settings")
    .select("parsha_override, updated_at")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    console.error("getParshaOverride error", error);
    return { override: null as string | null, isActive: false };
  }
  const override = (data?.parsha_override ?? null) as string | null;
  const updatedAt = (data?.updated_at ?? null) as string | null;
  if (!override) return { override: null, isActive: false };
  const shabbosDate = await fetchCurrentShabbosDate();
  const isActive = isOverrideCurrent(updatedAt, shabbosDate);
  return { override, isActive };
});

// Untrusted analytics context is optional; malformed tracking must never block signup.
const signupAttributionSchema = z.object({
  visitor_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  session_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  source_known: z.boolean(),
  path: z.string().max(256),
  utm_source: z.string().max(120).nullable(),
  utm_medium: z.string().max(120).nullable(),
  utm_campaign: z.string().max(120).nullable(),
  referrer_host: z.string().max(120).nullable(),
});

// Uploaded documents: bounded size and real PDF header before any storage write.
const MAX_PDF_BYTES = 60 * 1024 * 1024;
const MAX_PDF_BASE64_CHARS = Math.ceil(MAX_PDF_BYTES / 3) * 4 + 8;
function assertPdfBytes(buf: Buffer): void {
  if (buf.length < 8 || buf.length > MAX_PDF_BYTES) throw new Error("File must be a PDF under 60 MB.");
  if (buf.subarray(0, 1024).indexOf("%PDF-") === -1) throw new Error("File is not a valid PDF.");
}

// ---------- Public: subscribe email (unsubscribe-aware reactivation) ----------
export const subscribeEmail = createServerFn({ method: "POST" })
  .inputValidator((input: { email: string; source?: string; consent?: boolean; attribution?: unknown }) =>
    z
      .object({
        email: z.string().trim().email().max(254).regex(/^[^=+\-@\s]/, "Please enter a valid email."),
        source: z.string().max(64).optional(),
        consent: z.literal(true, { message: "Consent is required." }),
        attribution: z.unknown().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    if (!(await checkRateLimit(getRequest(), "subscribe"))) {
      return { ok: false as const, error: "Too many requests. Please try again in a minute." };
    }
    const admin = getSupabaseAdmin();
    const email = data.email.toLowerCase();
    const tag = `[subscribe:${email.slice(0, 2)}***@${email.split("@")[1] ?? "?"}]`;

    console.log(`${tag} start`);

    // An unsubscribed address is never re-added by an unverified public request.
    const { data: prior } = await admin
      .from("subscribers").select("id, active").eq("email", email).maybeSingle();
    if (prior && !prior.active) {
      console.log(`${tag} previously unsubscribed; not reactivated`);
      return {
        ok: false as const,
        error: "This address previously unsubscribed. Please contact us to resubscribe.",
      };
    }

    // 1) Sender.net is the source of truth for the mailing list and owns the
    //    welcome-email automation. If it fails we must not claim success.
    const { addSubscriberToSenderGroup } = await import("@/lib/sender.server");
    const sender = await addSubscriberToSenderGroup(email);
    if (!sender.ok) {
      console.error(`${tag} sender sync failed`, sender.reason, sender.status ?? "");
      return {
        ok: false as const,
        error: "We couldn't complete your subscription right now. Please try again.",
      };
    }

    // 2) Mirror locally (best effort — never fails the visitor's signup).
    const { data: existing } = await admin
      .from("subscribers")
      .select("id, active")
      .eq("email", email)
      .maybeSingle();

    if (existing) {
      // Already subscribed: nothing to change locally.
    } else {
      const context = signupAttributionSchema.safeParse(data.attribution);
      // Atomic local insert + acquisition snapshot. If the migration is absent
      // or tracking fails, preserve the existing best-effort subscriber mirror.
      let recorded = false;
      try {
        const result = await admin.rpc("record_website_subscriber_v1", {
          p_email: email,
          p_form_source: data.source ?? null,
          p_sender_already_subscribed: sender.alreadySubscribed,
          p_context: context.success ? context.data : null,
        });
        recorded = !result.error;
        if (result.error) console.warn("[subscribe] acquisition unavailable", result.error.code ?? "unknown");
      } catch {
        console.warn("[subscribe] acquisition unavailable");
      }
      if (!recorded) {
        let { error } = await admin.from("subscribers").insert({ email, source: data.source ?? null });
        if (error && /source/i.test(error.message ?? "")) {
          ({ error } = await admin.from("subscribers").insert({ email }));
        }
        if (error && !error.message.toLowerCase().includes("duplicate")) {
          console.error(`${tag} local mirror insert error`, error);
        }
      }
    }

    console.log(`${tag} synced to Sender.net (already=${sender.alreadySubscribed})`);

    // Owner notification: only a NEW subscription Sender.net accepted (not
    // "already subscribed", not a local reactivation). Idempotent per email
    // hash; time-boxed and never affects the visitor's response.
    if (!sender.alreadySubscribed && !existing) {
      const { notifyNewSubscriber } = await import("@/lib/notifications/dispatch.server");
      await Promise.race([
        notifyNewSubscriber(email, data.source ?? null),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    return {
      ok: true as const,
      error: null,
      welcomeEmailSent: false as const,
      alreadySubscribed: sender.alreadySubscribed,
    };
  });


// ---------- Public: active subscriber count ----------
export const getActiveSubscriberCount = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ count: number }> => {
    try {
      const admin = getSupabaseAdmin();
      const { count } = await admin
        .from("subscribers")
        .select("id", { count: "exact", head: true })
        .eq("active", true);
      return { count: count ?? 0 };
    } catch (e) {
      console.error("getActiveSubscriberCount error", e);
      return { count: 0 };
    }
  },
);

// ---------- Internal: welcome email for new subscribers ----------
// Best-effort: a send failure must NEVER break the subscribe flow.
// Returns a small status object so callers can log what happened without
// exposing secrets or full email addresses.
type WelcomeEmailResult =
  | { attempted: false; reason: "not_configured"; missing: string[] }
  | { attempted: true; ok: true; status: number }
  | { attempted: true; ok: false; status: number; errorSnippet: string }
  | { attempted: true; ok: false; status: 0; errorSnippet: string };


async function sendWelcomeEmailSafe(
  email: string,
  unsubscribeToken: string | null,
): Promise<WelcomeEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const rawFromAddress = process.env.EMAIL_FROM_ADDRESS;
  const fromAddress = rawFromAddress ? rawFromAddress.trim().toLowerCase() : rawFromAddress;
  const missing: string[] = [];
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!fromAddress) missing.push("EMAIL_FROM_ADDRESS");
  if (missing.length > 0) {
    console.warn(`[welcome-email] skipped: missing env ${missing.join(",")}`);
    return { attempted: false, reason: "not_configured", missing };
  }
  const configuredApiKey = apiKey as string;
  const configuredFromAddress = fromAddress as string;
  

  const SITE_URL = "https://torahforthetable.com";
  const unsubscribeUrl = unsubscribeToken
    ? `${SITE_URL}/unsubscribe/${unsubscribeToken}`
    : null;

  const subject = "Welcome to Torah for the Table";

  const textLines = [
    "Shalom and welcome to Torah for the Table.",
    "",
    "Thank you for subscribing. You're now on the list to receive our weekly Divrei Torah collection.",
    "",
    "Expect a new email each week, usually Thursday or Friday, with that week's Parshas resources ready for your Shabbos table.",
    "",
    unsubscribeUrl
      ? `You can unsubscribe anytime using the link at the bottom of any email, or directly here: ${unsubscribeUrl}`
      : "You can unsubscribe anytime using the link at the bottom of any email we send you.",
    "",
    "— Torah for the Table",
    SITE_URL,
  ];
  const text = textLines.join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ffffff;font-family:Georgia,'Times New Roman',serif;color:#2a1a0a;">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px;line-height:1.55;">
    <h1 style="font-size:22px;margin:0 0 16px;color:#5a3a1f;">Welcome to Torah for the Table</h1>
    <p style="margin:0 0 14px;">Shalom and welcome.</p>
    <p style="margin:0 0 14px;">Thank you for subscribing. You&rsquo;re now on the list to receive our weekly Divrei Torah collection.</p>
    <p style="margin:0 0 14px;">Expect a new email each week, usually <strong>Thursday or Friday</strong>, with that week&rsquo;s Parshas resources ready for your Shabbos table.</p>
    <p style="margin:0 0 14px;color:#55575d;font-size:13px;">
      You can unsubscribe anytime using the link at the bottom of any email we send you${unsubscribeUrl ? `, or directly <a href="${unsubscribeUrl}" style="color:#5a3a1f;">here</a>` : ""}.
    </p>
    <p style="margin:24px 0 0;">&mdash; Torah for the Table<br><a href="${SITE_URL}/" style="color:#5a3a1f;">${SITE_URL}</a></p>
  </div>
</body></html>`;

  const headers: Record<string, string> = {};
  if (unsubscribeToken) {
    headers["List-Unsubscribe"] = `<${SITE_URL}/api/unsubscribe/${unsubscribeToken}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  try {
    const resendPayload = {
      from: `Torah For The Table <${configuredFromAddress}>`,
      to: email,
      subject,
      html,
      text,
      ...(unsubscribeUrl ? { headers } : {}),
    };
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${configuredApiKey}`,
      },
      body: JSON.stringify(resendPayload),
    });
    const rawResponseBody = await res.text().catch(() => "");
    if (!res.ok) {
      const errText = rawResponseBody.slice(0, 200);
      console.error(
        `[welcome-email] failed from=${configuredFromAddress} status=${res.status} error=${errText}`,
      );
      return { attempted: true, ok: false, status: res.status, errorSnippet: errText };
    }
    let messageId: string | undefined;
    try {
      const parsed = JSON.parse(rawResponseBody) as { id?: string };
      messageId = parsed?.id;
    } catch {
      // ignore parse errors
    }
    console.log(
      `[welcome-email] sent from=${configuredFromAddress} status=${res.status} id=${messageId ?? "n/a"}`,
    );
    return { attempted: true, ok: true, status: res.status };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[welcome-email] network error: ${msg}`);
    return { attempted: true, ok: false, status: 0, errorSnippet: msg.slice(0, 200) };
  }
}



// ---------- Public: contact form submission ----------
export const submitContactMessage = createServerFn({ method: "POST" })
  .inputValidator((input: { name?: string; email: string; message: string }) =>
    z
      .object({
        name: z.string().trim().max(120).optional(),
        email: z.string().trim().email().max(254),
        message: z.string().trim().min(1, "Message is required").max(5000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    if (!(await checkRateLimit(getRequest(), "contact"))) {
      return { ok: false, error: "Too many requests. Please try again in a minute." };
    }
    const admin = getSupabaseAdmin();
    const { error } = await admin.from("contact_messages").insert({
      name: data.name && data.name.length > 0 ? data.name : null,
      email: data.email.toLowerCase(),
      message: data.message,
    });
    if (error) {
      console.error("submitContactMessage error", error);
      return { ok: false, error: "Could not send your message. Please try again." };
    }
    return { ok: true, error: null };
  });

// ---------- Helper: verify user is admin from access token ----------
// This is the ONLY authorization boundary for every admin-only action in
// this file - every server function uses the service-role Supabase client,
// which bypasses Row-Level Security entirely, so RLS is never a live
// enforcement layer here. (There is a separate, unused has_role()/
// user_roles/RLS-policy system defined in supabase_migration.sql from an
// earlier design - it is not read by this function or by anything else in
// the app. Do not assume it is what's gating admin access.)
async function requireAdmin(accessToken: string | null) {
  if (!accessToken) throw new Error("Not authenticated");
  // The user signs in against the Lovable Cloud Supabase project, so validate
  // the token there (not the external "torah-by-the-table" project).
  const { createClient } = await import("@supabase/supabase-js");
  const cloudUrl = process.env.SUPABASE_URL;
  const cloudKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!cloudUrl || !cloudKey) throw new Error("Server misconfigured: SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY missing");
  const cloud = createClient(cloudUrl, cloudKey, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data: userData, error: uErr } = await cloud.auth.getUser(accessToken);
  if (uErr || !userData?.user) throw new Error("Not authenticated");
  const email = (userData.user.email ?? "").toLowerCase();
  const allow = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!email || !allow.includes(email)) throw new Error("Forbidden");
  return { userId: userData.user.id, email };
}

// ---------- Admin: check role ----------
export const checkIsAdmin = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      await requireAdmin(data.accessToken);
      return { isAdmin: true };
    } catch {
      return { isAdmin: false };
    }
  });

// ---------- Admin: list ALL pdfs ----------
export const adminListPdfs = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    // Prefer the canonical FK (publication_id) when the column exists; every
    // select below is a graceful fallback for older schemas.
    const withFk = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type, primary_category, tags, publication, publication_id, description, audience, format_type, page_count, badge, featured_slot")
      .order("created_at", { ascending: false });
    if (!withFk.error) return { pdfs: withFk.data ?? [] };
    const withSlot = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type, primary_category, tags, publication, description, audience, format_type, page_count, badge, featured_slot")
      .order("created_at", { ascending: false });
    if (!withSlot.error) return { pdfs: withSlot.data ?? [] };

    const withMeta = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type, primary_category, tags, publication, description, audience, format_type, page_count, badge")
      .order("created_at", { ascending: false });
    if (!withMeta.error) return { pdfs: withMeta.data ?? [] };
    const withPub = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type, primary_category, tags, publication")
      .order("created_at", { ascending: false });
    if (!withPub.error) return { pdfs: withPub.data ?? [] };
    const withCats = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type, primary_category, tags")
      .order("created_at", { ascending: false });
    if (!withCats.error) return { pdfs: withCats.data ?? [] };
    const fb = await admin
      .from("pdfs")
      .select("id, parsha_key, title, subtitle, file_path, published, jewish_year, created_at, summary_quick, content_type")
      .order("created_at", { ascending: false });
    if (fb.error) throw new Error(fb.error.message);
    return { pdfs: fb.data ?? [] };
  });

// ---------- Admin: generate/regenerate summary via external edge function ----------
export const adminGenerateSummary = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const serviceKey =
      process.env.EXT_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) {
      return { ok: false as const, error: "Missing EXT_SUPABASE_SERVICE_ROLE_KEY" };
    }
    const extBase = process.env.EXT_SUPABASE_URL || process.env.SUPABASE_URL;
    if (!extBase) {
      return { ok: false as const, error: "Missing EXT_SUPABASE_URL" };
    }
    const url = `${extBase.replace(/\/$/, "")}/functions/v1/generate-summary`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({ id: data.id }),
        signal: controller.signal,
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false as const, error: `Non-JSON response (${res.status}): ${text.slice(0, 300)}` };
      }
      if (!res.ok || json?.error) {
        return { ok: false as const, error: json?.error ?? `Edge function error ${res.status}` };
      }
      const saved = json?.saved ?? {};
      return {
        ok: true as const,
        id: json?.id ?? data.id,
        summary_quick: (saved.summary_quick ?? null) as string | null,
        content_type: (saved.content_type ?? null) as string | null,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "unknown error";
      return { ok: false as const, error: msg };
    } finally {
      clearTimeout(timeout);
    }
  });

// ---------- Admin: upload PDF (base64) + insert row ----------
export const adminUploadPdf = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    parshaKey: string;
    title: string;
    subtitle: string | null;
    published: boolean;
    fileName: string;
    fileBase64: string;
    jewishYear: number;
    publicationId?: string | null;
    primaryCategory?: string | null;
    publication?: string | null;
    tags?: string[] | null;
    description?: string | null;
    audience?: string | null;
    formatType?: string | null;
    pageCount?: number | null;
    badge?: string | null;
    featuredSlot?: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        parshaKey: z.string().min(1).max(120),
        title: z.string().min(1).max(300),
        subtitle: z.string().max(500).nullable(),
        published: z.boolean(),
        fileName: z.string().min(1).max(255),
        fileBase64: z.string().min(10).max(MAX_PDF_BASE64_CHARS),
        jewishYear: z.number().int().min(5000).max(7000),
        publicationId: z.string().uuid().nullable().optional(),
        primaryCategory: z.enum(["kids", "family", "in_depth", "reference"]).nullable().optional(),
        publication: z.enum(["tftt_original", "mikaamcha", "peninei_mechkerei"]).nullable().optional(),
        tags: z.array(z.string().min(1).max(60)).max(20).nullable().optional(),
        description: z.string().max(500).nullable().optional(),
        audience: z.enum(["Adults", "Families", "Children"]).nullable().optional(),
        formatType: z.enum(FORMAT_TYPE_OPTIONS).nullable().optional(),
        pageCount: z.number().int().min(0).max(10000).nullable().optional(),
        badge: z.enum(["Recommended", "Quick Read", "Kids' Pick"]).nullable().optional(),
        featuredSlot: z.enum(["children", "family", "quickest", "deeper"]).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { userId, email } = await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const associationError = originalPublicationError(data.title, data.publicationId);
    if (associationError) throw new Error(associationError);
    if (data.published) {
      const qualityError = publicationQualityError({
        title: data.title, parsha_key: data.parshaKey, jewish_year: data.jewishYear,
        audience: data.audience, format_type: data.formatType, description: data.description,
      }, false);
      if (qualityError) throw new Error(qualityError);
    }
    if (data.publicationId) {
      const { data: selected, error } = await admin.from("publications").select("id, active").eq("id", data.publicationId).maybeSingle();
      if (error || !selected?.active) throw new Error("The selected publication could not be verified. Select an active publication before uploading.");
    }
    let createdBy: string | null = null;
    try {
      const { data: authUsers } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const users = authUsers?.users ?? [];
      createdBy =
        users.find((u: any) => u.id === userId)?.id ??
        users.find((u: any) => ((u.email as string | undefined) ?? "").toLowerCase() === email)?.id ??
        null;
    } catch {
      createdBy = null;
    }

    // Universal duplicate guard: block if a PDF already exists for the same
    // parsha + jewish year + source/checklist placement (matched by normalized title).
    const incomingTitleKey = data.title.trim().replace(/\s+/g, " ").toLowerCase();
    const incomingParshaKey = toParshaComparableKey(data.parshaKey);
    const { data: existingRows, error: dupQueryErr } = await admin
      .from("pdfs")
      .select("id, parsha_key, title, jewish_year")
      .eq("jewish_year", data.jewishYear);
    if (dupQueryErr) throw new Error(`Duplicate check failed: ${dupQueryErr.message}`);
    const duplicate = (existingRows ?? []).find(
      (r: any) =>
        toParshaComparableKey(r.parsha_key as string) === incomingParshaKey &&
        ((r.title as string) ?? "").trim().replace(/\s+/g, " ").toLowerCase() ===
          incomingTitleKey,
    );
    if (duplicate) {
      throw new Error(
        "A file is already uploaded for this placement. Delete the existing one first if you want to replace it.",
      );
    }

    const safeName = data.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${data.parshaKey.replace(/[^a-zA-Z0-9._-]/g, "_")}/${Date.now()}_${safeName}`;
    // Store the original PDF without lossy rewriting. Compression candidates
    // are generated only on explicit admin request and never published automatically.
    const buf = Buffer.from(data.fileBase64, "base64");
    assertPdfBytes(buf);
    // Page count is always derived from the uploaded PDF itself.
    let derivedPageCount: number | null = null;
    try {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.load(new Uint8Array(buf), {
        updateMetadata: false,
        ignoreEncryption: true,
      });
      derivedPageCount = doc.getPageCount();
    } catch {
      derivedPageCount = null;
    }
    const finalPageCount = derivedPageCount ?? data.pageCount ?? null;
    if (data.published) {
      const qualityError = publicationQualityError({
        title: data.title, parsha_key: data.parshaKey, jewish_year: data.jewishYear,
        audience: data.audience, format_type: data.formatType, description: data.description,
        page_count: derivedPageCount,
      });
      if (qualityError) throw new Error(qualityError);
    }
    const { error: upErr } = await admin.storage
      .from("pdfs")
      .upload(path, buf, { contentType: "application/pdf", upsert: false });
    if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
    const { publicationForTitle } = await import("@/lib/badges");
    const autoPublication = publicationForTitle(data.title);
    const newId = crypto.randomUUID();
    const insertRow: Record<string, unknown> = {
      id: newId,
      parsha_key: data.parshaKey,
      title: data.title,
      subtitle: data.subtitle,
      file_path: path,
      published: data.published,
      jewish_year: data.jewishYear,
      created_by: createdBy,
    };
    if (data.publicationId) insertRow.publication_id = data.publicationId;
    if (data.primaryCategory) insertRow.primary_category = data.primaryCategory;
    const finalPublication = data.publication ?? autoPublication;
    if (finalPublication) insertRow.publication = finalPublication;
    if (data.tags && data.tags.length > 0) insertRow.tags = data.tags;
    if (data.description !== undefined && data.description !== null) insertRow.description = data.description;
    if (data.audience !== undefined && data.audience !== null) insertRow.audience = data.audience;
    if (data.formatType !== undefined && data.formatType !== null) insertRow.format_type = data.formatType;

    if (finalPageCount !== null) insertRow.page_count = finalPageCount;
    if (data.badge !== undefined && data.badge !== null) insertRow.badge = data.badge;
    if (data.featuredSlot !== undefined && data.featuredSlot !== null)
      insertRow.featured_slot = data.featuredSlot;

    // publication_id is identity, never optional metadata that a retry may discard.
    // Never silently discard required metadata on a published insert.
    const metaKeys = data.published
      ? ["badge", "featured_slot"] as const
      : ["description", "audience", "format_type", "page_count", "badge", "featured_slot"] as const;
    const tryInsert = async (row: Record<string, unknown>) => (await admin.from("pdfs").insert(row)).error;
    let currentRow: Record<string, unknown> = { ...insertRow };
    let insErr = await tryInsert(currentRow);
    // If any metadata column is missing on the DB, retry stripping the offending column(s).
    while (insErr) {
      const offending = metaKeys.find((k) => new RegExp(`\\b${k}\\b`, "i").test(insErr!.message) && k in currentRow);
      if (!offending) break;
      delete currentRow[offending];
      insErr = await tryInsert(currentRow);
    }
    if (insErr && /\bpublication\b/i.test(insErr.message) && "publication" in currentRow) {
      // Legacy display category only; preserve publication_id in every retry.
      const { publication: _p, ...fallback } = currentRow;
      insErr = await tryInsert(fallback);
    }
    if (insErr) {
      await admin.storage.from("pdfs").remove([path]);
      throw new Error(`DB insert failed: ${insErr.message}`);
    }
    if (data.published) warmPdfEdgeCache(newId);
    catalogueCooldowns.clear();
    // Return the stored published status so the admin UI can confirm the
    // actual outcome instead of assuming it from the request.
    return { ok: true, id: newId, published: data.published };
  });

// ---------- Admin: store first-page thumbnail for a PDF row ----------
// The image is rendered in the admin browser (pdf.js) and stored in the public
// `pdf-thumbs` bucket as `<pdf id>.png`, overwriting any previous preview.
export const adminUploadPdfThumb = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string; pngBase64: string; smallWebpBase64?: string | null }) =>
    z
      .object({
        accessToken: z.string().min(10),
        id: z.string().uuid(),
        pngBase64: z.string().min(10).max(6000000),
        smallWebpBase64: z.string().min(10).max(200000).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const buf = Buffer.from(data.pngBase64, "base64");
    if (buf.length < 24 || buf.length > 4 * 1024 * 1024 ||
        !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      return { ok: false, error: "Invalid PNG thumbnail.", smallStored: false };
    }
    const { error } = await admin.storage
      .from("pdf-thumbs")
      .upload(`${data.id}.png`, buf, { contentType: "image/png", upsert: true, cacheControl: "0" });
    if (error) {
      console.error("adminUploadPdfThumb error", error);
      return { ok: false, error: error.message };
    }
    // Immutable version is the original's storage ETag. Old versions are kept,
    // but inventory eligibility compares the CURRENT original, so never stale.
    let smallStored = false;
    try {
      if (data.smallWebpBase64) {
        const small = Buffer.from(data.smallWebpBase64, "base64");
        if (small.length <= 24576 && small.toString("ascii", 0, 4) === "RIFF" && small.toString("ascii", 8, 12) === "WEBP") {
          const { createHash } = await import("node:crypto");
          const { derivativePath } = await import("@/lib/verified-thumbnails");
          const version = createHash("md5").update(buf).digest("hex");
          const result = await admin.storage.from("pdf-thumbs").upload(derivativePath(data.id, version), small, {
            contentType: "image/webp", upsert: false, cacheControl: "31536000",
          });
          smallStored = !result.error;
        }
      }
    } catch {
      smallStored = false;
    }
    const { clearVerifiedThumbnailCache } = await import("@/lib/verified-thumbnails.server");
    clearVerifiedThumbnailCache();
    return { ok: true, error: null, smallStored };
  });


// ---------- Admin: update PDF metadata (category, publication, tags, title/subtitle) ----------
export const adminUpdatePdfMeta = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    id: string;
    title?: string;
    publicationId?: string | null;
    subtitle?: string | null;
    primaryCategory?: string | null;
    publication?: string | null;
    tags?: string[] | null;
    description?: string | null;
    audience?: string | null;
    formatType?: string | null;
    pageCount?: number | null;
    badge?: string | null;
    featuredSlot?: string | null;
    contentType?: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        id: z.string().uuid(),
        title: z.string().min(1).max(300).optional(),
        publicationId: z.string().uuid().nullable().optional(),
        subtitle: z.string().max(500).nullable().optional(),
        primaryCategory: z.enum(["kids", "family", "in_depth", "reference"]).nullable().optional(),
        publication: z.enum(["tftt_original", "mikaamcha", "peninei_mechkerei"]).nullable().optional(),
        tags: z.array(z.string().min(1).max(60)).max(20).nullable().optional(),
        description: z.string().max(500).nullable().optional(),
        audience: z.enum(["Adults", "Families", "Children"]).nullable().optional(),
        formatType: z.enum(FORMAT_TYPE_OPTIONS).nullable().optional(),
        pageCount: z.number().int().min(0).max(10000).nullable().optional(),
        badge: z.enum(["Recommended", "Quick Read", "Kids' Pick"]).nullable().optional(),
        featuredSlot: z.enum(["children", "family", "quickest", "deeper"]).nullable().optional(),
        contentType: z
          .enum([
            "Questions & Answers",
            "Brief Insights",
            "Stories",
            "Parsha Essays",
            "Halacha",
            "In-Depth",
            "Mixed Collection",
          ])
          .nullable()
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const update: Record<string, unknown> = {};
    if (data.title !== undefined || data.publicationId !== undefined) {
      const { data: current, error } = await admin.from("pdfs").select("title, publication_id").eq("id", data.id).maybeSingle();
      if (error || !current) throw new Error("Could not verify the existing publication association.");
      const next = { title: data.title ?? current.title, publication_id: data.publicationId !== undefined ? data.publicationId : current.publication_id };
      const associationError = originalPublicationEditError(current, next);
      if (associationError) throw new Error(associationError);
    }
    if (data.title !== undefined) update.title = data.title;
    if (data.publicationId !== undefined) update.publication_id = data.publicationId;
    if (data.subtitle !== undefined) update.subtitle = data.subtitle;
    if (data.primaryCategory !== undefined) update.primary_category = data.primaryCategory;
    if (data.publication !== undefined) update.publication = data.publication;
    if (data.tags !== undefined) update.tags = data.tags;
    if (data.description !== undefined) update.description = data.description;
    if (data.audience !== undefined) update.audience = data.audience;
    if (data.formatType !== undefined) update.format_type = data.formatType;
    if (data.pageCount !== undefined) update.page_count = data.pageCount;
    if (data.badge !== undefined) update.badge = data.badge;
    if (data.featuredSlot !== undefined) update.featured_slot = data.featuredSlot;
    if (data.contentType !== undefined) update.content_type = data.contentType;
    if (Object.keys(update).length === 0) return { ok: true };
    const { data: existing, error: existingError } = await admin.from("pdfs")
      .select("published, title, parsha_key, jewish_year, audience, format_type, description, page_count")
      .eq("id", data.id).maybeSingle();
    if (existingError || !existing) throw new Error("Could not verify the existing PDF metadata.");
    if (existing.published) {
      const qualityError = publishedMetadataEditError(existing, { ...existing, ...update });
      if (qualityError) throw new Error(qualityError);
    }
    // Never silently discard an explicitly requested required field or association.
    const metaKeys = ["badge", "publication", "featured_slot"] as const;
    let current: Record<string, unknown> = { ...update };
    let { error } = await admin.from("pdfs").update(current).eq("id", data.id);
    while (error) {
      const offending = metaKeys.find((k) => new RegExp(`\\b${k}\\b`, "i").test(error!.message) && k in current);
      if (!offending) break;
      delete current[offending];
      if (Object.keys(current).length === 0) { error = null as any; break; }
      ({ error } = await admin.from("pdfs").update(current).eq("id", data.id));
    }
    if (error) throw new Error(error.message);
    catalogueCooldowns.clear();
    return { ok: true };
  });

// ---------- Admin: replace PDF file on existing row ----------
export const adminReplacePdfFile = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    id: string;
    fileName: string;
    fileBase64: string;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        id: z.string().uuid(),
        fileName: z.string().min(1).max(255),
        fileBase64: z.string().min(10).max(MAX_PDF_BASE64_CHARS),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: row, error: rowErr } = await admin
      .from("pdfs")
      .select("id, parsha_key, file_path, published")
      .eq("id", data.id)
      .maybeSingle();
    if (rowErr) throw new Error(rowErr.message);
    if (!row) throw new Error("PDF row not found");
    const safeName = data.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${row.parsha_key.replace(/[^a-zA-Z0-9._-]/g, "_")}/${Date.now()}_${safeName}`;
    // Preserve the supplied replacement bytes; no automatic recompression.
    const buf = Buffer.from(data.fileBase64, "base64");
    assertPdfBytes(buf);
    const { error: upErr } = await admin.storage
      .from("pdfs")
      .upload(path, buf, { contentType: "application/pdf", upsert: false });
    if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
    const { error: updErr } = await admin
      .from("pdfs")
      .update({ file_path: path })
      .eq("id", data.id);
    if (updErr) {
      await admin.storage.from("pdfs").remove([path]);
      throw new Error(`DB update failed: ${updErr.message}`);
    }
    if (row.file_path && row.file_path !== path) {
      await admin.storage.from("pdfs").remove([row.file_path]);
    }
    await purgePdfEdgeCache(data.id);
    if (row.published) warmPdfEdgeCache(data.id);
    catalogueCooldowns.clear();
    return { ok: true, file_path: path };
  });

// ---------- Admin: generate a PDF compression candidate for offline review ----------
// This endpoint never writes to storage or the catalogue. The administrator
// can compare the candidate with the original before using the ordinary
// replacement workflow. JPEG recompression is lossy and a smaller file alone
// is not evidence that scanned Hebrew lettering or illustrations are intact.
export const adminRecompressExistingPdf = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: row, error: rowErr } = await admin
      .from("pdfs")
      .select("file_path")
      .eq("id", data.id)
      .maybeSingle();
    if (rowErr) throw new Error(rowErr.message);
    if (!row?.file_path) throw new Error("PDF file not found");
    const { data: blob, error: dlErr } = await admin.storage.from("pdfs").download(row.file_path);
    if (dlErr || !blob) throw new Error(`Download failed: ${dlErr?.message ?? "unknown"}`);
    // Bound the memory and response size of this optional review operation.
    if (blob.size > 8 * 1024 * 1024) throw new Error("PDF too large for an online compression preview; optimize a local copy instead.");
    const originalBuf = Buffer.from(await blob.arrayBuffer());
    const optimizedBuf = await optimizePdfForStorage(originalBuf);
    if (optimizedBuf.length > originalBuf.length * 0.97) {
      return { ok: true as const, changed: false as const, originalBytes: originalBuf.length, newBytes: originalBuf.length };
    }
    const { PDFDocument } = await import("pdf-lib");
    const originalDoc = await PDFDocument.load(new Uint8Array(originalBuf), { updateMetadata: false });
    const candidateDoc = await PDFDocument.load(new Uint8Array(optimizedBuf), { updateMetadata: false });
    if (originalDoc.getPageCount() !== candidateDoc.getPageCount()) throw new Error("Candidate page count differs; original kept.");
    const originalPages = originalDoc.getPages();
    const candidatePages = candidateDoc.getPages();
    const geometry = (page: (typeof originalPages)[number]) => JSON.stringify([page.getMediaBox(), page.getCropBox(), page.getRotation()]);
    if (originalPages.some((page, index) => geometry(page) !== geometry(candidatePages[index]))) {
      throw new Error("Candidate page geometry differs; original kept.");
    }
    return {
      ok: true as const,
      changed: true as const,
      originalBytes: originalBuf.length,
      newBytes: optimizedBuf.length,
      candidateBase64: optimizedBuf.toString("base64"),
    };
  });

// ---------- Admin: toggle published ----------
export const adminTogglePublished = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string; published: boolean }) =>
    z
      .object({
        accessToken: z.string().min(10),
        id: z.string().uuid(),
        published: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    if (data.published) {
      const { data: row, error } = await admin.from("pdfs").select("title, publication_id, parsha_key, jewish_year, audience, format_type, description, page_count").eq("id", data.id).maybeSingle();
      if (error || !row) throw new Error("Could not verify the publication metadata before publishing.");
      const associationError = originalPublicationError(row.title, row.publication_id);
      if (associationError) throw new Error(associationError);
      const qualityError = publicationQualityError(row);
      if (qualityError) throw new Error(qualityError);
    }
    const { error } = await admin.from("pdfs").update({ published: data.published }).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (!data.published) {
      // A cached "published" response must not keep being served after
      // an admin deliberately pulls a PDF.
      await purgePdfEdgeCache(data.id);
    } else {
      // Warm the edge cache the moment a PDF goes live, so the first real
      // reader in each region gets an instant hit instead of paying the
      // cold lookup+storage-read cost themselves.
      warmPdfEdgeCache(data.id);
    }
    catalogueCooldowns.clear();
    return { ok: true };
  });

// ---------- Admin: bulk publish a set of PDFs ----------
export const adminBulkPublish = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; ids: string[] }) =>
    z
      .object({
        accessToken: z.string().min(10),
        ids: z.array(z.string().uuid()).min(1).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: rows, error: readError } = await admin.from("pdfs").select("id, title, publication_id, parsha_key, jewish_year, audience, format_type, description, page_count").in("id", data.ids);
    if (readError || !rows || rows.length !== new Set(data.ids).size) throw new Error("Could not verify every publication before bulk publishing.");
    for (const row of rows) {
      const associationError = originalPublicationError(row.title, row.publication_id);
      if (associationError) throw new Error(associationError);
      const qualityError = publicationQualityError(row);
      if (qualityError) throw new Error(`${row.title}: ${qualityError}`);
    }
    const { error } = await admin
      .from("pdfs")
      .update({ published: true })
      .in("id", data.ids);
    if (error) throw new Error(error.message);
    for (const id of data.ids) warmPdfEdgeCache(id);
    catalogueCooldowns.clear();
    return { ok: true, count: data.ids.length };
  });

// ---------- Admin: delete pdf ----------
export const adminDeletePdf = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: row } = await admin.from("pdfs").select("file_path").eq("id", data.id).maybeSingle();
    if (row?.file_path) {
      await admin.storage.from("pdfs").remove([row.file_path]);
    }
    const { error } = await admin.from("pdfs").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await purgePdfEdgeCache(data.id);
    catalogueCooldowns.clear();
    return { ok: true };
  });

// ---------- Admin: set parsha override ----------
export const adminSetParshaOverride = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; override: string | null; confirmedReadingDate?: string | null }) =>
    z
      .object({
        accessToken: z.string().min(10),
        override: z.string().max(120).nullable(),
        confirmedReadingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const reading = data.override?.trim()
      ? resolveReadingFromHebcal(await fetchHebcalShabbatData())
      : null;
    const override = validateParshaOverride(data.override, reading?.parshaKey ?? null, reading?.readingDate ?? null, data.confirmedReadingDate);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("settings")
      .update({ parsha_override: override, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Admin: list subscribers ----------
export const adminListSubscribers = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: rows, error } = await admin
      .from("subscribers")
      .select("id, email, created_at, source, subscriber_acquisition(attribution_method,first_channel,conversion_channel,conversion_utm_campaign,visitor_status,sender_already_subscribed,seconds_from_first_visit,signup_publication_path,last_publication_id)")
      .order("created_at", { ascending: false });
    if (error) {
      // Keep the independent subscriber list usable before migration or during an
      // attribution outage. Undefined acquisition is displayed as unavailable.
      console.warn("[admin subscribers] acquisition unavailable", error.code ?? "unknown");
      const basic = await admin.from("subscribers").select("id, email, created_at, source")
        .order("created_at", { ascending: false });
      if (basic.error) throw new Error(basic.error.message);
      return { subscribers: basic.data ?? [] };
    }
    const enriched = (rows ?? []).map((row: any) => {
      const { subscriber_acquisition, ...subscriber } = row;
      const acquisition = Array.isArray(subscriber_acquisition) ? subscriber_acquisition[0] : subscriber_acquisition;
      return { ...subscriber, acquisition: acquisition ?? null };
    });
    // Prefer the publication where the form was submitted; otherwise use
    // the last recorded publication action. Never fail subscriber loading on titles.
    const publicationId = (row: any): string | undefined => {
      const id = row.acquisition?.signup_publication_path?.split("/").pop() ?? row.acquisition?.last_publication_id;
      return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : undefined;
    };
    const ids = Array.from(new Set<string>(enriched.map(publicationId).filter((id: string | undefined): id is string => Boolean(id))));
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      try {
        const { data: pdfs } = await admin.from("pdfs").select("id,title").in("id", ids.slice(i, i + 100));
        for (const pdf of pdfs ?? []) titles.set(pdf.id, pdf.title);
      } catch { /* best effort */ }
    }
    return { subscribers: enriched.map((row: any) => ({
      ...row, acquisition: row.acquisition ? { ...row.acquisition, publication_title: titles.get(publicationId(row) ?? "") ?? null } : null,
    })) };
  });

// ---------- Admin: delete subscribers by id (single or bulk) ----------
export const adminDeleteSubscribers = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; ids: string[] }) =>
    z
      .object({
        accessToken: z.string().min(10),
        ids: z.array(z.string().uuid()).min(1).max(1000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error, count } = await admin
      .from("subscribers")
      .delete({ count: "exact" })
      .in("id", data.ids);
    if (error) throw new Error(error.message);
    return { ok: true, deleted: count ?? 0 };
  });

// ---------- Admin: list weekly skips for parsha+year ----------
export const adminListWeeklySkips = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; parshaKey: string; jewishYear: number }) =>
    z
      .object({
        accessToken: z.string().min(10),
        parshaKey: z.string().min(1).max(120),
        jewishYear: z.number().int().min(5000).max(7000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: rows, error } = await admin
      .from("weekly_skips")
      .select("title_key")
      .eq("parsha_key", data.parshaKey)
      .eq("jewish_year", data.jewishYear);
    if (error) throw new Error(error.message);
    return { titleKeys: (rows ?? []).map((r: any) => r.title_key as string) };
  });

// ---------- Admin: add a weekly skip ----------
export const adminAddWeeklySkip = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    parshaKey: string;
    titleKey: string;
    jewishYear: number;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        parshaKey: z.string().min(1).max(120),
        titleKey: z.string().min(1).max(300),
        jewishYear: z.number().int().min(5000).max(7000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { userId } = await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("weekly_skips")
      .insert({
        parsha_key: data.parshaKey,
        title_key: data.titleKey.toLowerCase(),
        jewish_year: data.jewishYear,
        created_by: userId,
      });
    if (error && !error.message.toLowerCase().includes("duplicate")) {
      throw new Error(error.message);
    }
    return { ok: true };
  });

// ---------- Public: list active checklist source titles (ordered) ----------
export const listChecklistSources = createServerFn({ method: "GET" }).handler(async () => {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("checklist_sources")
    .select("title")
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  if (error) {
    console.error("listChecklistSources error", error);
    return { titles: [] as string[] };
  }
  return { titles: (data ?? []).map((r: any) => r.title as string) };
});

// ---------- Admin: list ALL checklist sources ----------
export const adminListChecklistSources = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const withFk = await admin
      .from("checklist_sources")
      .select("id, title, active, sort_order, created_at, publication_id")
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true });
    if (!withFk.error) return { sources: withFk.data ?? [] };
    const { data: rows, error } = await admin
      .from("checklist_sources")
      .select("id, title, active, sort_order, created_at")
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true });
    if (error) throw new Error(error.message);
    return { sources: rows ?? [] };

  });

// ---------- Admin: add checklist source ----------
export const adminAddChecklistSource = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    title: string;
    sortOrder: number;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        title: z.string().min(1).max(200),
        sortOrder: z.number().int().min(0).max(100000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("checklist_sources")
      .insert({ title: data.title.trim(), sort_order: data.sortOrder, active: true });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Admin: update checklist source (title / active / sort_order) ----------
export const adminUpdateChecklistSource = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    id: string;
    title?: string;
    active?: boolean;
    sortOrder?: number;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        id: z.string().uuid(),
        title: z.string().min(1).max(200).optional(),
        active: z.boolean().optional(),
        sortOrder: z.number().int().min(0).max(100000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const patch: Record<string, unknown> = {};
    if (data.title !== undefined) patch.title = data.title.trim();
    if (data.active !== undefined) patch.active = data.active;
    if (data.sortOrder !== undefined) patch.sort_order = data.sortOrder;
    if (Object.keys(patch).length === 0) return { ok: true };
    const { error } = await admin.from("checklist_sources").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Admin: delete checklist source ----------
export const adminDeleteChecklistSource = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin.from("checklist_sources").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Admin: list contact messages ----------
export const adminListContactMessages = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: rows, error } = await admin
      .from("contact_messages")
      .select("id, name, email, message, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { messages: rows ?? [] };
  });

// ---------- Admin: delete a contact message ----------
export const adminDeleteContactMessage = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin.from("contact_messages").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Public: read announcement banner ----------
export type AnnouncementBanner = {
  enabled: boolean;
  text: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
};

export const getAnnouncementBanner = createServerFn({ method: "GET" }).handler(
  async (): Promise<AnnouncementBanner> => {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("settings")
      .select("announcement_enabled, announcement_text, announcement_link_url, announcement_link_label")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) {
      return { enabled: false, text: null, linkUrl: null, linkLabel: null };
    }
    return {
      enabled: Boolean(data.announcement_enabled),
      text: (data.announcement_text ?? null) as string | null,
      linkUrl: (data.announcement_link_url ?? null) as string | null,
      linkLabel: (data.announcement_link_label ?? null) as string | null,
    };
  },
);

// ---------- Admin: update announcement banner ----------
export const adminSetAnnouncementBanner = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    enabled: boolean;
    text: string | null;
    linkUrl: string | null;
    linkLabel: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        enabled: z.boolean(),
        text: z.string().trim().max(500).nullable(),
        linkUrl: z.string().trim().url().max(500).nullable().or(z.literal("").transform(() => null)),
        linkLabel: z.string().trim().max(120).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("settings")
      .update({
        announcement_enabled: data.enabled,
        announcement_text: data.text && data.text.length > 0 ? data.text : null,
        announcement_link_url: data.linkUrl && data.linkUrl.length > 0 ? data.linkUrl : null,
        announcement_link_label: data.linkLabel && data.linkLabel.length > 0 ? data.linkLabel : null,
      })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Public: read Thursday progress meter ----------
export type ThursdayProgress = {
  fillStep: 0 | 25 | 50 | 75 | 95 | 100;
  eta: string | null;
};

export const getThursdayProgress = createServerFn({ method: "GET" }).handler(
  async (): Promise<ThursdayProgress> => {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("settings")
      .select("progress_fill_step, progress_eta")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) {
      return { fillStep: 25, eta: null };
    }
    const rawStep = Number(data.progress_fill_step);
    const fillStep = ([0, 25, 50, 75, 95, 100] as const).includes(rawStep as any)
      ? (rawStep as 0 | 25 | 50 | 75 | 95 | 100)
      : 25;
    return {
      fillStep,
      eta: (data.progress_eta ?? null) as string | null,
    };
  },
);

// ---------- Admin: update Thursday progress meter ----------
export const adminSetThursdayProgress = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    fillStep: 0 | 25 | 50 | 75 | 95 | 100;
    eta: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        fillStep: z.union([
          z.literal(0),
          z.literal(25),
          z.literal(50),
          z.literal(75),
          z.literal(95),
          z.literal(100),
        ]),
        eta: z.string().trim().datetime({ offset: true }).nullable()
          .or(z.literal("").transform(() => null)),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("settings")
      .update({
        progress_fill_step: data.fillStep,
        progress_eta: bindCompletedProgressEta(data.fillStep, data.eta, Date.now()),
      })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Public: read "What's New" banner ----------
export type WhatsNewBanner = {
  enabled: boolean;
  text: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
};

export const getWhatsNewBanner = createServerFn({ method: "GET" }).handler(
  async (): Promise<WhatsNewBanner> => {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("whats_new_banner")
      .select("enabled, text, link_url, link_label")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) {
      return { enabled: false, text: null, linkUrl: null, linkLabel: null };
    }
    return {
      enabled: Boolean(data.enabled),
      text: (data.text ?? null) as string | null,
      linkUrl: (data.link_url ?? null) as string | null,
      linkLabel: (data.link_label ?? null) as string | null,
    };
  },
);

// ---------- Admin: update "What's New" banner ----------
export const adminSetWhatsNewBanner = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    enabled: boolean;
    text: string | null;
    linkUrl: string | null;
    linkLabel: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        enabled: z.boolean(),
        text: z.string().trim().max(500).nullable(),
        linkUrl: z.string().trim().url().max(500).nullable().or(z.literal("").transform(() => null)),
        linkLabel: z.string().trim().max(120).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("whats_new_banner")
      .upsert({
        id: 1,
        enabled: data.enabled,
        text: data.text && data.text.length > 0 ? data.text : null,
        link_url: data.linkUrl && data.linkUrl.length > 0 ? data.linkUrl : null,
        link_label: data.linkLabel && data.linkLabel.length > 0 ? data.linkLabel : null,
        updated_at: new Date().toISOString(),
      });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Public: read "What's New" popup ----------
export type WhatsNewPopupItem = {
  title: string;
  description: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
};

export type WhatsNewPopup = {
  enabled: boolean;
  heading: string;
  items: WhatsNewPopupItem[];
  version: string;
};

export const getWhatsNewPopup = createServerFn({ method: "GET" }).handler(
  async (): Promise<WhatsNewPopup> => {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("whats_new_popup")
      .select("enabled, heading, items, version")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) {
      return { enabled: false, heading: "What's New", items: [], version: "0" };
    }
    const rawItems = Array.isArray(data.items) ? (data.items as any[]) : [];
    const items: WhatsNewPopupItem[] = rawItems
      .filter((i) => i && typeof i.title === "string" && i.title.trim())
      .slice(0, 4)
      .map((i) => ({
        title: String(i.title),
        description: i.description ? String(i.description) : null,
        linkUrl: i.linkUrl ? String(i.linkUrl) : null,
        linkLabel: i.linkLabel ? String(i.linkLabel) : null,
      }));
    return {
      enabled: Boolean(data.enabled),
      heading: (data.heading as string | null) ?? "What's New",
      items,
      version: (data.version as string | null) ?? "0",
    };
  },
);

// ---------- Admin: update "What's New" popup ----------
const whatsNewPopupItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  linkUrl: z
    .string()
    .trim()
    .max(500)
    .url()
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null))
    .transform((v) => (v && v.length > 0 ? v : null)),
  linkLabel: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const adminSetWhatsNewPopup = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    enabled: boolean;
    heading: string;
    items: Array<{
      title: string;
      description?: string | null;
      linkUrl?: string | null;
      linkLabel?: string | null;
    }>;
    version?: string | null;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        enabled: z.boolean(),
        heading: z.string().trim().min(1).max(200),
        items: z.array(whatsNewPopupItemSchema).max(4),
        version: z.string().trim().max(64).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();

    // Read current row to decide whether to bump version.
    const { data: existing } = await admin
      .from("whats_new_popup")
      .select("heading, items, version, enabled")
      .eq("id", 1)
      .maybeSingle();

    const newContentSig = JSON.stringify({
      heading: data.heading,
      items: data.items,
    });
    const oldContentSig = existing
      ? JSON.stringify({
          heading: (existing.heading as string | null) ?? "What's New",
          items: Array.isArray(existing.items) ? existing.items : [],
        })
      : null;

    let version = (existing?.version as string | null) ?? "1";
    if (data.version && data.version.length > 0) {
      version = data.version;
    } else if (!existing || oldContentSig !== newContentSig) {
      version = String(Date.now());
    }

    const { error } = await admin
      .from("whats_new_popup")
      .upsert({
        id: 1,
        enabled: data.enabled,
        heading: data.heading,
        items: data.items,
        version,
        updated_at: new Date().toISOString(),
      });
    if (error) throw new Error(error.message);
    return { ok: true, version };
  });

// ---------- Admin: remove a weekly skip ----------
export const adminRemoveWeeklySkip = createServerFn({ method: "POST" })
  .inputValidator((input: {
    accessToken: string;
    parshaKey: string;
    titleKey: string;
    jewishYear: number;
  }) =>
    z
      .object({
        accessToken: z.string().min(10),
        parshaKey: z.string().min(1).max(120),
        titleKey: z.string().min(1).max(300),
        jewishYear: z.number().int().min(5000).max(7000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("weekly_skips")
      .delete()
      .eq("parsha_key", data.parshaKey)
      .eq("title_key", data.titleKey.toLowerCase())
      .eq("jewish_year", data.jewishYear);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Public: validate unsubscribe token (no-op read) ----------
export const lookupUnsubscribe = createServerFn({ method: "POST" })
  .inputValidator((input: { token: string }) =>
    z.object({ token: z.string().min(8).max(128) }).parse(input),
  )
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();
    const { data: row } = await admin
      .from("subscribers")
      .select("email, active")
      .eq("unsubscribe_token", data.token)
      .maybeSingle();
    if (!row) return { found: false, alreadyInactive: false, email: null as string | null };
    return {
      found: true,
      alreadyInactive: !row.active,
      email: row.email as string,
    };
  });

// ---------- Public: confirm unsubscribe ----------
export const confirmUnsubscribe = createServerFn({ method: "POST" })
  .inputValidator((input: { token: string }) =>
    z.object({ token: z.string().min(8).max(128) }).parse(input),
  )
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();
    const { data: row } = await admin
      .from("subscribers")
      .select("id, active")
      .eq("unsubscribe_token", data.token)
      .maybeSingle();
    if (!row) return { ok: false, alreadyInactive: false, error: "Link is invalid." };
    if (!row.active) return { ok: true, alreadyInactive: true, error: null };
    const { error } = await admin
      .from("subscribers")
      .update({ active: false, unsubscribed_at: new Date().toISOString() })
      .eq("id", row.id);
    if (error) return { ok: false, alreadyInactive: false, error: "Could not unsubscribe. Please try again." };
    return { ok: true, alreadyInactive: false, error: null };
  });

// ---------- Admin: generate publication metadata (description/audience/type + page_count) ----------
// Uses Lovable AI Gateway directly (no external edge function needed).
export const adminGeneratePublicationMeta = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; id: string }) =>
    z.object({ accessToken: z.string().min(10), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) {
      return { ok: false as const, id: data.id, error: "Missing LOVABLE_API_KEY" };
    }
    const admin = getSupabaseAdmin();
    const { data: row, error: rowErr } = await admin
      .from("pdfs")
      .select("id, title, subtitle, file_path, page_count")
      .eq("id", data.id)
      .maybeSingle();
    if (rowErr || !row) {
      return { ok: false as const, id: data.id, error: rowErr?.message ?? "row not found" };
    }
    if (!row.file_path) {
      return { ok: false as const, id: data.id, error: "row has no file_path" };
    }
    const { data: blob, error: dlErr } = await admin.storage.from("pdfs").download(row.file_path);
    if (dlErr || !blob) {
      return { ok: false as const, id: data.id, error: `download failed: ${dlErr?.message ?? "unknown"}` };
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());

    // Detect page count from PDF bytes (only overwrites if currently unset).
    let detectedPageCount: number | null = null;
    try {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
      detectedPageCount = doc.getPageCount();
    } catch {
      detectedPageCount = null;
    }

    // Base64-encode the PDF for the AI request.
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const b64 = btoa(binary);

    const systemPrompt = `You classify Torah publications for a weekly divrei-torah site.
Respond ONLY with a JSON object with exactly these keys:
{
  "description": string,      // one short sentence (max 200 chars) describing this publication's style/content
  "audience": string,          // exactly one of: "Adults", "Families", "Children"
  "format_type": string        // exactly one of: ${FORMAT_TYPE_OPTIONS.map(value => JSON.stringify(value)).join(", ")}
}
The description MUST start with the exact publication title provided by the user, followed by a natural descriptive verb such as offers, explores, provides, or shares. Never start with 'This publication', 'This Dvar Torah', or another generic subject. Keep the substance specific to the attached PDF. Choose the single best value for audience and format_type. No prose, no code fences.`;
    const userPrompt = `Publication title: ${row.title}${row.subtitle ? ` — ${row.subtitle}` : ""}
Analyze the attached PDF and return the json object described in the system prompt.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let aiRes: Response;
    try {
      aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                {
                  type: "file",
                  file: {
                    filename: "publication.pdf",
                    file_data: `data:application/pdf;base64,${b64}`,
                  },
                },
                { type: "text", text: userPrompt },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timeout);
      return {
        ok: false as const,
        id: data.id,
        error: e instanceof Error ? e.message : "AI request failed",
      };
    }
    clearTimeout(timeout);
    if (!aiRes.ok) {
      const t = await aiRes.text().catch(() => "");
      return {
        ok: false as const,
        id: data.id,
        error: `AI error ${aiRes.status}: ${t.slice(0, 300)}`,
      };
    }
    const aiJson: any = await aiRes.json().catch(() => null);
    const text: string = aiJson?.choices?.[0]?.message?.content ?? "";
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
    let parsed: { description?: unknown; audience?: unknown; format_type?: unknown };
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return {
        ok: false as const,
        id: data.id,
        error: `AI response not JSON: ${text.slice(0, 200)}`,
      };
    }

    const audienceAllowed = ["Adults", "Families", "Children"];
    const formatAllowed: readonly string[] = FORMAT_TYPE_OPTIONS;
    const description =
      typeof parsed.description === "string" && parsed.description.trim().length > 0
        ? parsed.description.trim().slice(0, 500)
        : null;
    const audience =
      typeof parsed.audience === "string" && audienceAllowed.includes(parsed.audience)
        ? (parsed.audience as string)
        : null;
    const format_type =
      typeof parsed.format_type === "string" && formatAllowed.includes(parsed.format_type)
        ? (parsed.format_type as string)
        : null;

    const update: Record<string, unknown> = {};
    if (description) update.description = description;
    if (audience) update.audience = audience;
    if (format_type) update.format_type = format_type;
    // Auto-detect page_count only when not already set.
    if (detectedPageCount != null && (row.page_count == null || row.page_count === 0)) {
      update.page_count = detectedPageCount;
    }

    if (Object.keys(update).length > 0) {
      const { error: upErr } = await admin.from("pdfs").update(update).eq("id", data.id);
      if (upErr) {
        return { ok: false as const, id: data.id, error: upErr.message };
      }
    }

    return {
      ok: true as const,
      id: data.id,
      description,
      audience,
      format_type,
      page_count:
        row.page_count != null && row.page_count !== 0 ? row.page_count : detectedPageCount,
    };
  });

// ---------- Admin: list PDFs missing description ----------
export const adminListPdfsMissingDescription = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const { data: rows, error } = await admin
      .from("pdfs")
      .select("id, title")
      .or("description.is.null,audience.is.null,page_count.is.null")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as Array<{ id: string; title: string }> };
  });

// ---------- Admin: download analytics ----------
export const adminDownloadStats = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; days?: number }) =>
    z
      .object({ accessToken: z.string().min(10), days: z.number().int().min(1).max(365).optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const days = data.days ?? 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const { data: rows, error } = await admin
      .from("download_events")
      .select("created_at, publication_id, publication_title, city, region, country")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20000);
    if (error) throw new Error(error.message);

    // Map each PDF id to the parsha week it belongs to, so downloads can be
    // grouped by parsha rather than by rolling date range.
    const pdfRows = await admin
      .from("pdfs")
      .select("id, title, parsha_key, jewish_year, created_at");
    const pdfInfo = new Map<
      string,
      { parsha: string; jewishYear: number | null; title: string; createdAt: string }
    >();
    const parshaOrder = new Map<string, string>(); // parsha -> latest pdf created_at
    for (const r of (pdfRows.data ?? []) as any[]) {
      const parsha = (r.parsha_key as string | null) ?? "";
      if (!parsha) continue;
      pdfInfo.set(r.id as string, {
        parsha,
        jewishYear: (r.jewish_year as number | null) ?? null,
        title: (r.title as string | null) ?? "(untitled)",
        createdAt: (r.created_at as string | null) ?? "",
      });
      const prev = parshaOrder.get(parsha);
      const at = (r.created_at as string | null) ?? "";
      if (!prev || at > prev) parshaOrder.set(parsha, at);
    }

    const events = (rows ?? []) as Array<{
      created_at: string;
      publication_id: string | null;
      publication_title: string | null;
      city: string | null;
      region: string | null;
      country: string | null;
    }>;

    const byDayMap = new Map<string, number>();
    const byPdfMap = new Map<
      string,
      { id: string | null; title: string; count: number; last: string; lastWho: string | null }
    >();

    const whoOf = (e: { city: string | null; region: string | null; country: string | null }) => {
      const parts = [e.city, e.region, e.country].filter(Boolean) as string[];
      return parts.length ? parts.join(", ") : null;
    };

    for (const e of events) {
      const day = new Date(e.created_at).toISOString().slice(0, 10);
      byDayMap.set(day, (byDayMap.get(day) ?? 0) + 1);

      const title = e.publication_title || "(untitled)";
      const key = e.publication_id || `title:${title}`;
      const cur = byPdfMap.get(key);
      if (cur) {
        cur.count += 1;
        if (e.created_at > cur.last) {
          cur.last = e.created_at;
          cur.lastWho = whoOf(e);
        }
      } else {
        byPdfMap.set(key, {
          id: e.publication_id,
          title,
          count: 1,
          last: e.created_at,
          lastWho: whoOf(e),
        });
      }
    }

    const byDay = Array.from(byDayMap.entries())
      .map(([day, count]) => ({ day, count }))
      .sort((a, b) => (a.day < b.day ? 1 : -1));
    const byPdf = Array.from(byPdfMap.values()).map((p) => ({
      ...p,
      key: p.id || `title:${p.title}`,
    })).sort((a, b) => b.count - a.count);

    const eventList = events.slice(0, 20000).map((e) => {
      const info = e.publication_id ? pdfInfo.get(e.publication_id) : undefined;
      return {
        key: e.publication_id || `title:${e.publication_title || "(untitled)"}`,
        at: e.created_at,
        who: whoOf(e),
        parsha: info?.parsha ?? null,
        title: info?.title ?? e.publication_title ?? "(untitled)",
      };
    });

    const parshas = Array.from(parshaOrder.entries())
      .map(([parsha, at]) => ({ parsha, at }))
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .map((p) => p.parsha);

    return { days, total: events.length, byDay, byPdf, events: eventList, parshas };
  });

// ---------- Admin: "Since you were last here" mini dashboard ----------
export const adminMiniDashboard = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    // --- Anchor: settings row (id = 1), read BEFORE rolling the 30-minute window ---
    let anchorIso: string | null = null;
    let lastSeen: string | null = null;
    try {
      const { data: row } = await admin
        .from("settings")
        .select("admin_last_seen_at, admin_prev_seen_at")
        .eq("id", 1)
        .maybeSingle();

      lastSeen = ((row as any)?.admin_last_seen_at as string | null) ?? null;
      const prevSeen = ((row as any)?.admin_prev_seen_at as string | null) ?? null;
      const gapMs = lastSeen ? Date.now() - new Date(lastSeen).getTime() : Infinity;

      if (gapMs > 30 * 60 * 1000) {
        // New session: roll the window forward; the anchor becomes the old last_seen.
        anchorIso = lastSeen;
        await admin
          .from("settings")
          .update({ admin_prev_seen_at: lastSeen ?? nowIso, admin_last_seen_at: nowIso })
          .eq("id", 1);
      } else {
        // Same sitting: a refresh must not blank the card out.
        anchorIso = prevSeen;
        await admin.from("settings").update({ admin_last_seen_at: nowIso }).eq("id", 1);
      }
    } catch (e) {
      console.error("adminMiniDashboard anchor error", e);
    }

    // First-ever load (no anchor yet): fall back to the last 7 days.
    const fallbackWindow = !anchorIso;
    const sinceIso =
      anchorIso ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    // --- PDF id -> { title, parsha }; same attribution the download analytics uses ---
    const pdfRows = await admin.from("pdfs").select("id, title, parsha_key, created_at");
    const pdfInfo = new Map<string, { title: string; parsha: string }>();
    const parshaOrder = new Map<string, string>(); // parsha -> latest pdf created_at
    for (const r of (pdfRows.data ?? []) as any[]) {
      const parsha = (r.parsha_key as string | null) ?? "";
      pdfInfo.set(r.id as string, {
        title: (r.title as string | null) ?? "(untitled)",
        parsha,
      });
      if (!parsha) continue;
      const at = (r.created_at as string | null) ?? "";
      const prev = parshaOrder.get(parsha);
      if (!prev || at > prev) parshaOrder.set(parsha, at);
    }
    const orderedParshas = Array.from(parshaOrder.entries())
      .sort((a, b) => (a[1] < b[1] ? 1 : -1))
      .map(([p]) => p);
    const currentParsha = orderedParshas[0] ?? null;
    const previousParsha = orderedParshas[1] ?? null;

    // --- Since the anchor: subscribers ---
    const newSubs = await admin
          .from("subscribers")
          .select("email, created_at")
          .gt("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(1000);
    const newSubscriberEmails = ((newSubs.data ?? []) as any[])
      .map((r) => (r.email as string | null) ?? "")
      .filter(Boolean);

    // --- Since the anchor: downloads + top 3 PDFs ---
    const recentDl = await admin
          .from("download_events")
          .select("publication_id, publication_title, created_at")
          .gt("created_at", sinceIso)
          .limit(20000);
    const recentEvents = (recentDl.data ?? []) as any[];
    const sinceTitleCounts = new Map<string, number>();
    for (const e of recentEvents) {
      const info = e.publication_id ? pdfInfo.get(e.publication_id as string) : undefined;
      const title = info?.title || (e.publication_title as string | null) || "(untitled)";
      sinceTitleCounts.set(title, (sinceTitleCounts.get(title) ?? 0) + 1);
    }
    const topSincePdfs = Array.from(sinceTitleCounts.entries())
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    // --- Since the anchor: contact messages ---
    const newMsgs = await admin
          .from("contact_messages")
          .select("name, created_at")
          .gt("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(200);
    const newContactNames = ((newMsgs.data ?? []) as any[])
      .map((r) => ((r.name as string | null) ?? "").trim() || "Someone")
      .slice(0, 10);
    const newContactCount = ((newMsgs.data ?? []) as any[]).length;

    // --- This parsha vs last (same attribution as Download analytics) ---
    // Counted in the database rather than by pulling every historical row:
    // the old 50k-row scan could exceed the worker's budget and leave the
    // admin card spinning on "Gathering your update…" forever.
    const idsForParsha = (parsha: string | null) =>
      parsha
        ? Array.from(pdfInfo.entries())
            .filter(([, info]) => info.parsha === parsha)
            .map(([id]) => id)
        : [];
    const countDownloads = async (parsha: string | null) => {
      const ids = idsForParsha(parsha);
      if (ids.length === 0) return 0;
      const r = await admin
        .from("download_events")
        .select("id", { count: "exact", head: true })
        .in("publication_id", ids);
      return r.count ?? 0;
    };
    const [currentParshaDownloads, previousParshaDownloads] = await Promise.all([
      countDownloads(currentParsha),
      countDownloads(previousParsha),
    ]);


    const subCount = await admin.from("subscribers").select("id", { count: "exact", head: true });

    // --- Since the anchor: visitors + the single top traffic source ---
    let visitorsSince = 0;
    let topSourceSince: string | null = null;
    try {
      const pv = await admin
        .from("page_views")
        .select("session_id, utm_source, referrer_host")
        .gt("created_at", sinceIso)
        .limit(50000);
      const sessions = new Set<string>();
      const bySource = new Map<string, Set<string>>();
      for (const r of (pv.data ?? []) as any[]) {
        const sid = (r.session_id as string | null) ?? "";
        if (sid) sessions.add(sid);
        const src =
          ((r.utm_source as string | null) ?? "").trim() ||
          ((r.referrer_host as string | null) ?? "").trim() ||
          "Direct";
        if (!bySource.has(src)) bySource.set(src, new Set());
        if (sid) bySource.get(src)!.add(sid);
      }
      visitorsSince = sessions.size;
      const top = Array.from(bySource.entries()).sort((a, b) => b[1].size - a[1].size)[0];
      topSourceSince = top ? top[0] : null;
    } catch (e) {
      console.error("adminMiniDashboard traffic error", e);
    }

    return {
      fallbackWindow,
      anchorIso: fallbackWindow ? null : sinceIso,
      lastSeenAt: fallbackWindow ? null : lastSeen,
      newSubscriberCount: newSubscriberEmails.length,
      newSubscriberEmails: newSubscriberEmails.slice(0, 10),
      totalSubscribers: subCount.count ?? 0,
      downloadsSince: recentEvents.length,
      topSincePdfs,
      newContactCount,
      newContactNames,
      currentParsha,
      previousParsha,
      currentParshaDownloads,
      previousParshaDownloads,
      visitorsSince,
      topSourceSince,
    };
  });

// ---------- Admin: first-party site traffic ----------
type TrafficWindow = { parsha: string; start: string; end: string };

/**
 * Parsha weeks derived from the pdfs table — the same grouping the Download
 * analytics section uses. Each parsha owns the time window that starts when
 * its first PDF was uploaded and ends when the next parsha's window begins.
 */
function buildParshaWindows(
  pdfRows: Array<{ parsha_key: string | null; created_at: string | null }>,
): TrafficWindow[] {
  const firstAt = new Map<string, string>();
  const lastAt = new Map<string, string>();
  for (const r of pdfRows) {
    const parsha = r.parsha_key ?? "";
    const at = r.created_at ?? "";
    if (!parsha || !at) continue;
    const f = firstAt.get(parsha);
    if (!f || at < f) firstAt.set(parsha, at);
    const l = lastAt.get(parsha);
    if (!l || at > l) lastAt.set(parsha, at);
  }
  // Newest first, ordered by the latest upload in each week.
  const ordered = Array.from(lastAt.entries())
    .sort((a, b) => (a[1] < b[1] ? 1 : -1))
    .map(([p]) => p);

  const out: TrafficWindow[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const parsha = ordered[i]!;
    const start = firstAt.get(parsha)!;
    const end = i === 0 ? new Date(Date.now() + 60_000).toISOString() : out[i - 1]!.start;
    out.push({ parsha, start, end });
  }
  return out;
}

type PageViewRow = {
  created_at: string;
  path: string | null;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  session_id: string | null;
  visitor_id: string | null;
  is_new_visitor: boolean | null;
  device_type: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
};

function inWindow(at: string, w: TrafficWindow | null): boolean {
  return !!w && at >= w.start && at < w.end;
}

function summarizeViews(rows: PageViewRow[]) {
  const sessions = new Set<string>();
  const visitors = new Set<string>();
  const returningVisitors = new Set<string>();
  const sourceSessions = new Map<string, Set<string>>();
  const pathCounts = new Map<string, number>();
  const cityCounts = new Map<string, number>();
  const deviceSessions = new Map<string, Set<string>>();

  for (const r of rows) {
    const sid = r.session_id ?? "";
    const vid = r.visitor_id ?? "";
    if (sid) sessions.add(sid);
    if (vid) {
      visitors.add(vid);
      if (r.is_new_visitor !== true) returningVisitors.add(vid);
    }

    const source = r.utm_source?.trim() || r.referrer_host?.trim() || "Direct";
    if (!sourceSessions.has(source)) sourceSessions.set(source, new Set());
    if (sid) sourceSessions.get(source)!.add(sid);

    const path = r.path || "/";
    pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);

    const cityParts = [r.city, r.region, r.country].filter(Boolean) as string[];
    if (cityParts.length) {
      const label = cityParts.join(", ");
      cityCounts.set(label, (cityCounts.get(label) ?? 0) + 1);
    }

    const device = r.device_type || "unknown";
    if (!deviceSessions.has(device)) deviceSessions.set(device, new Set());
    if (sid) deviceSessions.get(device)!.add(sid);
  }

  const sortedCounts = (m: Map<string, number>, limit: number) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);

  return {
    pageviews: rows.length,
    visitors: sessions.size,
    uniqueVisitors: visitors.size,
    returningVisitors: returningVisitors.size,
    sources: Array.from(sourceSessions.entries())
      .map(([label, set]) => ({ label, count: set.size }))
      .sort((a, b) => b.count - a.count),
    topPages: sortedCounts(pathCounts, 10),
    topCities: sortedCounts(cityCounts, 10),
    devices: Array.from(deviceSessions.entries())
      .map(([label, set]) => ({ label, count: set.size }))
      .sort((a, b) => b.count - a.count),
  };
}

export const adminSiteTraffic = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; parsha?: string | null }) =>
    z
      .object({ accessToken: z.string().min(10), parsha: z.string().nullable().optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();

    const pdfRes = await admin.from("pdfs").select("id, title, parsha_key, created_at");
    const pdfRows = (pdfRes.data ?? []) as Array<{
      id: string;
      title: string | null;
      parsha_key: string | null;
      created_at: string | null;
    }>;
    const windows = buildParshaWindows(pdfRows);
    const parshaToWindow = new Map(windows.map((w) => [w.parsha, w]));
    const pdfParsha = new Map<string, string>();
    for (const r of pdfRows) if (r.parsha_key) pdfParsha.set(r.id, r.parsha_key);

    const selected = data.parsha && parshaToWindow.has(data.parsha) ? data.parsha : (windows[0]?.parsha ?? null);
    const selectedIdx = selected ? windows.findIndex((w) => w.parsha === selected) : -1;
    const previous = selectedIdx >= 0 ? (windows[selectedIdx + 1]?.parsha ?? null) : null;
    const curWin = selected ? parshaToWindow.get(selected)! : null;
    const prevWin = previous ? parshaToWindow.get(previous)! : null;

    const earliest = prevWin?.start ?? curWin?.start ?? new Date().toISOString();

    const viewsRes = await admin
      .from("page_views")
      .select(
        "created_at, path, referrer_host, utm_source, utm_medium, utm_campaign, session_id, visitor_id, is_new_visitor, device_type, city, region, country",
      )
      .gte("created_at", earliest)
      .order("created_at", { ascending: false })
      .limit(50000);
    const allViews = (viewsRes.data ?? []) as PageViewRow[];

    const curViews = allViews.filter((r) => inWindow(r.created_at, curWin));
    const prevViews = allViews.filter((r) => inWindow(r.created_at, prevWin));

    const current = summarizeViews(curViews);
    const prev = summarizeViews(prevViews);

    // Downloads for the same parsha week — attributed by the PDF's parsha,
    // exactly as the Download analytics section does.
    const dlRes = await admin.from("download_events").select("publication_id").limit(50000);
    let currentDownloads = 0;
    let previousDownloads = 0;
    for (const e of (dlRes.data ?? []) as Array<{ publication_id: string | null }>) {
      const p = e.publication_id ? pdfParsha.get(e.publication_id) : undefined;
      if (!p) continue;
      if (selected && p === selected) currentDownloads += 1;
      else if (previous && p === previous) previousDownloads += 1;
    }

    // New subscribers in the same time windows.
    const subsRes = await admin
      .from("subscribers")
      .select("created_at")
      .gte("created_at", earliest)
      .limit(20000);
    const subRows = (subsRes.data ?? []) as Array<{ created_at: string }>;
    const currentSubscribers = subRows.filter((r) => inWindow(r.created_at, curWin)).length;
    const previousSubscribers = subRows.filter((r) => inWindow(r.created_at, prevWin)).length;

    // Searches in the selected week.
    const searchRes = await admin
      .from("search_events")
      .select("query, result_count, created_at")
      .gte("created_at", curWin?.start ?? earliest)
      .order("created_at", { ascending: false })
      .limit(2000);
    const searchRows = ((searchRes.data ?? []) as Array<{
      query: string;
      result_count: number;
      created_at: string;
    }>).filter((r) => inWindow(r.created_at, curWin));
    const searchMap = new Map<string, { query: string; count: number; results: number }>();
    for (const r of searchRows) {
      const key = r.query.toLowerCase();
      const cur = searchMap.get(key);
      if (cur) {
        cur.count += 1;
        cur.results = r.result_count;
      } else {
        searchMap.set(key, { query: r.query, count: 1, results: r.result_count ?? 0 });
      }
    }
    const searches = Array.from(searchMap.values()).sort((a, b) => b.count - a.count);

    return {
      parshas: windows.map((w) => w.parsha),
      selectedParsha: selected,
      previousParsha: previous,
      current,
      previous_: prev,
      currentDownloads,
      previousDownloads,
      currentSubscribers,
      previousSubscribers,
      searches,
      rawRows: curViews.slice(0, 5000),
    };
  });

// ---------- Admin: downloads feed (totals + searchable recent list) ----------
export const adminDownloadFeed = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { accessToken: string; days?: number | null; search?: string; limit?: number; offset?: number }) =>
      z
        .object({
          accessToken: z.string().min(10),
          days: z.number().int().min(1).max(3650).nullable().optional(),
          search: z.string().max(200).optional(),
          limit: z.number().int().min(1).max(200).optional(),
          offset: z.number().int().min(0).max(100000).optional(),
        })
        .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();

    const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
    const DAY = 24 * 60 * 60 * 1000;
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const countSince = async (sinceIso: string | null) => {
      let q = admin.from("download_events").select("id", { count: "exact", head: true });
      if (sinceIso) q = q.gte("created_at", sinceIso);
      const { count, error } = await q;
      if (error) throw new Error(error.message);
      return count ?? 0;
    };

    const [totalAll, total7, total30, totalToday] = await Promise.all([
      countSince(null),
      countSince(iso(7 * DAY)),
      countSince(iso(30 * DAY)),
      countSince(startOfToday.toISOString()),
    ]);

    const limit = data.limit ?? 50;
    const offset = data.offset ?? 0;
    const search = (data.search ?? "").trim();

    // Over-fetch a little when searching, since parsha matching happens after
    // the rows are joined to their PDF in memory. Without a search the
    // database can page directly, so ask for one extra row to learn whether
    // another page exists.
    const fetchLimit = search ? Math.min(5000, (offset + limit) * 10 + 200) : limit + 1;

    let q = admin
      .from("download_events")
      .select("id, created_at, publication_id, publication_title, city, region, country")
      .order("created_at", { ascending: false });
    if (search) {
      q = q.limit(fetchLimit);
    } else {
      // Real offset paging: previously every page re-fetched the newest rows,
      // so "Load more" had nothing left to show past the first page.
      q = q.range(offset, offset + limit);
    }
    if (data.days) q = q.gte("created_at", iso(data.days * DAY));
    // Search matches title, parsha, or location, so filtering happens in
    // memory after each row is joined to its PDF.
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);


    const pdfRows = await admin.from("pdfs").select("id, title, parsha_key, jewish_year");
    const pdfInfo = new Map<string, { title: string; parsha: string | null; jewishYear: number | null }>();
    for (const r of (pdfRows.data ?? []) as Array<Record<string, unknown>>) {
      pdfInfo.set(r["id"] as string, {
        title: ((r["title"] as string | null) ?? "(untitled)"),
        parsha: (r["parsha_key"] as string | null) ?? null,
        jewishYear: (r["jewish_year"] as number | null) ?? null,
      });
    }

    const all = ((rows ?? []) as Array<{
      id: string;
      created_at: string;
      publication_id: string | null;
      publication_title: string | null;
      city: string | null;
      region: string | null;
      country: string | null;
    }>).map((r) => {
      const info = r.publication_id ? pdfInfo.get(r.publication_id) : undefined;
      return {
        id: r.id,
        at: r.created_at,
        title: r.publication_title ?? info?.title ?? "(unknown)",
        parsha: info?.parsha ?? null,
        jewishYear: info?.jewishYear ?? null,
        city: r.city,
        region: r.region,
        country: r.country,
      };
    });

    const needle = search.toLowerCase();
    const filtered = needle
      ? all.filter((e) =>
          [e.title, e.parsha, e.city, e.region, e.country]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(needle)),
        )
      : all;

    // Searching filters in memory from row 0, so it still slices by offset.
    // Without a search the database already returned exactly this page (plus
    // one lookahead row).
    const page = search ? filtered.slice(offset, offset + limit) : filtered.slice(0, limit);
    const hasMore = search ? filtered.length > offset + limit : filtered.length > limit;


    // Chart aggregates cover the whole selected range, independent of paging.
    let aggQ = admin
      .from("download_events")
      .select("created_at, country, region")
      .order("created_at", { ascending: false })
      .limit(20000);
    if (data.days) aggQ = aggQ.gte("created_at", iso(data.days * DAY));
    const { data: aggRows } = await aggQ;

    const byDay = new Map<string, number>();
    const byCountry = new Map<string, number>();
    const byRegion = new Map<string, number>();
    for (const r of (aggRows ?? []) as Array<{ created_at: string; country: string | null; region: string | null }>) {
      const day = r.created_at.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
      const c = r.country ?? "Unknown";
      byCountry.set(c, (byCountry.get(c) ?? 0) + 1);
      const reg = r.region ? `${r.region}${r.country ? `, ${r.country}` : ""}` : "Unknown";
      byRegion.set(reg, (byRegion.get(reg) ?? 0) + 1);
    }

    const topList = (m: Map<string, number>, n: number) =>
      [...m.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, n);

    return {
      totals: { all: totalAll, last7: total7, last30: total30, today: totalToday },
      events: page,
      hasMore,
      series: [...byDay.entries()]
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
      byCountry: topList(byCountry, 8),
      byRegion: topList(byRegion, 8),
    };
  });

// Minute-by-minute download counts for a short recent window, so spikes
// inside the last hour are visible instead of being flattened into a day.
export const adminDownloadMinutes = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; minutes?: number }) =>
    z
      .object({
        accessToken: z.string().min(10),
        minutes: z.number().int().min(5).max(1440).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();

    const minutes = data.minutes ?? 60;
    const now = Date.now();
    const startMs = Math.floor((now - minutes * 60_000) / 60_000) * 60_000;

    const { data: rows, error } = await admin
      .from("download_events")
      .select("created_at")
      .gte("created_at", new Date(startMs).toISOString())
      .order("created_at", { ascending: false })
      .limit(20000);
    if (error) throw new Error(error.message);

    const counts = new Map<number, number>();
    for (const r of (rows ?? []) as Array<{ created_at: string }>) {
      const bucket = Math.floor(new Date(r.created_at).getTime() / 60_000) * 60_000;
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    }

    const series: Array<{ minute: string; count: number }> = [];
    for (let t = startMs; t <= now; t += 60_000) {
      series.push({ minute: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
    }

    const total = series.reduce((s, p) => s + p.count, 0);
    const peak = series.reduce((m, p) => Math.max(m, p.count), 0);
    return { minutes, series, total, peak };
  });

// Top traffic sources: which referrers/campaigns/landing pages drive site

// visits (page_views) and which ones drive actual PDF downloads
// (download_attribution).
export const adminTrafficSources = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; days?: number | null }) =>
    z
      .object({
        accessToken: z.string().min(10),
        days: z.number().int().min(1).max(3650).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const DAY = 24 * 60 * 60 * 1000;
    const sinceIso = data.days ? new Date(Date.now() - data.days * DAY).toISOString() : null;

    const tally = (rows: Array<Record<string, unknown>>, pick: (r: Record<string, unknown>) => string) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const k = pick(r);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
    };

    // Visits (external analytics project).
    const ext = getSupabaseAdmin();
    let viewsQ = ext
      .from("page_views")
      .select("path, referrer_host, utm_source, utm_medium, utm_campaign, session_id, created_at")
      .order("created_at", { ascending: false })
      .limit(20000);
    if (sinceIso) viewsQ = viewsQ.gte("created_at", sinceIso);
    const { data: viewRows } = await viewsQ;
    const views = (viewRows ?? []) as Array<Record<string, unknown>>;

    // Landing page = the earliest pageview of each session in range.
    const firstBySession = new Map<string, Record<string, unknown>>();
    for (const v of views) {
      const sid = (v["session_id"] as string | null) ?? "";
      if (!sid) continue;
      // Rows arrive newest-first, so the last write per session is the oldest.
      firstBySession.set(sid, v);
    }
    const landings = [...firstBySession.values()];

    // Downloads (Cloud project attribution table).
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let attrQ = supabaseAdmin
      .from("download_attribution")
      .select("referrer_host, utm_source, utm_medium, utm_campaign, landing_path, source_path, session_id, created_at")
      .order("created_at", { ascending: false })
      .limit(20000);
    if (sinceIso) attrQ = attrQ.gte("created_at", sinceIso);
    const { data: attrRows } = await attrQ;
    const downloads = (attrRows ?? []) as unknown as Array<Record<string, unknown>>;

    const direct = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "Direct / none");
    const unknownPath = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "(unknown)");
    const campaign = (r: Record<string, unknown>) => {
      const src = r["utm_source"];
      if (typeof src !== "string" || !src.trim()) return null;
      const med = typeof r["utm_medium"] === "string" && r["utm_medium"] ? ` / ${r["utm_medium"] as string}` : "";
      const camp =
        typeof r["utm_campaign"] === "string" && r["utm_campaign"] ? ` — ${r["utm_campaign"] as string}` : "";
      return `${src.trim()}${med}${camp}`;
    };

    // Visit -> download funnel: for each session we know its first-touch
    // dimensions (from page_views); a session "converted" if it produced at
    // least one attributed download.
    const convertedSessions = new Set<string>();
    for (const d of downloads) {
      const sid = d["session_id"];
      if (typeof sid === "string" && sid) convertedSessions.add(sid);
    }
    const funnelBy = (pick: (r: Record<string, unknown>) => string | null) => {
      const m = new Map<string, { sessions: number; downloads: number }>();
      for (const [sid, row] of firstBySession.entries()) {
        const key = pick(row);
        if (key === null) continue;
        const cur = m.get(key) ?? { sessions: 0, downloads: 0 };
        cur.sessions += 1;
        if (convertedSessions.has(sid)) cur.downloads += 1;
        m.set(key, cur);
      }
      return [...m.entries()]
        .map(([name, v]) => ({
          name,
          sessions: v.sessions,
          downloads: v.downloads,
          rate: v.sessions ? v.downloads / v.sessions : 0,
        }))
        .sort((a, b) => b.sessions - a.sessions)
        .slice(0, 10);
    };
    const totalSessions = firstBySession.size;
    let convertedTotal = 0;
    for (const sid of firstBySession.keys()) if (convertedSessions.has(sid)) convertedTotal += 1;

    return {
      funnel: {
        sessions: totalSessions,
        converted: convertedTotal,
        rate: totalSessions ? convertedTotal / totalSessions : 0,
        matchedDownloads: convertedSessions.size,
        byReferrer: funnelBy((r) => direct(r["referrer_host"])),
        byLandingPage: funnelBy((r) => unknownPath(r["path"])),
        byCampaign: funnelBy((r) => campaign(r)),
      },
      visits: {
        // Keep the raw page-view row count for audit, but source attribution is
        // session-level first-touch. page_views may carry the same first-touch
        // referrer/UTM values on every row in a session, so tallying every row
        // would multiply one referral by the visitor's page depth.
        total: views.length,
        referrers: tally(landings, (r) => direct(r["referrer_host"])),
        landingPages: tally(landings, (r) => unknownPath(r["path"])),
        campaigns: tally(
          landings.filter((r) => campaign(r) !== null),
          (r) => campaign(r) as string,
        ),
      },
      downloads: {
        total: downloads.length,
        referrers: tally(downloads, (r) => direct(r["referrer_host"])),
        landingPages: tally(downloads, (r) => unknownPath(r["landing_path"])),
        downloadPages: tally(downloads, (r) => unknownPath(r["source_path"])),
        campaigns: tally(
          downloads.filter((r) => campaign(r) !== null),
          (r) => campaign(r) as string,
        ),
      },
    };
  });

// ---------- Admin: Phase 1 first-party funnel ----------
// Reads the canonical analytics_events stream in the external project and
// aggregates the overview, funnel and breakdown tables in memory. The legacy
// download dashboard (adminDownloadFeed / adminTrafficSources) is untouched.
type FunnelRow = Record<string, unknown>;

const PDF_ACCESS_EVENTS = new Set(["pdf_open", "download"]);

export const adminPhase1Funnel = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; days?: number }) =>
    z
      .object({ accessToken: z.string().min(10), days: z.number().int().positive().max(365).optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const days = data.days ?? 7;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const admin = getSupabaseAdmin();
    const rows: FunnelRow[] = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 60000; offset += pageSize) {
      const { data: page, error } = await admin
        .from("analytics_events")
        .select(
          "event_name, occurred_at, visitor_id, session_id, is_new_visitor, publication_id, publication_title, publication_series, publisher, parsha, device_type, source_group, metadata",
        )
        .gte("occurred_at", since)
        .order("occurred_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) {
        // Table may not exist yet before the migration is applied.
        return { ok: false as const, reason: error.message, days };
      }
      const list = (page ?? []) as FunnelRow[];
      rows.push(...list);
      if (list.length < pageSize) break;
    }

    const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

    // Per-session rollup.
    type SessionAgg = {
      visitorId: string | null;
      isNew: boolean;
      device: string;
      source: string;
      impressions: Set<string>;
      clicks: Set<string>;
      accesses: Set<string>;
      downloads: Set<string>;
      downloadEvents: number;
      activeSeconds: number;
    };
    const sessions = new Map<string, SessionAgg>();
    const visitors = new Set<string>();
    const returningVisitors = new Set<string>();

    type PubAgg = {
      title: string;
      parsha: string | null;
      series: string | null;
      publisher: string | null;
      impressions: Set<string>;
      clicks: Set<string>;
      accesses: Set<string>;
      downloads: Set<string>;
    };
    const pubs = new Map<string, PubAgg>();

    for (const r of rows) {
      const sessionId = s(r["session_id"]);
      const visitorId = s(r["visitor_id"]);
      if (!sessionId) continue;

      let agg = sessions.get(sessionId);
      if (!agg) {
        agg = {
          visitorId,
          isNew: r["is_new_visitor"] === true,
          device: s(r["device_type"]) ?? "unknown",
          source: s(r["source_group"]) ?? "Direct",
          impressions: new Set(),
          clicks: new Set(),
          accesses: new Set(),
          downloads: new Set(),
          downloadEvents: 0,
          activeSeconds: 0,
        };
        sessions.set(sessionId, agg);
      }
      if (r["is_new_visitor"] === true) agg.isNew = true;
      if (visitorId) {
        visitors.add(visitorId);
        if (r["is_new_visitor"] !== true) returningVisitors.add(visitorId);
      }

      const name = s(r["event_name"]);
      const pubId = s(r["publication_id"]);
      const key = pubId ? `${sessionId}::${pubId}` : null;

      if (pubId) {
        let p = pubs.get(pubId);
        if (!p) {
          p = {
            title: s(r["publication_title"]) ?? "Untitled",
            parsha: s(r["parsha"]),
            series: s(r["publication_series"]),
            publisher: s(r["publisher"]),
            impressions: new Set(),
            clicks: new Set(),
            accesses: new Set(),
            downloads: new Set(),
          };
          pubs.set(pubId, p);
        }
        if (!p.parsha) p.parsha = s(r["parsha"]);
        if (!p.series) p.series = s(r["publication_series"]);
        if (!p.publisher) p.publisher = s(r["publisher"]);
      }

      if (name === "heartbeat") {
        const meta = (r["metadata"] ?? {}) as Record<string, unknown>;
        const delta = Number(meta["active_seconds"] ?? meta["delta"] ?? 0);
        if (Number.isFinite(delta) && delta > 0) agg.activeSeconds += Math.min(delta, 20);
        continue;
      }

      if (!key || !pubId) continue;
      const p = pubs.get(pubId)!;

      if (name === "publication_impression") {
        agg.impressions.add(key);
        p.impressions.add(key);
      } else if (name === "publication_click") {
        agg.clicks.add(key);
        p.clicks.add(key);
      }
      if (name && PDF_ACCESS_EVENTS.has(name)) {
        // A viewer load plus a download click count as ONE access.
        agg.accesses.add(key);
        p.accesses.add(key);
      }
      if (name === "download") {
        agg.downloads.add(key);
        p.downloads.add(key);
        agg.downloadEvents += 1;
      }
    }

    const all = [...sessions.values()];
    const sessionCount = all.length;
    const sum = (fn: (a: SessionAgg) => number) => all.reduce((n, a) => n + fn(a), 0);

    const totalImpressions = sum((a) => a.impressions.size);
    const totalClicks = sum((a) => a.clicks.size);
    const totalAccesses = sum((a) => a.accesses.size);
    const totalDownloads = sum((a) => a.downloads.size);
    const convertedSessions = all.filter((a) => a.downloads.size > 0).length;
    const activeTotal = sum((a) => a.activeSeconds);

    const group = <K extends string>(keyOf: (a: SessionAgg) => K) => {
      const m = new Map<
        string,
        { key: string; sessions: number; clicks: number; accesses: number; downloads: number }
      >();
      for (const a of all) {
        const k = keyOf(a);
        const e = m.get(k) ?? { key: k, sessions: 0, clicks: 0, accesses: 0, downloads: 0 };
        e.sessions += 1;
        e.clicks += a.clicks.size;
        e.accesses += a.accesses.size;
        e.downloads += a.downloads.size;
        m.set(k, e);
      }
      return [...m.values()].sort((x, y) => y.sessions - x.sessions);
    };

    const newVsReturning = ["new", "returning"].map((label) => {
      const subset = all.filter((a) => (a.isNew ? "new" : "returning") === label);
      return {
        key: label,
        sessions: subset.length,
        accesses: subset.reduce((n, a) => n + a.accesses.size, 0),
        downloads: subset.reduce((n, a) => n + a.downloads.size, 0),
        convertedSessions: subset.filter((a) => a.downloads.size > 0).length,
      };
    });

    const publications = [...pubs.entries()]
      .map(([id, p]) => ({
        id,
        title: p.title,
        parsha: p.parsha,
        series: p.series,
        publisher: p.publisher,
        impressions: p.impressions.size,
        clicks: p.clicks.size,
        accesses: p.accesses.size,
        downloads: p.downloads.size,
      }))
      .sort((a, b) => b.downloads - a.downloads || b.clicks - a.clicks)
      .slice(0, 40);

    return {
      ok: true as const,
      days,
      totals: {
        uniqueVisitors: visitors.size,
        sessions: sessionCount,
        returningVisitors: returningVisitors.size,
        pdfAccesses: totalAccesses,
        downloads: totalDownloads,
        conversionRate: sessionCount ? convertedSessions / sessionCount : 0,
        avgActiveSeconds: sessionCount ? Math.round(activeTotal / sessionCount) : 0,
      },
      funnel: {
        sessions: sessionCount,
        impressions: totalImpressions,
        clicks: totalClicks,
        accesses: totalAccesses,
        downloads: totalDownloads,
      },
      bySource: group((a) => a.source),
      byDevice: group((a) => a.device),
      newVsReturning,
      publications,
      rawEventCount: rows.length,
    };
  });
