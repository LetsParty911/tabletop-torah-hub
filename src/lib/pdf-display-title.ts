import { renameLegacySeriesText } from "./tftt-originals";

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

/** Repair the observed filename-style titles for presentation only.
 * Keep the supplied article, edition and author text; never infer attribution,
 * rewrite other titles, change publication IDs or touch PDF filenames.
 */
function formatKnownFilenameTitle(title: string): string {
  const nissi = title.match(/^((?:Parsha[-_ ]+in[-_ ]+Poetry|Take[-_ ]+Responsibility)(?:[-_ ]+[A-Za-z0-9]+)*?)[-_ ]+Nissi[-_ ]+Merenstein(?:\.pdf)?$/i);
  if (nissi && /[-_]/.test(title)) {
    const article = nissi[1].replace(/[-_ ]+/g, " ").trim()
      .replace(/^parsha in poetry\b/i, "Parsha in Poetry")
      .replace(/^take responsibility\b/i, "Take Responsibility");
    return article + " — Nissi Merenstein";
  }
  if (/^Chukai Chaim\s*[-–—]\s*Halachos Of Chanukah$/i.test(title)) {
    return "Chukai Chaim — Halachos of Chanukah";
  }
  return title;
}

export function pdfDisplayTitle(
  storedTitle: string | null | undefined,
  canonicalName: string | null | undefined,
  publicationId: string | null | undefined,
): string {
  const uploadedTitle = storedTitle?.trim() ?? "";
  if (usesIndividualPdfTitle(publicationId) && uploadedTitle) {
    return formatKnownFilenameTitle(renameLegacySeriesText(uploadedTitle));
  }
  return formatKnownFilenameTitle(renameLegacySeriesText(canonicalName?.trim() || uploadedTitle));
}
