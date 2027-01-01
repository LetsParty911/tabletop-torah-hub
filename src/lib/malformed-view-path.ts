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

// Any address with a sitemap <lastmod> + <changefreq> + <priority> glued on its end,
// e.g. /parsha/matos-masei/57862026-07-09weekly0.8. All three fields must be present,
// so no real page address can match.
const SITEMAP_GLUED_SUFFIX =
  /\d{4}-\d{2}-\d{2}(?:T[0-9:.+\-Z]*)?(?:always|hourly|daily|weekly|monthly|yearly|never)(?:0(?:\.\d+)?|1(?:\.0+)?)\/?$/i;

// P36c: sitemap entries with no <lastmod> (the home page and the section pages) glue to
// <loc> + <changefreq> + <priority> only, e.g. /weekly1.0 (the home page "/" + weekly + 1.0),
// /aboutweekly0.5, /originalsweekly0.7, or glued onto a deeper path (/parsha/noach/weekly0.8).
// A changefreq word followed straight by a decimal priority at the very end of the address;
// no real page address ends this way (checked against the route list and the live sitemap).
const SITEMAP_BARE_SUFFIX = /(?:always|hourly|daily|weekly|monthly|yearly|never)[01]\.\d+\/?$/i;

/** Sitemap-crawler glue on any path (the /view/ form and the no-date form included). */
export function isSitemapGluedPath(path: string | null | undefined): boolean {
  const p = pathOnly(path);
  if (!p) return false;
  return SITEMAP_GLUED_SUFFIX.test(p) || SITEMAP_BARE_SUFFIX.test(p) || isSitemapGluedViewPath(p);
}

/** Addresses no reader reaches by a link on the site: broken /view/ ids and sitemap glue. */
export function isJunkCrawlerPath(path: string | null | undefined): boolean {
  return isMalformedViewPath(path) || isSitemapGluedPath(path);
}

// Trailing characters a chat or email app adds after a shared link (")", ".", ",", quotes, spaces).
const SHARED_SUFFIX = /(?:[/*_~.,;:!?)\]>'"\s]|%(?:20|22|27|29|2c|2e|3e|5d|60|c2%a0))+$/i;

export type JunkPathDecision =
  | { action: "allow" }
  | { action: "redirect"; location: string }
  | { action: "block"; status: 404 | 410 };

/**
 * P36 step 2b gate: what the site does with a request path before the app loads.
 * - Sitemap glue (any path, with or without the <lastmod> date): 410 Gone, so crawlers drop the address.
 * - A /view/ link that is a real publication id plus trailing punctuation from a chat app:
 *   302 to the clean address, so a real reader still gets the page.
 * - Any other /view/ address that is not exactly one publication UUID: 404.
 * - Everything else: allowed (valid /view/<uuid>, all other pages, real crawlers on valid URLs).
 */
export function junkPathDecision(rawPathname: string): JunkPathDecision {
  const p = pathOnly(rawPathname);
  if (!p) return { action: "allow" };
  if (isSitemapGluedPath(p)) return { action: "block", status: 410 };
  const raw = (rawPathname.split(/[?#]/)[0] ?? "").trim();
  if (!/^\/view(?:\/|$)/i.test(raw) || /^\/view\/?$/i.test(raw)) return { action: "allow" };
  if (VALID_VIEW.test(raw)) return { action: "allow" };
  const cleaned = raw.replace(SHARED_SUFFIX, "");
  if (cleaned !== raw && VALID_VIEW.test(cleaned)) {
    return { action: "redirect", location: cleaned.replace(/\/$/, "").toLowerCase() };
  }
  if (!isMalformedViewPath(p)) return { action: "allow" };
  return { action: "block", status: 404 };
}
