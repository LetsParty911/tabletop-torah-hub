import { BookOpen, Download } from "lucide-react";
import { pdfActionLabel } from "@/lib/pdf-action-label";
import { getSessionId, getVisitorId, trackFp } from "@/lib/first-party-analytics";
import { pdfActionHrefs } from "@/lib/collection-status";
import { pdfLinkHandlers } from "@/lib/pdf-link-handlers";
import { correlatedPdfHref, createPdfActionId, pdfCorrelationState } from "@/lib/pdf-action-correlation";

type DownloadToPrintButtonProps = {
  href: string;
  onClick?: () => void;
  className?: string;
  /** Display an explicitly labeled download option only on the PDF detail page. */
  showDownload?: boolean;
  publicationId?: string;
  publicationName?: string;
  publicationTitle?: string;
  label?: string;
  filename?: string;
  parsha?: string | null;
  jewishYear?: number | null;
  publisher?: string | null;
  publicationSeries?: string | null;
  /** Catalogue edition year; also used as the analytics jewish_year when jewishYear is omitted. */
  labelYear?: number | null;
};

type PdfActionContext = Pick<
  DownloadToPrintButtonProps,
  "publicationId" | "publicationName" | "publicationTitle" | "publicationSeries" | "publisher" | "parsha" | "jewishYear"
>;

// A second tap on Download within a few seconds is the same request: it keeps
// the first action ID, so it is counted once and still gets its server redirect.
const REPEAT_TAP_MS = 3000;
const recentDownloads = new WeakMap<HTMLAnchorElement, { publicationId: string; action: string; at: number }>();

/** Shared analytics and server-route correlation for both Open PDF entry points. */
export function recordPdfAction(
  event: React.MouseEvent<HTMLAnchorElement>,
  actionType: "open_pdf" | "download",
  openHref: string,
  { publicationId, publicationName, publicationTitle, publicationSeries, publisher, parsha, jewishYear }: PdfActionContext,
  entryPoint: "button" | "thumbnail" | "save_or_print" = "button",
) {
  // One action ID is shared by the client event (metadata.action_id) and the
  // server route (?a=) so download/download_served and open/pdf_route_result
  // correlate and deduplicate. Navigation still works if crypto is missing.
  const destination = actionType === "download" && publicationId ? pdfActionHrefs(publicationId).download : openHref;
  // A previous successful click may have left correlation parameters on this anchor.
  // Restore the original destination even if tracking cannot run on this click.
  event.currentTarget.href = destination;
  let action: string | null = null;
  let correlationVisitor = "";
  let repeat = false;
  try {
    const link = event.currentTarget;
    const now = Date.now();
    const recent = actionType === "download" ? recentDownloads.get(link) : undefined;
    repeat = !!recent && recent.publicationId === publicationId && now - recent.at < REPEAT_TAP_MS;
    const candidate = repeat ? recent!.action : createPdfActionId(globalThis.crypto);
    if (candidate) {
      // Visitor initialization must precede session creation on a fresh browser.
      const visitor = getVisitorId();
      correlationVisitor = visitor;
      const session = getSessionId();
      const href = correlatedPdfHref(destination, window.location.origin, candidate, visitor, session);
      if (href) {
        event.currentTarget.href = href;
        action = candidate;
        if (actionType === "download" && publicationId) recentDownloads.set(link, { publicationId, action: candidate, at: now });
      }
    }
  } catch { /* The PDF must remain accessible without tracking. */ }
  // The link now carries the first tap's ID; that tap already sent the event.
  if (repeat && action) return;

  // Say whether this came from a saved series, read from the surrounding card.
  const card = event.currentTarget.closest?.("[data-favorite-series],[data-favorites-view]");
  const favorites = {
    ...(card?.getAttribute("data-favorite-series") ? { favorite_series: true } : {}),
    ...(card?.getAttribute("data-favorites-view") ? { favorites_view: true } : {}),
  };

  let correlationState: ReturnType<typeof pdfCorrelationState> = action ? "cookie_unavailable" : "untagged";
  try { correlationState = pdfCorrelationState(action, correlationVisitor, document.cookie); } catch { /* diagnostic only */ }
  const correlation = actionType === "download" ? { correlation_state: correlationState } : {};
  try {
    trackFp(actionType === "download" ? "download" : "publication_click", {
      publication_id: publicationId ?? null,
      publication_title: publicationTitle ?? publicationName ?? null,
      publication_series: publicationSeries ?? publicationName ?? null,
      publisher: publisher ?? null,
      parsha: parsha ?? null,
      jewish_year: jewishYear ?? null,
      metadata: action
        ? { action: actionType, entry_point: entryPoint, action_id: action, ...favorites, ...correlation }
        : { action: actionType, entry_point: entryPoint, ...favorites, ...correlation },
    });
  } catch { /* Never block the PDF link. */ }
}

