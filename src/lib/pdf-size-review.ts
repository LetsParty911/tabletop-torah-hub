/** Advisory thresholds only: the source PDF is never modified or rejected. */
export const PDF_SIZE_REVIEW_BYTES = 3_000_000;
export const PDF_SIZE_URGENT_BYTES = 10_000_000;
export function pdfSizeReview(bytes: number | null | undefined) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < PDF_SIZE_REVIEW_BYTES) return null;
  return { severity: bytes >= PDF_SIZE_URGENT_BYTES ? "high" : "review", label: (bytes / 1_000_000).toFixed(1) + " MB" } as const;
}
