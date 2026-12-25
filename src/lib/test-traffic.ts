// Requests made from a test copy of the site (branch preview, local build,
// builder sandbox) must never be written to the production analytics stores.
//
// This is a deny list on purpose: an unrecognised host is treated as the real
// site, so a hosting change can never silently switch analytics off.
// The published lovable.app address is not listed; editor traffic there is
// already set aside at report time (see human-sessions.ts).

export function isTestHost(host: string | null | undefined): boolean {
  const value = (host ?? "").trim().toLowerCase();
  if (!value) return false;
  return (
    value === "localhost" ||
    value === "127.0.0.1" ||
    value === "[::1]" ||
    value.endsWith(".vercel.app") ||
    value.endsWith(".lovableproject.com") ||
    value.includes("preview--")
  );
}

const PUBLISHED_HOSTS = new Set([
  "torahforthetable.com",
  "www.torahforthetable.com",
  "torahforthetable.org",
  "www.torahforthetable.org",
  "torahforthetable.lovable.app",
]);

function hostOfUrl(value: string | null): string {
  if (!value || value === "null") return "";
  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
}

/**
 * A page on the published site is always recorded, whatever address the server
 * sees the request arrive on. Otherwise the sending page (Origin, then Referer)
 * or the request address can mark it as a test copy.
 */
export function isTestSiteRequest(request: Request): boolean {
  const page =
    hostOfUrl(request.headers.get("origin")) || hostOfUrl(request.headers.get("referer"));
  if (PUBLISHED_HOSTS.has(page)) return false;
  // The address is checked too: an email or WhatsApp referrer on a preview
  // must not make that preview look like the live site.
  return isTestHost(page) || isTestHost(hostOfUrl(request.url));
}
