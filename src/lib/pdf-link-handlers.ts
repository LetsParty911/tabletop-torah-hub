import type * as React from "react";

/**
 * Anchor handlers around recordPdfAction. A link keeps the last click's action
 * ID, so "open in new tab" or "copy link" would reuse it (the server ignores the
 * repeat) and would copy the visitor ID. Restore the clean address first.
 * Middle-click fires auxclick, never click.
 */
export function pdfLinkHandlers(cleanHref: string, record: (event: React.MouseEvent<HTMLAnchorElement>) => void) {
  const reset = (event: React.SyntheticEvent<HTMLAnchorElement>) => { event.currentTarget.href = cleanHref; };
  return {
    onClick: record,
    onAuxClick: (event: React.MouseEvent<HTMLAnchorElement>) => { if (event.button === 1) record(event); },
    onPointerDown: reset,
    onContextMenu: reset,
  };
}
