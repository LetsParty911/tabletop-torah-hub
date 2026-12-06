import { VORTS } from "@/data/vorts";
import { PARSHIYOS } from "./parshiyos";
import { isYomTovReading, readingSlug } from "./reading-page";
import { toParshaComparableKey } from "./parsha-normalize";

/** Use the same content eligibility rule in the HTML head and XML sitemap.
 * A bare placeholder stays noindex; a genuine PDF or source-linked Torah
 * insight makes a canonical permanent page eligible even before this year's PDFs.
 */
export function permanentParshaVorts(reading: string) {
  const key = toParshaComparableKey(reading);
  return VORTS.find(entry => toParshaComparableKey(entry.parshaKey) === key)?.vorts.slice(0, 4) ?? [];
}
export function permanentParshaHasSourceContent(reading: string): boolean {
  return permanentParshaVorts(reading).some(vort =>
    Boolean(vort.title.trim() && vort.text.trim() && vort.source.trim() && vort.sourceUrl?.startsWith("https://")));
}
export function permanentParshaIndexable(reading: string, count: number): boolean {
  return count > 0 || permanentParshaHasSourceContent(reading);
}
export function evergreenParshaSlugs(): string[] {
  return PARSHIYOS.filter(reading => !isYomTovReading(reading) && permanentParshaHasSourceContent(reading)).map(readingSlug);
}
