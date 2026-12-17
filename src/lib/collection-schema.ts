export function collectionSchema(name: string, url: string, items: { name: string; url: string }[]) {
  return {
    type: "application/ld+json",
    children: JSON.stringify({
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name, url,
      breadcrumb: {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: "https://torahforthetable.com/" },
          { "@type": "ListItem", position: 2, name, item: url },
        ],
      },
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: items.length,
        itemListElement: items.map((item, i) => ({
          "@type": "ListItem", position: i + 1, ...item,
        })),
      },
    }).replace(/</g, "\\u003c"),
  };
}
