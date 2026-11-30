import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { getReadingCollection } from "@/integrations/supabase/reading-pages.functions";
import { fitPageTitle } from "@/lib/page-title";
import { ReadingCollectionView } from "@/components/ReadingCollectionView";
import { parseCollectionFilters, type CollectionFilters } from "@/lib/reading-collection-navigation";

export const Route = createFileRoute("/yom-tov/$slug/$year")({
  validateSearch: parseCollectionFilters,
  loader: async ({ params }) => {
    const year = Number(params.year);
    if (!Number.isInteger(year)) throw notFound();
    const result = await getReadingCollection({
      data: { kind: "yom-tov", slug: params.slug, year },
    });
    if (!result.collection) throw notFound();
    return result;
  },
  head: ({ loaderData, params }) => {
    const collection = loaderData?.collection;
    const label = collection?.label ?? "Yom Tov";
    const year = collection?.jewish_year ?? params.year;
    const count = collection?.count ?? 0;
    const title = fitPageTitle(`${label} ${year}`, " — Divrei Torah");
    const description = `${count} carefully selected Divrei Torah for ${label} ${year} — including choices for children, families, quick reads and deeper learning.`;
    const url = `https://torahforthetable.com/yom-tov/${params.slug}/${params.year}`;
    const image = `https://torahforthetable.com/og/image.png?parsha=${encodeURIComponent(label)}&count=${count}&v=f3-v2`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: `${label} ${year} Divrei Torah` },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: `${label} ${year} Divrei Torah` },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: `${label} ${year} Divrei Torah`,
            description,
            url,
            numberOfItems: count,
            isPartOf: {
              "@type": "WebSite",
              name: "Torah For The Table",
              url: "https://torahforthetable.com",
            },
          }),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-serif text-3xl text-primary">Yom Tov Collection Not Found</h1>
      <p className="text-muted-foreground">This collection is not available in the archive.</p>
      <Link to="/archive" className="text-accent underline">Browse the Archive</Link>
    </div>
  ),
  component: YomTovCollectionPage,
});

function YomTovCollectionPage() {
  const { collection, resources } = Route.useLoaderData();
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const onFiltersChange = (next: CollectionFilters) => {
    void navigate({ search: next, replace: true, resetScroll: false });
  };
  return <ReadingCollectionView key={`${collection.kind}:${collection.slug}:${collection.jewish_year}`} collection={collection} resources={resources} filters={filters} onFiltersChange={onFiltersChange} />;
}
