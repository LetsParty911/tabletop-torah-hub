import { renameLegacySeriesText, tfttOriginalSeriesById } from "@/lib/tftt-originals";
import { FRANKENHUIS_AUTHOR, isFrankenhuisUploadSlot, isNissiUploadSlot } from "@/lib/pdf-display-title";

/** Reader-facing publication/source facet.
 *
 * R' Yehuda Zev Klein has two distinct recurring weekly upload slots (Dvar
 * Torah 1 and 2), but readers should see one author filter. Some older PDFs
 * predate canonical publication IDs and can only be recognized by a clearly
 * spelled author credit in their uploaded title.
 *
 * Do not mutate the canonical upload identities or individual essay titles.
 */
export const KLEIN_PUBLICATION_FILTER = "R' Yehuda Zev Klein";

const KLEIN_UPLOAD_SLOT_IDS = new Set([
  "4d5f000c-6e90-4d58-aa9f-fd73fc005115",
  "c3fa24ef-b7a8-42d1-a237-480bc24cba57",
]);

const normalized = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

function hasKleinByline(title: string | null | undefined): boolean {
  const key = normalized(title);
  return ["ryehudazevklein", "rabbiyehudazevklein", "ryzklein"]
    .some((byline) => key.includes(byline));
}

export type PublicationFilterResource = {
  publication_id?: string | null;
  publication?: string | null;
  publication_name?: string | null;
  title?: string | null;
};

export function publicationFilterName(r: PublicationFilterResource): string | null {
  const publicationId = r.publication_id ?? "";
  const publication = tfttOriginalSeriesById(publicationId)?.title || r.publication_name?.trim() || r.publication?.trim() || "";
  const publicationKey = normalized(publication);

  if (isFrankenhuisUploadSlot(publicationId) || publicationKey === normalized(FRANKENHUIS_AUTHOR) ||
      (!publicationId && !publication && /(?:ryehoshuafrankenhuis|rabbiyehoshuafrankenhuis)$/.test(normalized(r.title)))) {
    return FRANKENHUIS_AUTHOR;
  }

  if (
    KLEIN_UPLOAD_SLOT_IDS.has(publicationId) ||
    /^ryehudazevkleindvartorah[12]$/.test(publicationKey) ||
    // Historical PDFs may have no canonical series. Require an explicit
    // author byline, not merely the surname "Klein".
    (!publicationId && !publication && hasKleinByline(r.title))
  ) {
    return KLEIN_PUBLICATION_FILTER;
  }

  return renameLegacySeriesText(publication) || null;
}


/** This week's list distinguishes separate article choices, while the archive
 * retains stable series/author facets across editions and years. */
export function weeklyPublicationFilterName(r: PublicationFilterResource): string | null {
  const series = publicationFilterName(r);
  // These two poetry issues have distinct reader-facing titles even when the
  // canonical catalog names use legacy poetry upload slots.
  const heading = r.title?.trim() ?? "";
  if (/^(?:The Parsha in Rhyme|Parsha Inspiration in Poetry)(?:\s*[—–-]\s*.*)?$/i.test(heading)) return heading;
  if (series === KLEIN_PUBLICATION_FILTER || series === FRANKENHUIS_AUTHOR || isNissiUploadSlot(r.publication_id) || /^(?:nissimerenstein)?parshainpoetry[12]$/.test(normalized(series))) {
    return renameLegacySeriesText(r.title?.trim() || "") || series;
  }
  return series;
}
