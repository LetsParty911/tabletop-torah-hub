import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { BookOpen, ArrowLeft } from "lucide-react";
import { getPublicationPage } from "@/integrations/supabase/publication-pages.functions";
import { formatReadingLabel } from "@/lib/parshiyos";
import { audienceDisplay } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { leadWithPublicationTitle } from "@/lib/publication-description";
import { publicationShareImages, publicationShareImageMeta } from "@/lib/publication-share-image";
import { isYomTovReading, readingSlug } from "@/lib/reading-page";
import { DownloadAndPrintButtons } from "@/components/DownloadAndPrintButtons";
import { PageShabbosTable } from "@/components/PageShabbosTable";
import { SiteFooter } from "@/components/SiteFooter";
import { fitPageTitle } from "@/lib/page-title";
import { tfttOriginalSeriesById } from "@/lib/tftt-originals";
import { PdfCoverThumbnail } from "@/components/PdfCoverThumbnail";
import { publicationDiscoveryTopic, discoveryTopicLinks } from "@/lib/publication-discovery";

export const Route = createFileRoute("/publication/$slug")({
  loader: async ({ params }) => {
    const result = await getPublicationPage({ data: { slug: params.slug } });
    if (!result.publication) throw notFound();
    // Historical publication links resolve permanently to their canonical series URL.
    if (params.slug !== result.publication.slug) {
      throw redirect({ to: "/publication/$slug", params: { slug: result.publication.slug }, statusCode: 301, replace: true });
    }
    return result;
  },
  head: ({ loaderData, params }) => {
    const publication = loaderData?.publication;
    const name = tfttOriginalSeriesById(publication?.id)?.title ?? publication?.name ?? "Publication";
    const topic = publicationDiscoveryTopic(publication?.id);
    const description = topic?.introduction ?? leadWithPublicationTitle(
      name,
      publication?.default_description?.trim() ||
        `${name} offers current and earlier printable editions on Torah For The Table.`,
    ) ?? "";
    const url = `https://torahforthetable.com/publication/${params.slug}`;
    const title = topic ? fitPageTitle(topic.title) : fitPageTitle(name, " — Divrei Torah & Printable Editions");
    const shareImages = publicationShareImages({ publicationId: publication?.id, title: publication ? name : null });
    const image = shareImages[0].url;

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: name },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        ...publicationShareImageMeta(shareImages, name),
        { name: "twitter:card", content: shareImages[0].mime === "image/webp" ? "summary" : "summary_large_image" },
        { name: "twitter:title", content: name },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        { name: "twitter:image:alt", content: name },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name,
            description,
            url,
            isPartOf: {
              "@type": "WebSite",
              name: "Torah For The Table",
              url: "https://torahforthetable.com",
            },
            mainEntity: {
              "@type": "ItemList",
              numberOfItems: loaderData?.editions?.length ?? 0,
              itemListElement: (loaderData?.editions ?? []).slice(0, 50).map((edition, index) => ({
                "@type": "ListItem",
                position: index + 1,
                name: edition.title,
                url: `https://torahforthetable.com/view/${edition.id}`,
              })),
            },
          }),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-serif text-3xl text-primary">Publication Not Found</h1>
      <p className="text-muted-foreground">This publication page is unavailable.</p>
      <Link to="/archive" className="text-accent underline">
        Browse the Archive
      </Link>
    </div>
  ),
  component: PublicationPage,
});

