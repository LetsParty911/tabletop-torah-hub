import { collectionSchema } from "@/lib/collection-schema";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { GematriaMotif } from "@/components/HiddenGem";
import { HIDDEN_GEMS_NAME, HIDDEN_GEMS_TAGLINE, homepageHiddenGem, formatGemReadingDate } from "@/lib/hidden-gems";

import { listHiddenGems } from "@/lib/hidden-gems.functions";

export const Route = createFileRoute("/hidden-gems")({
  validateSearch: (search: Record<string, unknown>): { page?: number } => ({ page: Math.max(0, Math.min(10000, Math.floor(Number(search["page"]) || 0))) }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 0 }),
  loader: ({ deps }) => listHiddenGems({ data: deps }),
  pendingComponent: () => <p role="status" className="p-8 text-muted-foreground">Loading Hidden Gems…</p>,
  component: HiddenGemsArchive,
  head: ({ loaderData }) => ({
    meta: [
      { title: "Hidden Gems of the Parsha | Torah For The Table" },
      { name: "description", content: HIDDEN_GEMS_TAGLINE },
      { property: "og:title", content: "Hidden Gems of the Parsha | Torah For The Table" },
      { property: "og:description", content: HIDDEN_GEMS_TAGLINE },
      { property: "og:url", content: "https://torahforthetable.com/hidden-gems" },
      { property: "og:site_name", content: "Torah For The Table" },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [collectionSchema("Hidden Gems of the Parsha", "https://torahforthetable.com/hidden-gems",
        (loaderData?.editions ?? []).map(gem => ({ name: gem.title, url: `https://torahforthetable.com/hidden-gems/${gem.slug}` })))],
      links: [{ rel: "canonical", href: "https://torahforthetable.com/hidden-gems" }],
  }),
});
function HiddenGemsArchive() {
  const { editions: hiddenGemEditions, reading, now, hasMore } = Route.useLoaderData();
  const page = Route.useSearch().page ?? 0;
  const current = homepageHiddenGem({ normalizedCollectionKey: reading.parshaKey ?? "", activeParshaKey: reading.parshaKey, readingDate: reading.readingDate, isFallback: reading.isStaticFallback, isYomTov: false }, new Date(now), hiddenGemEditions);
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-6">
          <Button asChild className="min-h-11 w-full sm:w-auto">
            <Link to="/" hash="this-weeks-collection"><ArrowLeft aria-hidden="true" /> Back to This Week’s Selections</Link>
          </Button>
        </div>
        <p className="text-sm text-accent-readable">Torah For The Table</p>
        <h1 className="mt-2 font-serif text-3xl font-bold text-primary sm:text-4xl">{HIDDEN_GEMS_NAME}</h1>
        <p className="mt-3 text-base text-muted-foreground">{HIDDEN_GEMS_TAGLINE}</p>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Discover small details in the Torah, including gematria (the numerical values of Hebrew letters) and insights from the Baal HaTurim, with questions to discuss at the Shabbos table.</p>
        <p className="mt-2 text-sm font-medium text-primary">{`${hiddenGemEditions.length} ${hiddenGemEditions.length === 1 ? "selection" : "selections"} in this collection`}</p>
        {hiddenGemEditions.map((gem) => (
          <article key={gem.slug} className="mt-8 rounded-lg border border-accent/30 bg-card/50 p-5 sm:p-6">
            <p className="text-sm text-accent-readable">{gem.subseries} · {gem.parshaLabel} · {formatGemReadingDate(gem.readingDate)}{current?.slug === gem.slug ? " · This week" : ""}</p>
            <h2 className="mt-2 font-serif text-2xl font-bold text-primary">{gem.title}</h2>
            <p className="mt-3 text-sm text-foreground">{gem.opening}</p>
            <GematriaMotif gem={gem} compact />
            <Button asChild className="min-h-11"><Link to="/hidden-gems/$slug" params={{ slug: gem.slug }} aria-label={`Read & Print: ${gem.title}`}>Read &amp; Print <ArrowRight aria-hidden="true" /></Link></Button>
          </article>
        ))}
        <nav aria-label="Editorial archive pages" className="mt-6 flex justify-between">
          {page > 0 && <Button asChild variant="outline"><Link to="/hidden-gems" search={{ page: page - 1 }}>Newer editions</Link></Button>}
          {hasMore && <Button asChild variant="outline"><Link to="/hidden-gems" search={{ page: page + 1 }}>Older editions</Link></Button>}
        </nav>
      </div>
      <SiteFooter />
    </div>
  );
}