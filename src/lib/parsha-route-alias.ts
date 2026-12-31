import { PARSHIYOS } from "@/lib/parshiyos";
import { readingSlug, isYomTovReading } from "@/lib/reading-page";
import { readingNameFor } from "@/lib/parsha-search-aliases";

const CANONICAL = new Set(
  PARSHIYOS.filter((name) => !isYomTovReading(name)).map((name) => readingSlug(name)),
);
const BY_NAME = new Map(PARSHIYOS.map((name) => [name, name]));

/**
 * The canonical /parsha/<slug> for a spelling variant or a Hebrew name
 * (shemot, vayehi, שמות, שְׁמוֹת, vayakhel-pikudei ...). Returns null when the
 * slug is already canonical or names nothing we know, so the page loads (or
 * 404s) exactly as before.
 */
export function canonicalParshaRouteSlug(rawSlug: string): string | null {
  let slug = rawSlug;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    // keep the raw slug
  }
  slug = slug.trim();
  if (!slug || CANONICAL.has(slug)) return null;
  const lower = slug.toLowerCase();
  if (CANONICAL.has(lower)) return lower;

  const words = slug.replace(/[-_+.\s]+/g, " ").trim();
  let name = readingNameFor(words);
  if (!name) {
    // A combined reading: try every split point, e.g. "vayakhel pikudei".
    const parts = words.split(" ");
    for (let i = 1; i < parts.length && !name; i++) {
      const left = readingNameFor(parts.slice(0, i).join(" "));
      const right = readingNameFor(parts.slice(i).join(" "));
      if (left && right) name = BY_NAME.get(`${left}-${right}`) ?? null;
    }
  }
  if (!name || isYomTovReading(name)) return null;
  const canonical = readingSlug(name);
  return CANONICAL.has(canonical) && canonical !== slug ? canonical : null;
}
