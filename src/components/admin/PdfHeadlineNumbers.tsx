import type { StageCounts } from "@/lib/pdf-delivery-stages";

/**
 * The two PDF headline numbers, kept apart on purpose:
 *   - Open PDF taps: deliberate Open PDF presses (button, cover or shortcut),
 *     one per action ID, from counted (likely-human) visits only.
 *   - Successful redirects: the server checked the publication and sent the
 *     browser on to the file for Open PDF (one per action ID). Not a saved file.
 * They are never added together. Internal traffic (Darka's own address,
 * owner-confirmed test visits) is already removed by the visit filter.
 */
export default function PdfHeadlineNumbers({
  totals,
  windowLabel,
}: {
  totals: StageCounts;
  windowLabel?: string;
}) {
  const taps = totals.openRequests;
  const redirects = totals.openRedirects;
  const matched = Math.min(totals.openRequestsWithRedirect, taps);
  return (
    <div aria-label="PDF headline numbers" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="rounded-md border-2 border-primary/40 bg-background p-3">
        <span className="block text-[11px] font-semibold uppercase text-muted-foreground">
          Open PDF taps
        </span>
        <span
          className="mt-1 block font-serif text-3xl font-bold text-primary"
          data-testid="headline-open-pdf-taps"
        >
          {taps}
        </span>
        <span className="mt-1 block text-[11px] text-muted-foreground">
          Deliberate presses from counted visits{windowLabel ? ` · ${windowLabel}` : ""}
        </span>
      </div>
      <div className="rounded-md border-2 border-primary/40 bg-background p-3">
        <span className="block text-[11px] font-semibold uppercase text-muted-foreground">
          Successful redirects
        </span>
        <span
          className="mt-1 block font-serif text-3xl font-bold text-primary"
          data-testid="headline-successful-redirects"
        >
          {redirects}
        </span>
        <span className="mt-1 block text-[11px] text-muted-foreground">
          Server sent the reader on to the PDF · {matched} of {taps} taps had one
          {totals.redirectsWithoutRequest
            ? ` · ${totals.redirectsWithoutRequest} with no recorded tap (not added)`
            : ""}
        </span>
      </div>
    </div>
  );
}
