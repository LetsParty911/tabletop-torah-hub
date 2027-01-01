// P36b: robot visits to broken /view/ addresses.
//
// Every publication page is /view/<uuid> (optionally /download or /pdf after it).
// Sitemap crawlers that strip the XML tags glue each <url> entry together, so
// they request addresses like
//   /view/f650a03e-fd8c-4731-b74e-72adcefa08772026-09-03weekly0.6
// i.e. <loc> + <lastmod> + <changefreq> + <priority> with the tags removed.
// Our own sitemap.xml is well-formed (checked live 1 Jan 2027: 775 <url> entries,
// one tag per line), so the gluing happens in the crawler, not in our output.
// No reader reaches such an address by clicking a link on the site.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const VALID_VIEW = new RegExp(`^/view/${UUID}(?:/(?:download|pdf))?/?$`, "i");
const SITEMAP_GLUED = new RegExp(
  `^/view/${UUID}(?:\\d{4}-\\d{2}-\\d{2}(?:T[0-9:.+\\-Z]*)?)?(?:always|hourly|daily|weekly|monthly|yearly|never)?(?:0(?:\\.\\d+)?|1(?:\\.0+)?)?/?$`,
  "i",
);

function pathOnly(path: string | null | undefined): string | null {
  if (typeof path !== "string") return null;
  const p = (path.split(/[?#]/)[0] ?? "").trim();
  if (!p) return null;
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

/** A /view/ address whose id is not exactly one publication UUID. */
export function isMalformedViewPath(path: string | null | undefined): boolean {
  const p = pathOnly(path);
  if (!p || !/^\/view(?:\/|$)/i.test(p)) return false;
  return !VALID_VIEW.test(p);
}

/** The sitemap-crawler signature: a UUID with sitemap fields glued on after it. */
export function isSitemapGluedViewPath(path: string | null | undefined): boolean {
  const p = pathOnly(path);
  if (!p || !isMalformedViewPath(p)) return false;
  return SITEMAP_GLUED.test(p);
}
