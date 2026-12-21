import { pdfSizeReview } from "@/lib/pdf-size-review";

/** Explicit print-quality review, not an automatic recompression or upload block. */
export function PdfSizeReview({ bytes }: { bytes: number | null | undefined }) {
  const review = pdfSizeReview(bytes);
  if (!review) return null;
  return <p role="status" aria-live="polite" className="mt-2 rounded-md border border-accent/60 bg-accent/10 px-3 py-2 text-sm text-foreground">
    <strong>{review.severity === "high" ? "Very large PDF" : "Large PDF"}: {review.label}.</strong>{" "}
    Check whether images can be optimized without reducing print quality or damaging selectable text. Review the candidate before replacing the original. You may still proceed if needed.
  </p>;
}
