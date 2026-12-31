import { renameLegacySeriesText } from "./tftt-originals";

/** Only the documented filename artifacts, not general title rewriting.
 * Preserve author attribution; never change uploaded filenames or catalog IDs.
 */
const KNOWN_DISPLAY_TITLE_CORRECTIONS = [
  ["Keep Smiling - by Nissi Merenstein", "Keep Smiling — Nissi Merenstein"],
  ["Reb Nosson Tzvis Legendary Phrase R Yehuda Zev Klein", "Reb Nosson Tzvi’s Legendary Phrase — R' Yehuda Zev Klein"],
  ["Take-Responsibility- Nissi-Merenstein", "Take Responsibility — Nissi Merenstein"],
  ["Parsha-in-Poetry- Nissi-Merenstein", "Parsha in Poetry — Nissi Merenstein"],
  ["The Dignity of Another Jew R Yehuda Zev Klein", "The Dignity of Another Jew — R' Yehuda Zev Klein"],
  ["Shmoozing During the Rabbis Speech - R' Yehuda Zev Klein", "Shmoozing During the Rabbi’s Speech — R' Yehuda Zev Klein"],
  ["Shmoozing During the Rabbis Speech", "Shmoozing During the Rabbi’s Speech"],
] as const;

export function cleanUploadedDisplayTitle(title: string): string {
  const value = title.trim();
  return KNOWN_DISPLAY_TITLE_CORRECTIONS.find(([old]) => old === value)?.[1] ?? value;
}

/** Correct a known filename prefix in public metadata, not the author's PDF. */
export function cleanUploadedTitlePrefix(copy: string): string {
  for (const [old, corrected] of KNOWN_DISPLAY_TITLE_CORRECTIONS) {
    if (copy === old || (copy.startsWith(old) && /^[\s,.:;!?—–-]/.test(copy.slice(old.length)))) {
      return corrected + copy.slice(old.length);
    }
  }
  return copy;
}

const NISSI_UPLOAD_SLOT_IDS = new Set([
  "6a7d9744-96ef-4728-b329-eb7a4b2dba32",
  "3213db01-2e86-49bc-9ef1-16f977c02336",
]);

export function isNissiUploadSlot(publicationId: string | null | undefined): boolean {
  return !!publicationId && NISSI_UPLOAD_SLOT_IDS.has(publicationId);
}

export const FRANKENHUIS_PUBLICATION_ID = "7de3b276-6bb4-4279-92ec-4c0b715310f7";
export const FRANKENHUIS_AUTHOR = "R' Yehoshua Frankenhuis";

export function isFrankenhuisUploadSlot(publicationId: string | null | undefined): boolean {
  return publicationId === FRANKENHUIS_PUBLICATION_ID;
}

export function usesFilenameSuggestedTitle(publicationId: string | null | undefined): boolean {
  return isNissiUploadSlot(publicationId) || isFrankenhuisUploadSlot(publicationId);
}

/** Strip only boundary metadata, not occurrences inside the article heading. */
function frankenhuisFilenameTitle(stem: string, selectedParsha: string): string {
  const byline = /(?:^|[\s—–-]+)(?:R['’]?|Rabbi)\s+Yehoshua\s+Frankenhuis$/i;
  let heading = stem.replace(byline, "").trim();
  const parsha = selectedParsha.trim().replace(/[.*+?^{}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const metadata = parsha ? "(?:" + parsha + "|5\\d{3}|20\\d{2})" : "(?:5\\d{3}|20\\d{2})";
  const start = new RegExp("^" + metadata + "(?:[\\s—–-]+|$)", "i");
  const end = new RegExp("(?:^|[\\s—–-]+)" + metadata + "$", "i");
  let previous: string;
  do {
    previous = heading;
    heading = heading.replace(start, "").replace(end, "").replace(byline, "").trim();
  } while (heading !== previous);
  return heading ? heading + " – " + FRANKENHUIS_AUTHOR : "";
}

/** Recurring upload slots keep stable labels, while readers see each PDF title. */
const INDIVIDUAL_TITLED_SERIES = new Set([
  "4d5f000c-6e90-4d58-aa9f-fd73fc005115",
  "c3fa24ef-b7a8-42d1-a237-480bc24cba57",
  ...NISSI_UPLOAD_SLOT_IDS,
  FRANKENHUIS_PUBLICATION_ID,
]);

export function usesIndividualPdfTitle(publicationId: string | null | undefined): boolean {
  return !!publicationId && INDIVIDUAL_TITLED_SERIES.has(publicationId);
}

/** A checklist label can include the author even when the catalogue name does
 * not. Follow its existing foreign key for individual-title slots only. */
export function linkedIndividualChecklistPublicationId(
  checklistTitle: string,
  sources: readonly { title: string; active: boolean; publication_id?: string | null }[],
  publications: readonly { id: string; active: boolean }[],
): string | undefined {
  const titleKey = checklistTitle.trim().toLowerCase();
  const linkedId = sources.find(source =>
    source.active && source.title.trim().toLowerCase() === titleKey
  )?.publication_id;
  return linkedId && usesIndividualPdfTitle(linkedId) &&
    publications.some(pub => pub.active && pub.id === linkedId) ? linkedId : undefined;
}

/** Match the existing upload behavior outside Nissi's slots. For Nissi's
 * approved "Title - Parsha - Nissi Merenstein.pdf" convention, only omit
 * the selected Parsha (already a separate field) and normalize the byline.
 * Keep an unexpected/mismatched parsha visible for human review. */
export function suggestedPdfUploadTitle(
  filename: string,
  publicationId: string | null | undefined,
  selectedParsha: string,
): string {
  const stem = filename.replace(/\.pdf$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (isFrankenhuisUploadSlot(publicationId)) return frankenhuisFilenameTitle(stem, selectedParsha);
  if (!isNissiUploadSlot(publicationId)) return stem;
  const byline = stem.match(/^(.+?)\s+[—–-]\s+Nissi\s+Merenstein$/i);
  if (!byline) return stem;
  let heading = byline[1]!.trim();
  const trailingParsha = heading.match(/^(.+)\s+[—–-]\s+(.+)$/);
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (trailingParsha && selectedParsha && key(trailingParsha[2]!) === key(selectedParsha)) {
    heading = trailingParsha[1]!.trim();
  }
  return heading + " — Nissi Merenstein";
}

/** A Frankenhuis upload is filename-authoritative, including the exact byline. */
export function frankenhuisUploadTitleError(filename: string, publicationId: string | null | undefined, parsha: string, title: string): string | null {
  if (!isFrankenhuisUploadSlot(publicationId)) return null;
  const expected = suggestedPdfUploadTitle(filename, publicationId, parsha);
  if (!expected) return "The filename must contain an article title.";
  return title.trim() === expected ? null : "Use the filename-derived title: " + expected;
}

export function pdfDisplayTitle(
  storedTitle: string | null | undefined,
  canonicalName: string | null | undefined,
  publicationId: string | null | undefined,
): string {
  const uploadedTitle = storedTitle?.trim() ?? "";
  if (usesIndividualPdfTitle(publicationId) && uploadedTitle) {
    return cleanUploadedDisplayTitle(renameLegacySeriesText(uploadedTitle));
  }
  return cleanUploadedDisplayTitle(renameLegacySeriesText(canonicalName?.trim() || uploadedTitle));
}
