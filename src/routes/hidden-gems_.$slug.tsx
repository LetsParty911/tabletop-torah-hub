import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, Printer } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { HIDDEN_GEMS_TAGLINE } from "@/lib/hidden-gems";
import { trackFp } from "@/lib/first-party-analytics";

import { getHiddenGem } from "@/lib/hidden-gems.functions";
import { GemEditorialArticle } from "@/components/GemEditorialArticle";

export const Route = createFileRoute("/hidden-gems_/$slug")({
  loader: async ({ params }) => {
    const gem = await getHiddenGem({ data: { slug: params.slug } });
    if (!gem) throw notFound();
    return gem;
  },
  component: HiddenGemReader,
  head: ({ loaderData: gem }) => ({
    meta: [
      { title: gem ? `${gem.title} | Torah For The Table` : "Gem unavailable | Torah For The Table" },
      { name: "description", content: gem?.opening ?? "This Hidden Gems edition is unavailable." },
      { property: "og:title", content: gem ? `${gem.title} | Torah For The Table` : "Gem unavailable | Torah For The Table" },
      { property: "og:description", content: gem?.opening ?? "This Hidden Gems edition is unavailable." },
      { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary_large_image" },
      { property: "og:site_name", content: "Torah For The Table" },
      ...(gem ? [{ property: "og:url", content: `https://torahforthetable.com/hidden-gems/${gem.slug}` }] : []),
      ...(!gem ? [{ name: "robots", content: "noindex" }] : []),
    ],
    links: gem ? [{ rel: "canonical", href: `https://torahforthetable.com/hidden-gems/${gem.slug}` }] : [],
    scripts: gem ? [{
      type: "application/ld+json",
      children: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Article",
        "@id": `https://torahforthetable.com/hidden-gems/${gem.slug}#article`,
        url: `https://torahforthetable.com/hidden-gems/${gem.slug}`,
        headline: gem.title,
        description: gem.opening,
        about: gem.parshaLabel,
        inLanguage: "en",
        image: "https://torahforthetable.com/brand/f3-v2/social-share.jpg",
        isPartOf: { "@id": "https://torahforthetable.com/#website" },
        publisher: { "@id": "https://torahforthetable.com/#organization" },
      }),
    }] : [],
  }),
});
function HiddenGemReader() {
  const gem = Route.useLoaderData();
  return (
    <div className="hidden-gem-page min-h-screen bg-background">
      <div className="hidden-gem-content mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="gem-screen-controls mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Button asChild className="min-h-11 w-full sm:w-auto">
            <Link to="/" hash="this-weeks-collection"><ArrowLeft aria-hidden="true" /> Back to This Week’s Selections</Link>
          </Button>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <Button asChild variant="link" className="min-h-11 px-0">
              <Link to="/hidden-gems">All Hidden Gems</Link>
            </Button>
            <Button onClick={() => { trackFp("print_click", { publication_title: gem.title, metadata: { placement: "hidden_gem", slug: gem.slug } }); window.print(); }} className="min-h-11"><Printer aria-hidden="true" /> Print</Button>
          </div>
        </div>
        <GemEditorialArticle gem={gem} />
        <nav aria-label="Continue browsing" className="gem-screen-controls mt-8 flex flex-col items-stretch justify-center gap-3 border-t border-accent/30 pt-5 sm:flex-row sm:items-center">
          <Button asChild className="min-h-11 w-full sm:w-auto">
            <Link to="/" hash="this-weeks-collection"><ArrowLeft aria-hidden="true" /> Back to This Week’s Selections</Link>
          </Button>
          <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto">
            <Link to="/hidden-gems">All Hidden Gems</Link>
          </Button>
        </nav>
      </div>
      <SiteFooter />
    </div>
  );
}