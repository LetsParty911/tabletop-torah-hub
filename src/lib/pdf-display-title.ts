import { renameLegacySeriesText } from "./tftt-originals";

/** Only the documented filename artifacts, not general title rewriting.
 * Preserve author attribution; never change uploaded filenames or catalog IDs.
 */
const KNOWN_DISPLAY_TITLE_CORRECTIONS = [
  ["Take-Responsibility- Nissi-Merenstein", "Take Responsibility — Nissi Merenstein"],
  ["Parsha-in-Poetry- Nissi-Merenstein", "Parsha in Poetry — Nissi Merenstein"],
  ["Parsha-in-Poetry-Vayeishev-5787-Nissi-Merenstein", "Parsha in Poetry Vayeishev 5787 — Nissi Merenstein"],
  ["Parsha-in-Poetry-Vayeishev-5787-Nissi-Merenstein.pdf", "Parsha in Poetry Vayeishev 5787 — Nissi Merenstein"],
  ["Chukai Chaim - Halachos Of Chanukah", "Chukai Chaim — Halachos of Chanukah"],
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

/** Recurring upload slots keep stable labels, while readers see each PDF title. */
const INDIVIDUAL_TITLED_SERIES = new Set([
  "4d5f000c-6e90-4d58-aa9f-fd73fc005115",
  "c3fa24ef-b7a8-42d1-a237-480bc24cba57",
  "6a7d9744-96ef-4728-b329-eb7a4b2dba32",
  "3213db01-2e86-49bc-9ef1-16f977c02336",
]);

export function usesIndividualPdfTitle(publicationId: string | null | undefined): boolean {
  return !!publicationId && INDIVIDUAL_TITLED_SERIES.has(publicationId);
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
