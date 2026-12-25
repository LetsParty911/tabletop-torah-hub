// What a "page not found" record needs so its origin can be traced: the shape of
// the missing address and the page that linked to it. No query strings, and no
// private tokens, are ever included.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Routes whose next path segment is a private token. */
const TOKEN_ROUTES = ["/unsubscribe/", "/manage-table/"];

export type NotFoundPathKind = "bare_id" | "contains_id" | "other";

export function notFoundPathKind(pathname: string): NotFoundPathKind {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 1 && UUID.test(segments[0]!)) return "bare_id";
  return segments.some((segment) => UUID.test(segment)) ? "contains_id" : "other";
}

function safePath(pathname: string): string {
  const token = TOKEN_ROUTES.find((prefix) => pathname.startsWith(prefix));
  return (token ? `${token}[private]` : pathname).slice(0, 200);
}

export function notFoundContext(
  pathname: string,
  referrer: string,
  origin: string,
): Record<string, string> {
  const context: Record<string, string> = { path_kind: notFoundPathKind(pathname) };
  if (!referrer) return context;
  try {
    const from = new URL(referrer);
    if (from.origin === origin) context["referrer_path"] = safePath(from.pathname);
    else context["referrer_site"] = from.hostname.slice(0, 120);
  } catch {
    /* an unreadable referrer adds nothing */
  }
  return context;
}
