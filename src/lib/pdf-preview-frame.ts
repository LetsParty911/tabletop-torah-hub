/**
 * Did the preview frame end up on an error page instead of the PDF?
 *
 * A published PDF redirects to the file host, which is another origin, so the
 * page cannot see inside the frame. Our own "not found", "load failed" and
 * maintenance answers stay on this origin and can be read. A frame we cannot
 * see is therefore not proof the file rendered, only that we were redirected.
 */
export function frameShowsErrorPage(frame: Pick<HTMLIFrameElement, "contentDocument"> | null): boolean {
  try {
    const doc = frame?.contentDocument;
    if (!doc || doc.contentType === "application/pdf") return false;
    return doc.URL !== "about:blank";
  } catch {
    return false;
  }
}
