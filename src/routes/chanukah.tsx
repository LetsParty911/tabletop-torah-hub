import { createFileRoute, Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { CollectionShare } from "@/components/CollectionShare";
import { DownloadToPrintButton } from "@/components/DownloadToPrintButton";
import { listChanukahResources } from "@/integrations/supabase/chanukah.functions";
import { CHANUKAH_DESCRIPTION, CHANUKAH_INSIGHTS, CHANUKAH_PATH, CHANUKAH_TITLE } from "@/lib/chanukah-content";
import { permanentParshaSlug, canonicalLibraryReading } from "@/lib/reading-library";
import { formatReadingLabel } from "@/lib/parshiyos";
import { fitPageTitle } from "@/lib/page-title";

const url = "https://torahforthetable.com" + CHANUKAH_PATH;
export const Route = createFileRoute("/chanukah")({
  loader: () => listChanukahResources(),
  head: ({ loaderData }) => ({
    meta: [
      { title: fitPageTitle(CHANUKAH_TITLE) },
      { name: "description", content: CHANUKAH_DESCRIPTION },
      { property: "og:title", content: CHANUKAH_TITLE },
      { property: "og:description", content: CHANUKAH_DESCRIPTION },
      { property: "og:url", content: url },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Torah For The Table" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [{ type: "application/ld+json", children: JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "CollectionPage", name: CHANUKAH_TITLE, description: CHANUKAH_DESCRIPTION, url,
          isPartOf: { "@type": "WebSite", name: "Torah For The Table", url: "https://torahforthetable.com" },
          ...(loaderData?.resources.length ? { mainEntity: { "@type": "ItemList", numberOfItems: loaderData.resources.length,
            itemListElement: loaderData.resources.map((r, index) => ({ "@type": "ListItem", position: index + 1, name: r.title, url: "https://torahforthetable.com/view/" + r.id })) } } : {}),
        },
        { "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: "https://torahforthetable.com/" },
          { "@type": "ListItem", position: 2, name: "Divrei Torah", item: "https://torahforthetable.com/divrei-torah-parsha" },
          { "@type": "ListItem", position: 3, name: "Chanukah", item: url },
        ] },
      ],
    }) }],
  }),
  component: ChanukahPage,
});

function ChanukahPage() {
  const { resources, unavailable } = Route.useLoaderData();
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Link to="/" className="hover:text-primary hover:underline">Home</Link>
          <span aria-hidden="true">/</span>
          <Link to="/divrei-torah-parsha" className="hover:text-primary hover:underline">Divrei Torah</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="font-medium text-primary">Chanukah</span>
        </nav>
        <header className="mt-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-accent-readable">Torah for Chanukah</p>
          <h1 className="mt-2 font-serif text-3xl font-bold text-primary sm:text-5xl">{CHANUKAH_TITLE}</h1>
          <p className="mx-auto mt-3 max-w-3xl text-base leading-relaxed text-muted-foreground">{CHANUKAH_DESCRIPTION}</p>
          <p className="mt-2 text-sm text-muted-foreground">Free to read and print. No account required.</p>
          <CollectionShare path={CHANUKAH_PATH} title={CHANUKAH_TITLE} />
        </header>
        <section aria-labelledby="chanukah-printables" className="mt-8">
          <h2 id="chanukah-printables" className="font-serif text-2xl font-bold text-primary">Printable Chanukah selections</h2>
          <p className="mt-2 text-sm text-muted-foreground">Explore dedicated Chanukah selections and weekly publications containing Chanukah material. Each remains in its original collection.</p>
          {unavailable ? <p className="mt-4 rounded-xl border border-accent/25 p-4 text-sm text-muted-foreground">The PDF list is temporarily unavailable. The Torah insights below remain available.</p>
            : resources.length === 0 ? <p className="mt-4 rounded-xl border border-accent/25 p-4 text-sm text-muted-foreground">Published Chanukah selections will appear here as they are added.</p>
            : <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {resources.map(resource => {
                const canonical = resource.parsha_key ? canonicalLibraryReading(resource.parsha_key) : undefined;
                const parshaSlug = permanentParshaSlug(resource.parsha_key);
                const readingLabel = canonical ? formatReadingLabel(canonical) : resource.parsha_key;
                return <article key={resource.id} className="flex h-full flex-col rounded-xl border border-accent/30 bg-background/65 p-5">
                  <div className="flex items-start gap-3">
                    <FileText className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-accent-readable">{resource.relevance === "dedicated" ? "Chanukah selection" : "Includes Chanukah material"}</p>
                      <h3 className="mt-1 font-serif text-lg font-bold text-primary">
                        <Link to="/view/$id" params={{ id: resource.id }} className="hover:underline">{resource.title}</Link>
                      </h3>
                      {(readingLabel || resource.jewish_year || resource.page_count) && <p className="mt-2 text-sm text-muted-foreground">
                        {readingLabel && (parshaSlug ? <Link to="/parsha/$slug" params={{ slug: parshaSlug }} className="underline hover:text-primary">{readingLabel}</Link> : readingLabel)}
                        {resource.jewish_year ? ` · ${resource.jewish_year}` : ""}
                        {resource.page_count ? ` · ${resource.page_count} ${resource.page_count === 1 ? "page" : "pages"}` : ""}
                      </p>}
                      {resource.description && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{resource.description}</p>}
                    </div>
                  </div>
                  <div className="mt-auto pt-4"><DownloadToPrintButton href={`/view/${resource.id}/pdf`} publicationId={resource.id} publicationTitle={resource.title} labelYear={resource.jewish_year} className="w-full" /></div>
                </article>;
              })}
            </div>}
        </section>
        <section aria-labelledby="chanukah-insights" className="mt-9">
          <h2 id="chanukah-insights" className="font-serif text-2xl font-bold text-primary">Short Chanukah Divrei Torah for the table</h2>
          <div className="mt-4 grid gap-4">
            {CHANUKAH_INSIGHTS.map(insight => <article key={insight.title} className="rounded-xl border border-accent/30 bg-card/30 p-5">
              <h3 className="font-serif text-xl font-bold text-primary">{insight.title}</h3>
              <p className="mt-2 leading-relaxed text-foreground">{insight.text}</p>
              <p className="mt-2 text-sm text-muted-foreground">Source: <a href={insight.sourceUrl} className="underline">{insight.source}</a></p>
              <p className="mt-3 text-sm text-foreground"><strong>Table Talk:</strong> {insight.discussion}</p>
            </article>)}
          </div>
        </section>
        <section className="mt-9 rounded-xl border border-accent/30 bg-card/25 p-5">
          <h2 className="font-serif text-xl font-bold text-primary">More Torah for your Shabbos table</h2>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-3 text-sm font-medium text-primary">
            <Link to="/parsha/$slug" params={{ slug: "vayeishev" }} className="underline">Parshas Vayeishev</Link>
            <Link to="/parsha/$slug" params={{ slug: "mikeitz" }} className="underline">Parshas Mikeitz</Link>
            <Link to="/divrei-torah-parsha" className="underline">All parshiyos and Yom Tov collections</Link>
            <Link to="/publications" className="underline">All publications</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
