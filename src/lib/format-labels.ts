/**
 * Display labels for stored format/content type values.
 * "Brief Insights" is the user-facing name for brief, quick-read Torah.
 * Older stored values are normalized to this one public label.
 */
export function formatTypeLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value === "Short Vorts" || value === "Brief Insights") return "Brief Insights";
  if (value === "Essays" || value === "Parsha Essays") return "Parsha Essays";
  if (value === "Mixed Collection" || value === "Mixed Collections") return "Mixed Collections";
  return value;
}
