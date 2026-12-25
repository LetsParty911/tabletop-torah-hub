import { createFileRoute } from "@tanstack/react-router";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { canonicalPublicationSlug } from "@/lib/publication-slug";
import { readingPagePath, readingSlug, isYomTovReading } from "@/lib/reading-page";
import { canonicalLibraryReading } from "@/lib/reading-library";
import { latestSitemapDate } from "@/lib/sitemap-lastmod";
import { evergreenParshaSlugs } from "@/lib/permanent-parsha-content";
import { fetchAllRows } from "@/lib/fetch-all-rows";

const SITE_URL = "https://torahforthetable.com";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toLastmod(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().split("T")[0];
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        // No <lastmod> for static pages: there is no page-specific timestamp
        // to derive it from, and a generation-time date would be misleading.
        // Admin, offline, api, and /view/<id>/download are intentionally excluded.
        const urls: Array<{ loc: string; lastmod: string | null; priority: string }> = [
          { loc: `${SITE_URL}/`, lastmod: null, priority: "1.0" },
          { loc: `${SITE_URL}/archive`, lastmod: null, priority: "0.8" },
          { loc: `${SITE_URL}/divrei-torah-parsha`, lastmod: null, priority: "0.9" },
          { loc: `${SITE_URL}/publications`, lastmod: null, priority: "0.7" },
          { loc: `${SITE_URL}/brief-insights`, lastmod: null, priority: "0.5" },
          { loc: `${SITE_URL}/originals`, lastmod: null, priority: "0.7" },
          { loc: `${SITE_URL}/about`, lastmod: null, priority: "0.5" },
          { loc: `${SITE_URL}/contact`, lastmod: null, priority: "0.5" },
          { loc: `${SITE_URL}/privacy`, lastmod: null, priority: "0.5" },
        ];

        // Source-linked evergreen pages are independent of the current PDF inventory.
        const permanentParshaDates = new Map<string, string | null>(evergreenParshaSlugs().map(slug => [slug, null]));
        try {
          const admin = getSupabaseAdmin();
          // Use the public collection's RLS and validation, never the admin client for Gems.
          const { publicGemClient, parseGemRow } = await import("@/lib/hidden-gems.server");
          urls.push({ loc: `${SITE_URL}/hidden-gems`, lastmod: null, priority: "0.7" });
          for (let offset = 0; ; offset += 50) {
            const gems = await publicGemClient().from("hidden_gem_editions")
              .select("content, reading_date, status, source_verified, question")
              .eq("status", "published").order("reading_date", { ascending: false }).order("slug")
              .range(offset, offset + 49).abortSignal(AbortSignal.timeout(8000));
            if (gems.error || !gems.data) throw new Error("Hidden Gems sitemap lookup failed");
            for (const row of gems.data) {
              const gem = parseGemRow(row);
              urls.push({ loc: `${SITE_URL}/hidden-gems/${gem.content.slug}`, lastmod: null, priority: "0.6" });
            }
            if (gems.data.length < 50) break;
          }

          const pubs = await admin
            .from("publications")
            .select("id, name")
            .eq("active", true)
            .order("name", { ascending: true });
          if (!pubs.error) {
            // Hub lastmod comes from its published editions, not sitemap generation time.
            // Older database versions may lack updated_at; retain the original lookup
            // as a final fallback so publication pages stay discoverable.
            const linkedEditions = <T,>(columns: string) => fetchAllRows<T>((from, to) => admin
              .from("pdfs")
              .select(columns)
              .eq("published", true)
              .not("publication_id", "is", null)
              .order("id")
              .range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>);
            type LinkedRow = { publication_id: string | null; created_at?: string | null; updated_at?: string | null };
            const linkedWithUpdates = await linkedEditions<LinkedRow>("publication_id, created_at, updated_at");
            const linkedWithCreation = linkedWithUpdates.error
              ? await linkedEditions<LinkedRow>("publication_id, created_at")
              : linkedWithUpdates;
            const linked = linkedWithCreation.error
              ? await linkedEditions<LinkedRow>("publication_id")
              : linkedWithCreation;
            if (linked.error) throw linked.error;
            const publicationDates = new Map<string, string | null>();
            for (const row of linked.data ?? []) {
              const id = row.publication_id as string | null;
              if (!id) continue;
              const date = toLastmod(row.updated_at as string | null) ?? toLastmod(row.created_at as string | null);
              publicationDates.set(id, latestSitemapDate(publicationDates.get(id) ?? null, date));
            }
            for (const pub of pubs.data ?? []) {
              if (!publicationDates.has(pub.id as string)) continue;
              urls.push({
                loc: `${SITE_URL}/publication/${canonicalPublicationSlug(pub)}`,
                lastmod: publicationDates.get(pub.id as string) ?? null,
                priority: "0.7",
              });
            }
          } else {
            throw pubs.error;
          }

          // Prefer updated_at > week_of > created_at. updated_at / week_of may
          // not exist in all environments; fall back progressively.
          type PdfRow = {
            id: string;
            parsha_key: string | null;
            jewish_year: number | null;
            created_at: string | null;
            week_of?: string | null;
            updated_at?: string | null;
          };
          const publishedRows = (columns: string) => fetchAllRows<PdfRow>((from, to) => admin
            .from("pdfs")
            .select(columns)
            .eq("published", true)
            .order("id")
            .range(from, to) as unknown as PromiseLike<{ data: PdfRow[] | null; error: { message: string } | null }>);
          let pdfRows = await publishedRows("id, parsha_key, jewish_year, created_at, week_of, updated_at");
          if (pdfRows.error) pdfRows = await publishedRows("id, parsha_key, jewish_year, created_at, week_of");
          if (pdfRows.error) pdfRows = await publishedRows("id, parsha_key, jewish_year, created_at");
          if (pdfRows.error) throw pdfRows.error;
          const rows = pdfRows.data ?? [];

          const collectionDates = new Map<string, string | null>();
          for (const row of rows) {
            const best =
              toLastmod(row.updated_at) ??
              toLastmod(row.week_of) ??
              toLastmod(row.created_at);
            urls.push({
              loc: `${SITE_URL}/view/${row.id}`,
              lastmod: best,
              priority: "0.6",
            });

            if (row.parsha_key && row.jewish_year) {
              // A reading date is not a modification timestamp. Only use real
              // updated/created timestamps for the containing page's lastmod.
              const changed = toLastmod(row.updated_at) ?? toLastmod(row.created_at);
              const canonical = canonicalLibraryReading(row.parsha_key);
              const reading = canonical ?? row.parsha_key;
              const path = readingPagePath(reading, row.jewish_year);
              collectionDates.set(path, latestSitemapDate(collectionDates.get(path) ?? null, changed));
              const slug = readingSlug(reading);
              if (canonical && !isYomTovReading(reading)) {
                permanentParshaDates.set(slug, latestSitemapDate(permanentParshaDates.get(slug) ?? null, changed));
              }
            }
          }

          for (const [path, lastmod] of collectionDates) {
            urls.push({
              loc: `${SITE_URL}${path}`,
              lastmod,
              priority: "0.8",
            });
          }
        } catch (e) {
          console.error("sitemap unexpected error", e);
          return new Response("Sitemap temporarily unavailable", {
            status: 503,
            headers: { "Cache-Control": "no-store", "Retry-After": "300" },
          });
        }

        for (const [slug, lastmod] of permanentParshaDates) {
          urls.push({ loc: `${SITE_URL}/parsha/${slug}`, lastmod, priority: "0.9" });
        }

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((u) => {
    const lastmodTag = u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : "";
    return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`;
  })
  .join("\n")}
</urlset>
`;

        return new Response(xml, {
          status: 200,
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=3600",
          },
        });
      },
    },
  },
});
