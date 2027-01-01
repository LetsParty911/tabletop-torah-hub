import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { standardizeCopy } from "@/lib/standardize-copy";
import { publicationLabel, PUBLICATION_LABELS } from "@/lib/badges";
import { readingChronoIndex } from "@/lib/parshiyos";
import { matchesParshaSearch, toParshaComparableKey } from "@/lib/parsha-normalize";
import { normalizeAudiences, audienceDisplay, type AudienceKey } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { editorialSortValue, tfttOriginalSeriesById, renameLegacySeriesText, originalDescriptionFallback } from "@/lib/tftt-originals";
import { matchesPageLength, type LengthFilter } from "@/lib/length-filter";
import { pdfThumbUrl } from "@/integrations/supabase/api.functions";
import { pdfDisplayTitle } from "@/lib/pdf-display-title";
import { safePublicationDescription } from "@/lib/publication-description";
import { publicationFilterName } from "@/lib/publication-filter";
import { readThumbnailInventory } from "@/lib/verified-thumbnails.server";
import { verifiedMediumThumbnailUrl, verifiedSmallThumbnailUrl } from "@/lib/verified-thumbnails";
import { CatalogueFailure, failureKind, retryRead, optionalRead } from "@/lib/weekly-reliability";
import { weeklyDiagnostic } from "@/lib/weekly-diagnostics.server";

export type ArchivePdfAll = {
  id: string;
  title: string;
  publisher: string | null;
  publication: string | null;
  subtitle: string | null;
  description: string | null;
  audience: string | null;
  format_type: string | null;
  content_type: string | null;
  page_count: number | null;
  badge: string | null;
  thumb_url: string | null;
  small_thumb_url?: string | null;
  medium_thumb_url?: string | null;
};

export type ArchiveParshaAll = { parshaKey: string; pdfs: ArchivePdfAll[] };
export type ArchiveYearAll = { year: number; parshiyos: ArchiveParshaAll[]; totalPdfs?: number; totalParshiyos?: number };

export type ArchivePageInput = {
  year: string;
  parsha: string;
  audience: "All" | AudienceKey;
  q: string;
  length: LengthFilter;
  type: string;
  pub: string;
  page: number;
};

export type ArchivePageResult = {
  years: ArchiveYearAll[];
  yearOptions: number[];
  allParshiyos: string[];
  typeOptions: string[];
  publicationOptions: string[];
  audienceCounts: Record<"All" | AudienceKey, number>;
  totalPdfs: number;
  totalPages: number;
  safePage: number;
  archiveTotal: number;
};

const PAGE_SIZE = 48;

const inputSchema = z.object({
  year: z.string().max(10),
  parsha: z.string().max(60),
  audience: z.enum(["All", "Children", "Families", "Adults"]),
  q: z.string().max(100),
  length: z.enum(["All", "short", "medium", "long", "study"]),
  type: z.string().max(60),
  pub: z.string().max(120),
  page: z.number().int().min(1).max(999),
});

function resourceType(r: ArchivePdfAll): string | null {
  return r.content_type === "Questions & Answers"
    ? "Questions & Answers"
    : formatTypeLabel(r.format_type);
}


function canonicalPub(r: ArchivePdfAll): string | null {
  return publicationFilterName(r);
}

