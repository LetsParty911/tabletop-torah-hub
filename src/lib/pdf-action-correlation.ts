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

/** Only tag the validated same-origin PDF/download navigation, not a third-party URL. */
export function correlatedPdfHref(href: string, origin: string, action: string, visitor: string, session: string): string | null {
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || !/^\/view\/[0-9a-f-]{36}\/(pdf|download)$/i.test(url.pathname) || !visitor || !session) return null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(action)) return null;
    url.searchParams.set("a", action);
    url.searchParams.set("s", session);
    url.searchParams.set("v", visitor);
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}

/** Diagnostic only; never expose the cookie or change delivery/correlation authorization. */
export function pdfCorrelationState(action: string | null, visitor: string, cookieHeader: string): "untagged" | "cookie_match" | "cookie_unavailable" {
  if (!action) return "untagged";
  try {
    const raw = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith("tftt_vid="));
    return raw && visitor && decodeURIComponent(raw.slice("tftt_vid=".length)) === visitor ? "cookie_match" : "cookie_unavailable";
  } catch { return "cookie_unavailable"; }
}
