import { collectionSchema } from "@/lib/collection-schema";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { SmallPdfImage } from "@/components/SmallPdfImage";
import { BookOpen, ArrowLeft } from "lucide-react";
import { listPublicationPages, type PublicationPageSummary } from "@/integrations/supabase/publication-pages.functions";
import { audienceDisplay } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { leadWithPublicationTitle } from "@/lib/publication-description";
import { SiteFooter } from "@/components/SiteFooter";
import { resolveListingCover } from "@/lib/originals-promotion";
import { TFTT_ORIGINAL_EDITION_SERIES, tfttOriginalSeriesById } from "@/lib/tftt-originals";

export const Route = createFileRoute("/publications")({
  loader: () => listPublicationPages(),
  head: ({ loaderData }) => {
    const title = "Browse Torah Publications | Torah For The Table";
    const description =
      "Browse recurring Torah publications curated by Torah For The Table and find current and earlier editions in one place.";
    const url = "https://torahforthetable.com/publications";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: "Browse Torah Publications" },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
      ],
      scripts: [collectionSchema(title, url,
        (loaderData?.publications ?? []).map(pub => ({ name: pub.name, url: `https://torahforthetable.com/publication/${pub.slug}` })))],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: PublicationsPage,
});

function PublicationsPage() {
  const { publications } = Route.useLoaderData();
  const [query, setQuery] = useState("");
  const [failedCovers, setFailedCovers] = useState<Record<string, string>>({});
  const markFailed = (id: string, src: string) => setFailedCovers(prev => ({ ...prev, [id]: src }));
  const matches = (p: PublicationPageSummary) => [tfttOriginalSeriesById(p.id)?.title, p.name, p.publisher, p.default_description].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const originalPublications = TFTT_ORIGINAL_EDITION_SERIES.flatMap((series) =>
    publications.filter((publication) => publication.id === series.id && matches(publication)),
  );
  const otherPublications = publications.filter((publication) => !TFTT_ORIGINAL_EDITION_SERIES.some(series => series.id === publication.id) && matches(publication)).sort((a,b) => (tfttOriginalSeriesById(a.id)?.title ?? a.name).localeCompare(tfttOriginalSeriesById(b.id)?.title ?? b.name));

  const matchCount = originalPublications.length + otherPublications.length;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <Link
          to="/archive"
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Archive
        </Link>

        <section className="parchment-frame mt-5">
          <div className="parchment-panel text-center">
            <p className="font-sans text-[0.7rem] font-bold uppercase tracking-[0.2em] text-accent-readable">
              Browse by source
            </p>
            <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-bold text-primary">
              Publications
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm sm:text-base leading-relaxed text-muted-foreground">
              Find a publication you already enjoy, then see all of its available editions in one place.
            </p>
          </div>
        </section>

        <div className="mt-6"><label htmlFor="publication-search" className="block text-sm font-medium text-primary">Find a publication</label><input id="publication-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by title or publisher" className="mt-2 w-full rounded-md border border-accent/40 bg-background px-3 py-2 text-base" /></div>
        <p role="status" className="mt-2 text-sm text-muted-foreground">{`${matchCount} matching ${matchCount === 1 ? "publication" : "publications"}`}</p>
        {matchCount === 0 && <section className="mt-6 rounded-xl border border-accent/30 bg-card/40 p-6 text-center"><h2 className="font-serif text-xl font-bold text-primary">{query.trim() ? "No matching publications" : "No publications are available yet"}</h2><p className="mt-2 text-sm text-muted-foreground">{query.trim() ? "Try a different title or publisher." : "Check the weekly collection for updates."}</p>{query.trim() && <button type="button" onClick={() => setQuery("")} className="mt-3 min-h-11 rounded-full border border-accent/50 px-5 text-sm font-semibold text-primary hover:bg-accent/10">Clear search</button>}</section>}
        {originalPublications.length > 0 && (
          <section className="mt-8" aria-labelledby="original-series-heading">
            <h2 id="original-series-heading" className="font-serif text-2xl font-bold text-primary">Our Originals</h2>
            <p className="mt-1 text-sm text-muted-foreground">Torah For The Table original publications prepared for the Shabbos table, ready to read or print.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
              {renderPublicationCards(originalPublications, failedCovers, markFailed)}
            </div>
          </section>
        )}
        {otherPublications.length > 0 && <section className="mt-8" aria-labelledby="other-publications-heading">
          <h2 id="other-publications-heading" className="font-serif text-2xl font-bold text-primary">More Torah Publications</h2>
          <p className="mt-1 text-sm text-muted-foreground">Browse other available publications and their earlier editions.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {renderPublicationCards(otherPublications, failedCovers, markFailed)}
          </div>
        </section>}
      </div>
      <SiteFooter />
    </div>
  );
}

function renderPublicationCards(publications: PublicationPageSummary[], failedCovers: Record<string, string>, markFailed: (id: string, src: string) => void) {
  return publications.map((publication) => {
            const original = tfttOriginalSeriesById(publication.id);
            const cover = resolveListingCover(publication.id, publication.thumb_url, publication.small_thumb_url);
            const meta = [
              audienceDisplay(publication.default_audience, publication.name, publication.id),
              formatTypeLabel(publication.default_format_type),
              `${publication.edition_count} ${publication.edition_count === 1 ? "edition" : "editions"}`,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <Link
                key={publication.id}
                to="/publication/$slug"
                params={{ slug: publication.slug }}
                className="group rounded-xl border border-accent/30 bg-background/60 p-4 sm:p-5 transition-colors hover:border-accent/70 hover:bg-card/40"
              >
                <div className="flex items-start gap-3">
                  <div className={`${cover.series ? "h-20" : "h-[83px]"} w-16 shrink-0 overflow-hidden rounded-sm border border-accent/40 bg-card`}>
                    {cover.src && failedCovers[publication.id] !== cover.src ? <SmallPdfImage key={cover.src} src={cover.src} verifiedSmallSrc={cover.smallSrc} onUnavailable={() => markFailed(publication.id, cover.src!)} alt="" width={64} height={cover.series ? 80 : 83} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center"><BookOpen className="h-5 w-5" /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-serif text-lg sm:text-xl font-bold text-primary group-hover:text-accent group-hover:underline">
                      {original?.title ?? publication.name}
                    </h3>
                    {publication.publisher && (
                      <p className="mt-0.5 text-xs text-muted-foreground">Published by {publication.publisher}</p>
                    )}
                    <p className="mt-2 text-sm font-medium text-muted-foreground">
                      {meta}
                    </p>
                    {(original || publication.default_description) && (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {original?.shortDescription ?? leadWithPublicationTitle(publication.name, publication.default_description)}
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            );
          });
}