/**
 * Collection cards show one primary PDF action: Open PDF. The individual PDF detail
 * page can opt in to a clearly labeled Download PDF action for saving/printing.
 * Keep the existing validated /pdf and /download routes.
 *
 * Count each deliberate button or thumbnail click as publication_click with
 * metadata.action = "open_pdf", exactly as the existing admin analytics does.
 * Do not infer downloads or printing, and never count automatic PDF previews.
 * The document opens even when client-side analytics is unavailable.
 */
export function DownloadToPrintButton({
  href,
  className = "",
  showDownload = false,
  onClick,
  publicationId,
  publicationName,
  publicationTitle,
  parsha,
  jewishYear,
  publisher,
  publicationSeries,
  label = "Open PDF",
  labelYear,
}: DownloadToPrintButtonProps) {
  const openHref = publicationId
    ? pdfActionHrefs(publicationId).open
    : href.replace(/\/download(?:\?.*)?$/, "/pdf");
  const title = publicationTitle || publicationName || "PDF";

  const recordOpen = (
    event: React.MouseEvent<HTMLAnchorElement>,
    actionType: "open_pdf" | "download",
    entryPoint: "button" | "save_or_print" = "button",
  ) => {
    recordPdfAction(event, actionType, openHref, {
      publicationId, publicationName, publicationTitle, publicationSeries, publisher, parsha,
      jewishYear: jewishYear ?? labelYear ?? null,
    }, entryPoint);
  };

  // pdfLinkHandlers retains the draft's middle-button tracking for both links,
  // plus the newer clean-link reset; do not add a second onAuxClick handler.
  return (
    <div className={["w-full", className].join(" ")}>
    <div className={["flex w-full items-center gap-2", showDownload && publicationId ? "flex-wrap" : ""].join(" ")}>
      <a
        href={openHref}
        target="_blank"
        {...pdfLinkHandlers(openHref, (event) => { recordOpen(event, "open_pdf"); onClick?.(); })}
        rel="nofollow noopener noreferrer"
        aria-label={pdfActionLabel("open", title, parsha, jewishYear ?? labelYear)}
        className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </a>
      {showDownload && publicationId && (
        <a
          href={pdfActionHrefs(publicationId).download}
          {...pdfLinkHandlers(pdfActionHrefs(publicationId).download, (event) => recordOpen(event, "download"))}
          aria-label={pdfActionLabel("download", title, parsha, jewishYear ?? labelYear)}
          title="Download PDF to save or print"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-accent/50 bg-background px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-accent/10"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Download PDF</span>
        </a>
      )}
      {showDownload && publicationId && (
        <details
          onToggle={(event) => {
            // Count only the opening; a press, never a confirmed save or print. Never blocks.
            try {
              if (!(event.currentTarget as HTMLDetailsElement).open) return;
              trackFp("pdf_options_click", {
                publication_id: publicationId ?? null,
                publication_title: publicationTitle ?? publicationName ?? null,
                metadata: { action: "save_print_help", placement: "publication_page" },
              });
            } catch { /* Tracking must never block the help text. */ }
          }}
          className="w-full rounded-lg border border-accent/30 bg-muted/30 px-3 py-2 text-sm leading-relaxed text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2">Saving or printing on iPhone or iPad?</summary>
          <p>Use Open PDF above. In the PDF viewer, tap Share, then choose Save to Files or Print. If you are using an in-app browser, try opening this page in Safari.</p>
        </details>
      )}
    </div>
    </div>
  );
}
