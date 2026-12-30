/**
 * Origin-level policy, not an upstream WAF.
 *
 * Owner decision 2026-12-23: public visitors are no longer denied by country.
 * This gate keeps only the exact-IP abuse denials below. Do not add country,
 * region, city, unknown-location, VPN, proxy or relay rules here.
 */
// Owner-authorized exact-IP abuse denials. Check at the first request gate,
// before auth, geolocation, VPN lookups, analytics or any database writes.
const DENIED_ABUSE_IPS: ReadonlySet<string> = new Set(["47.253.4.207", "47.253.152.120", "140.143.132.23", "180.153.197.207", "222.141.5.6", "222.141.5.10", "222.141.5.63", "222.141.5.74"]);

export function checkCountryBlock(request: Request): Response | null {
  // Exact edge-supplied address only; the visitor's country is never consulted.
  const ip = request.headers.get("cf-connecting-ip");
  if (ip === null || !DENIED_ABUSE_IPS.has(ip)) return null;

  const path = new URL(request.url).pathname;
  const machineResponse = path === "/api" || path.startsWith("/api/") ||
    path === "/_serverFn" || path.startsWith("/_serverFn/");
  const pdfResponse = /\/(pdf|download|print)\/?$/.test(path) ||
    path.toLowerCase().endsWith(".pdf") ||
    (request.headers.get("accept") ?? "").includes("application/pdf");
  const htmlResponse = !machineResponse && !pdfResponse &&
    (request.headers.get("accept") ?? "").includes("text/html");
  const body = machineResponse
    ? JSON.stringify({ error: "Access unavailable" })
    : htmlResponse
      ? '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Access unavailable</title></head><body><main><h1>Access unavailable</h1><p>This service is not available.</p></main></body></html>'
      : "Access unavailable. This service is not available.\n";

  return new Response(request.method === "HEAD" ? null : body, {
    status: 403,
    headers: {
      "Content-Type": machineResponse ? "application/json; charset=utf-8" :
        htmlResponse ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "CDN-Cache-Control": "no-store",
      "Cloudflare-CDN-Cache-Control": "no-store",
      "Pragma": "no-cache",
      "Expires": "0",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}