export const listArchiveAll = createServerFn({ method: "GET" })
  .inputValidator((input: ArchivePageInput) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    const admin = getSupabaseAdmin();

    // Independent reads run together (previously three sequential round trips).
    // The thumbnail inventory is one shared, briefly cached batch per isolate.
    // Query builders are lazy thenables: Promise.resolve starts the request now.
    const pubsPromise = optionalRead(Promise.resolve(admin.from("publications").select("id, name, publisher, sort_order")), { data: null }, 3000);
    const thumbsPromise = optionalRead(readThumbnailInventory(admin), null, 3000);

    // PostgREST caps returned rows. Preserve all historical editions and
    // filter/count only a complete read; retry a fresh paginated query.
    const rows = await retryRead(async signal => {
      const all = [];
      for (let from = 0; from < 50_000; from += 1000) {
        let query = admin.from("pdfs")
          .select(
            "id, title, subtitle, parsha_key, jewish_year, created_at, description, audience, format_type, content_type, page_count, badge, publication, publication_id",
          )
          .eq("published", true)
          .order("jewish_year", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: true });
        if (typeof query.retry === "function") query = query.retry(false);
        const result = await query.abortSignal(signal).range(from, from + 999);
        if (result.error) throw new CatalogueFailure(failureKind(result.error, result.status));
        if (!Array.isArray(result.data)) throw new CatalogueFailure("permanent");
        all.push(...result.data);
        if (result.data.length < 1000) return all;
      }
      throw new CatalogueFailure("permanent");
    }, (event, kind, attempt) => weeklyDiagnostic(event, "archive_catalogue", kind, attempt),
    { attempts: 2, timeoutMs: 3000, budgetMs: 6500 });

    const { data: pubs } = await pubsPromise;

    const pubMap = new Map<string, { name: string; publisher: string | null; sort_order: number }>(
      (pubs ?? []).map((p: any) => [
        p.id as string,
        {
          name: tfttOriginalSeriesById(p.id as string)?.title ?? renameLegacySeriesText(p.name as string),
          publisher: (p.publisher as string | null) ?? null,
          sort_order: typeof p.sort_order === "number" ? p.sort_order : 999999,
        },
      ]),
    );

    type InternalPdf = ArchivePdfAll & {
      publication_id?: string | null;
      year: number;
      parshaKey: string;
      created_at: string;
      sort_order: number;
    };

    const all: InternalPdf[] = [];
    for (const row of rows ?? []) {
      const year = typeof row.jewish_year === "number" ? row.jewish_year : 0;
      const parshaKey = (row.parsha_key as string | null)?.trim();
      if (!year || !parshaKey) continue;

      const canonical = row.publication_id
        ? pubMap.get(row.publication_id as string)
        : undefined;
      const original = tfttOriginalSeriesById(row.publication_id as string | null);

      all.push({
        id: row.id as string,
        publication_id: (row.publication_id as string | null) ?? null,
        title: pdfDisplayTitle(row.title as string, original?.title ?? canonical?.name, row.publication_id as string | null),
        publisher: canonical?.publisher ?? null,
        publication: renameLegacySeriesText(
          original?.title ?? canonical?.name ??
          (row.publication && PUBLICATION_LABELS[row.publication as string]
            ? publicationLabel(row.publication as string)
            : (row.publication as string | null) ?? null)
        ),
        subtitle: safePublicationDescription(row.title, renameLegacySeriesText(standardizeCopy((row.subtitle as string | null) ?? null))),
        description: originalDescriptionFallback(row.publication_id, safePublicationDescription(row.title, renameLegacySeriesText(standardizeCopy((row.description as string | null) ?? null)))),
        audience: audienceDisplay(row.audience ?? null, row.title, row.publication_id),
        format_type: (row.format_type as string | null) ?? null,
        content_type: (row.content_type as string | null) ?? null,
        page_count: typeof row.page_count === "number" ? row.page_count : null,
        badge: (row.badge as string | null) ?? null,
        thumb_url: pdfThumbUrl(row.id as string, (row.publication_id as string | null) ?? null),
        year,
        parshaKey,
        created_at: (row.created_at as string | null) ?? "",
        sort_order: editorialSortValue((row.publication_id as string | null) ?? null, canonical?.sort_order ?? 999999),
      });
    }

    const archiveTotal = all.length;
    const yearOptions = Array.from(new Set(all.map((r) => r.year))).sort((a, b) => b - a);
    const allParshiyos = Array.from(new Set(all.map((r) => r.parshaKey))).sort();
    const typeOptions = Array.from(
      new Set(all.map((r) => resourceType(r)).filter((v): v is string => !!v)),
    ).sort((a, b) => a.localeCompare(b));
    const publicationOptions = Array.from(
      new Set(all.map((r) => canonicalPub(r)).filter((v): v is string => !!v)),
    ).sort((a, b) => a.localeCompare(b));

    const q = renameLegacySeriesText(data.q.trim());
    const baseMatches = (r: InternalPdf, includeAudience: boolean) => {
      if (data.year !== "all" && String(r.year) !== data.year) return false;
      if (data.parsha !== "all" && toParshaComparableKey(r.parshaKey) !== toParshaComparableKey(data.parsha)) return false;
      if (q && !matchesParshaSearch(q, r)) return false;
      if (!matchesPageLength(r.page_count, data.length)) return false;
      if (data.type !== "All" && resourceType(r) !== data.type) return false;
      if (data.pub !== "All" && canonicalPub(r) !== data.pub) return false;
      if (
        includeAudience &&
        data.audience !== "All" &&
        !normalizeAudiences(r.audience, r.title, r.publication_id).includes(data.audience)
      ) return false;
      return true;
    };

    const audienceCounts: Record<"All" | AudienceKey, number> = {
      All: 0,
      Children: 0,
      Families: 0,
      Adults: 0,
    };
    for (const r of all) {
      if (!baseMatches(r, false)) continue;
      audienceCounts.All += 1;
      for (const audience of normalizeAudiences(r.audience, r.title, r.publication_id)) {
        audienceCounts[audience] += 1;
      }
    }

    const filtered = all.filter((r) => baseMatches(r, true));

    filtered.sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      const ia = readingChronoIndex(a.parshaKey);
      const ib = readingChronoIndex(b.parshaKey);
      if (ia >= 0 && ib >= 0 && ia !== ib) return ib - ia;
      if (ia >= 0 && ib < 0) return -1;
      if (ib >= 0 && ia < 0) return 1;
      if (a.parshaKey !== b.parshaKey) {
        if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
        return a.parshaKey.localeCompare(b.parshaKey);
      }
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.title.localeCompare(b.title);
    });

    const yearTotals = new Map<number, { count: number; readings: Set<string> }>();
    for (const row of filtered) {
      const entry = yearTotals.get(row.year) ?? { count: 0, readings: new Set<string>() };
      entry.count += 1;
      entry.readings.add(toParshaComparableKey(row.parshaKey));
      yearTotals.set(row.year, entry);
    }
    const totalPdfs = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalPdfs / PAGE_SIZE));
    const safePage = Math.min(data.page, totalPages);
    const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    // A single batched inventory; only show WebPs confirmed against the current PNG ETag.
    // Missing/unavailable inventory retains the original cover without a speculative 404.
    const inventory = pageRows.length ? await thumbsPromise : null;
    const verifiedThumbnails = inventory?.smallPaths ?? new Map<string, string>();

    const yearMap = new Map<number, Map<string, ArchivePdfAll[]>>();
    for (const row of pageRows) {
      if (!yearMap.has(row.year)) yearMap.set(row.year, new Map());
      const parshaMap = yearMap.get(row.year);
      if (!parshaMap) continue;
      if (!parshaMap.has(row.parshaKey)) parshaMap.set(row.parshaKey, []);
      const {
        year: _year,
        parshaKey: _parsha,
        created_at: _created,
        sort_order: _sort,
        publication_id: _publicationId,
        ...pdf
      } = row;
      parshaMap.get(row.parshaKey)?.push({
        ...pdf,
        thumb_url: pdfThumbUrl(row.id, row.publication_id, inventory?.originalVersions.get(row.id)),
        small_thumb_url: verifiedSmallThumbnailUrl(row.thumb_url, row.id, verifiedThumbnails),
        medium_thumb_url: verifiedSmallThumbnailUrl(row.thumb_url, row.id, verifiedThumbnails)
          ? verifiedMediumThumbnailUrl(
              row.thumb_url,
              row.id,
              inventory?.mediumPaths ?? new Map<string, string>(),
            )
          : null,
      });
    }

    const years: ArchiveYearAll[] = Array.from(yearMap.entries()).map(([year, parshaMap]) => ({
      year,
      totalPdfs: yearTotals.get(year)?.count,
      totalParshiyos: yearTotals.get(year)?.readings.size,
      parshiyos: Array.from(parshaMap.entries()).map(([parshaKey, pdfs]) => ({
        parshaKey,
        pdfs,
      })),
    }));

    return {
      years,
      yearOptions,
      allParshiyos,
      typeOptions,
      publicationOptions,
      audienceCounts,
      totalPdfs,
      totalPages,
      safePage,
      archiveTotal,
    } satisfies ArchivePageResult;
  });