function PublicationPage() {
  const { publication, editions } = Route.useLoaderData();
  const displayName = tfttOriginalSeriesById(publication.id)?.title ?? publication.name;
  const latest = editions[0] ?? null;
  const topic = publicationDiscoveryTopic(publication.id);
  const earlier = editions.slice(1);
  const defaultMeta = [
    audienceDisplay(publication.default_audience, publication.name, publication.id),
    formatTypeLabel(publication.default_format_type),
  ]
    .filter(Boolean)
    .join(" · ");

  const editionMeta = (edition: (typeof editions)[number]) =>
    [
      audienceDisplay(edition.audience, edition.title, publication.id),
      formatTypeLabel(edition.format_type),
      typeof edition.page_count === "number"
        ? edition.page_count === 1
          ? "1 page · Short Vort"
          : `${edition.page_count} pages`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const EditionCard = ({ edition, prominent = false }: { edition: (typeof editions)[number]; prominent?: boolean }) => {
    const reading = formatReadingLabel(edition.parsha_key);
    const label = edition.jewish_year ? `${reading} ${edition.jewish_year}` : reading;
    const meta = editionMeta(edition);
    const editionTitle = tfttOriginalSeriesById(publication.id)?.title ?? edition.title;
    const description = leadWithPublicationTitle(editionTitle, edition.description || edition.subtitle);

    return (
      <article
        className={`rounded-xl border bg-background/65 p-4 sm:p-5 ${
          prominent ? "border-accent/60 shadow-sm" : "border-accent/30"
        }`}
      >
        <div className="float-left mr-3 mb-2">
          <PdfCoverThumbnail pdfId={edition.id} seriesPublicationId={publication.id} coverContext={prominent ? "listing" : "archive"} thumbnailUrl={edition.thumb_url} title={editionTitle} publicationName={displayName} publisher={publication.publisher} parsha={edition.parsha_key} jewishYear={edition.jewish_year} />
        </div>
        <p className="font-sans text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-accent-readable">
          {!isYomTovReading(edition.parsha_key) ? (
            <Link
              to="/parsha/$slug"
              params={{ slug: readingSlug(edition.parsha_key) }}
              className="inline-block py-1 underline decoration-accent/60 underline-offset-4 hover:text-primary"
            >
              {label}
            </Link>
          ) : (
            label
          )}
        </p>
        <h3 className="mt-1 font-serif text-lg sm:text-xl font-bold text-primary leading-snug">
          <Link to="/view/$id" params={{ id: edition.id }} className="inline-block py-0.5 hover:text-accent hover:underline">
            {editionTitle}
            {/* P22: each edition heading is unique for screen readers. */}
            {label && <span className="sr-only">{` — ${label}`}</span>}
          </Link>
        </h3>
        {meta && <p className="mt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{meta}</p>}
        {description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
        <div className="mt-4">
          <DownloadAndPrintButtons
            href={`/view/${edition.id}/pdf`}
            publicationId={edition.id}
            publicationName={displayName}
            publicationTitle={editionTitle}
            publisher={publication.publisher}
            publicationSeries={displayName}
            parsha={edition.parsha_key}
            labelYear={edition.jewish_year}
            className="w-full px-4 py-2.5"
          />
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <Link
          to="/archive"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Archive
        </Link>

        <section className="parchment-frame mt-5">
          <div className="parchment-panel">
            <div className="flex items-start gap-4">
              <div className="hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-primary">
                <BookOpen className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-sans text-[0.7rem] font-bold uppercase tracking-[0.2em] text-accent-readable">
                  Publication
                </p>
                <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-bold text-primary leading-tight">
                  {displayName}
                </h1>
                {publication.publisher && (
                  <p className="mt-1 text-sm text-muted-foreground">Published by {publication.publisher}</p>
                )}
                {defaultMeta && (
                  <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {defaultMeta}
                  </p>
                )}
                {(topic || publication.default_description) && (
                  <p className="mt-4 max-w-3xl font-serif text-base sm:text-lg leading-relaxed text-primary/85">
                    {topic?.introduction ?? leadWithPublicationTitle(displayName, publication.default_description)}
                  </p>
                )}
                <p className="mt-4 text-sm text-muted-foreground">
                  {editions.length} {editions.length === 1 ? "edition" : "editions"} currently in the Torah For The Table archive.
                </p>
              </div>
            </div>
          </div>
        </section>

        {editions.length > 0 && (
          <section className="mt-7 rounded-2xl border border-accent/25 bg-card/25 p-5 sm:p-6">
            <h2 className="font-serif text-2xl font-bold text-primary">About this Torah collection</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Torah For The Table currently has {editions.length} {editions.length === 1 ? "edition" : "editions"} of{" "}
              <span className="font-semibold text-primary">{displayName}</span>
              {publication.publisher ? `, published by ${publication.publisher}` : ""}. The available editions cover{" "}
              {new Set(editions.map((edition) => edition.parsha_key)).size}{" "}
              {new Set(editions.map((edition) => edition.parsha_key)).size === 1 ? "parsha or Yom Tov reading" : "parshiyos and Yom Tov readings"}
              {new Set(editions.map((edition) => edition.jewish_year).filter(Boolean)).size > 0
                ? ` across ${new Set(editions.map((edition) => edition.jewish_year).filter(Boolean)).size} Jewish year${new Set(editions.map((edition) => edition.jewish_year).filter(Boolean)).size === 1 ? "" : "s"}`
                : ""}.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Open an edition’s PDF directly in your browser, or tap its title to read more details. You can print or save the PDF using your browser controls. Parsha labels link to the permanent Divrei Torah page for that parsha.
            </p>
          </section>
        )}

        {latest && (
          <section className="mt-7">
            <p className="font-sans text-[0.7rem] font-bold uppercase tracking-[0.18em] text-accent-readable">
              Latest available
            </p>
            <div className="mt-2">
              <EditionCard edition={latest} prominent />
            </div>
            <PageShabbosTable key={latest.id} pdfId={latest.id} />
          </section>
        )}

        {topic && latest && (
          <section className="mt-8 rounded-2xl border border-accent/25 bg-card/25 p-5 sm:p-6">
            <h2 className="font-serif text-2xl font-bold text-primary">{topic.title}</h2>
            <h3 className="mt-4 font-serif text-lg font-bold text-primary">How to use it at your Shabbos table</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{topic.tableTip}</p>
            <h3 className="mt-5 font-serif text-lg font-bold text-primary">More printable Torah for your table</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {discoveryTopicLinks(topic.relatedIds).map(related => (
                <li key={related.id}><Link to="/publication/$slug" params={{ slug: related.slug }} className="inline-flex min-h-11 items-center rounded-full border border-accent/40 px-3 text-sm font-semibold text-primary hover:bg-accent/10">{related.title}</Link></li>
              ))}
            </ul>
            <Link to="/divrei-torah-parsha" className="mt-4 inline-block text-sm font-medium text-primary underline">Browse Divrei Torah by Parsha</Link>
          </section>
        )}

        {earlier.length > 0 && (
          <section className="mt-8">
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-primary">Earlier editions</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {earlier.map((edition) => (
                <EditionCard key={edition.id} edition={edition} />
              ))}
            </div>
          </section>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
