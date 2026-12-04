import { FORMAT_TYPE_OPTIONS } from "./pdf-constants";

/** Normalize reader-facing labels; Short Vorts remains the stored value. */
export function formatTypeLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  switch (value.trim()) {
    case "Short Vorts":
    case "Brief Insights": return "Brief Insights";
    case "Questions & Answers":
    case "Parsha Q&A": return "Parsha Q&A";
    case "Parsha Essays":
    case "In-Depth":
    case "Essays": return "Essays";
    default: return value.trim() || null;
  }
}
const publicLabels = new Set(FORMAT_TYPE_OPTIONS.map(formatTypeLabel));

/** The explicitly selected primary format wins over legacy content_type.
 * Older content metadata is only a fallback when the primary format is absent.
 * Unrecognized historical codes never become extra reader-facing formats. */
export function publicFormatLabel(formatType: string | null | undefined, contentType?: string | null): string | null {
  for (const value of [formatType, contentType]) {
    const label = formatTypeLabel(value);
    if (label && publicLabels.has(label)) return label;
  }
  return null;
}

/** Old format-filter bookmarks continue to work. */
export function normalizeFormatFilter(value: string | null | undefined): string {
  return publicFormatLabel(value) ?? "All";
}
