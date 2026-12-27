/** Create an action UUID even on browsers lacking randomUUID; never use Math.random. */
export function createPdfActionId(source: Pick<Crypto, "randomUUID" | "getRandomValues"> | undefined): string | null {
  try { if (source?.randomUUID) return source.randomUUID(); } catch { /* fallback */ }
  try {
    if (!source?.getRandomValues) return null;
    const bytes = source.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 15) | 64;
    bytes[8] = (bytes[8]! & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  } catch { return null; }
}

const ACTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pdfRouteUrl(href: string, origin: string, action: string): URL | null {
  try {
    const url = new URL(href, origin);
    return url.origin === origin && /^\/view\/[0-9a-f-]{36}\/(pdf|download)$/i.test(url.pathname) && ACTION_ID.test(action)
      ? url : null;
  } catch { return null; }
}

/** Only mint an action correlation for a supported same-origin route. */
export function canCorrelatePdfHref(href: string, origin: string, action: string): boolean {
  return pdfRouteUrl(href, origin, action) !== null;
}

/** Only tag the validated same-origin PDF/download navigation, not a third-party URL. */
export function correlatedPdfHref(href: string, origin: string, action: string, visitor: string, session: string): string | null {
  try {
    const url = pdfRouteUrl(href, origin, action);
    if (!url || !visitor || !session) return null;
    url.searchParams.set("a", action);
    url.searchParams.set("s", session);
    url.searchParams.set("v", visitor);
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}
