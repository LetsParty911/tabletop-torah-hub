import { BookOpen, Download } from "lucide-react";
import { pdfActionLabel } from "@/lib/pdf-action-label";
import { getSessionId, getVisitorId, trackFp } from "@/lib/first-party-analytics";
import { pdfActionHrefs } from "@/lib/collection-status";
import { pdfLinkHandlers } from "@/lib/pdf-link-handlers";
import { correlatedPdfHref, createPdfActionId } from "@/lib/pdf-action-correlation";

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
  try {
    const candidate = createPdfActionId(globalThis.crypto);
    if (candidate) {
      // Visitor initialization must precede session creation on a fresh browser.
      const visitor = getVisitorId();
      const session = getSessionId();
      const href = correlatedPdfHref(destination, window.location.origin, candidate, visitor, session);
      if (href) {
        event.currentTarget.href = href;
        action = candidate;
      }
    }
  } catch { /* The PDF must remain accessible without tracking. */ }

  try {
    trackFp(actionType === "download" ? "download" : "publication_click", {
      publication_id: publicationId ?? null,
      publication_title: publicationTitle ?? publicationName ?? null,
      publication_series: publicationSeries ?? publicationName ?? null,
      publisher: publisher ?? null,
      parsha: parsha ?? null,
      jewish_year: jewishYear ?? null,
      metadata: action
        ? { action: actionType, entry_point: entryPoint, action_id: action }
        : { action: actionType, entry_point: entryPoint },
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
        <details className="w-full rounded-lg border border-accent/30 bg-muted/30 px-3 py-2 text-sm leading-relaxed text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2">Saving or printing on iPhone or iPad?</summary>
          <p>Use Open PDF above. In the PDF viewer, tap Share, then choose Save to Files or Print. If you are using an in-app browser, try opening this page in Safari.</p>
        </details>
      )}
    </div>
    {!showDownload && publicationId && (
      <a href={`/view/${encodeURIComponent(publicationId)}`} target="_blank" rel="noopener noreferrer"
        onClick={() => trackFp("pdf_options_click", {
          publication_id: publicationId, publication_title: title,
          parsha: parsha ?? null, jewish_year: jewishYear ?? labelYear ?? null,
          metadata: { entry_point: "collection_card" },
        })}
        aria-label={`Save or print options for ${title}`}
        className="inline-flex min-h-11 items-center text-xs font-semibold text-primary underline underline-offset-2 focus-visible:outline-2">
        Save or print options
      </a>
    )}
    </div>
  );
}
