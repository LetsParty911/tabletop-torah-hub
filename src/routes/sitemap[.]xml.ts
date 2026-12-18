import { createFileRoute } from "@tanstack/react-router";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { canonicalPublicationSlug } from "@/lib/publication-slug";
import { readingPagePath, readingSlug, isYomTovReading } from "@/lib/reading-page";
import { canonicalLibraryReading } from "@/lib/reading-library";
import { latestSitemapDate } from "@/lib/sitemap-lastmod";
import { evergreenParshaSlugs } from "@/lib/permanent-parsha-content";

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

          // pdfs.created_at is an insertion timestamp. There is no updated_at
          // column; week_of is a reading date, not a modification timestamp.
          type PdfRow = {
            id: string;
            publication_id: string | null;
            parsha_key: string | null;
            jewish_year: number | null;
            created_at: string | null;
          };
          const rows: PdfRow[] = [];
          for (let offset = 0; ; offset += 500) {
            const page = await admin.from("pdfs")
              .select("id, publication_id, parsha_key, jewish_year, created_at")
              .eq("published", true)
              .order("id", { ascending: true })
              .range(offset, offset + 499)
              .abortSignal(AbortSignal.timeout(8000));
            if (page.error || !page.data) throw new Error("Published sitemap lookup failed");
            rows.push(...page.data as PdfRow[]);
            if (page.data.length < 500) break;
          }

          const pubs = await admin.from("publications")
            .select("id, name").eq("active", true)
            .order("name", { ascending: true }).abortSignal(AbortSignal.timeout(8000));
          if (pubs.error) throw pubs.error;
          const publicationDates = new Map<string, string | null>();
          for (const row of rows) {
            if (!row.publication_id) continue;
            publicationDates.set(row.publication_id, latestSitemapDate(
              publicationDates.get(row.publication_id) ?? null, toLastmod(row.created_at)));
          }
          for (const pub of pubs.data ?? []) {
            if (!publicationDates.has(pub.id as string)) continue;
            urls.push({
              loc: `${SITE_URL}/publication/${canonicalPublicationSlug(pub)}`,
              lastmod: publicationDates.get(pub.id as string) ?? null,
              priority: "0.7",
            });
          }

          const collectionDates = new Map<string, string | null>();
          for (const row of rows) {
            // No reliable "last modified" column is available. Creation is
            // the known date, not a claim about later edits.
            const best = toLastmod(row.created_at);
            urls.push({
              loc: `${SITE_URL}/view/${row.id}`,
              lastmod: best,
              priority: "0.6",
            });

            if (row.parsha_key && row.jewish_year) {
              // A reading date is not a modification timestamp. Only use real
              // updated/created timestamps for the containing page's lastmod.
              const changed = toLastmod(row.created_at);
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
