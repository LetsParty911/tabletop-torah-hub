/**
 * Origin-level policy, not an upstream WAF.
 *
 * Owner emergency decisions: temporarily refuse requests whose hosting edge
 * supplies mainland China (CN, 2026-12-30) or Singapore (SG, 2026-12-31).
 * Each country has its own switch. Do not block any other country, city,
 * unknown location, VPN, proxy or relay. Existing exact-IP denials remain.
 */
// Owner-authorized exact-IP abuse denials. Check at the first request gate,
// before auth, geolocation, VPN lookups, analytics or any database writes.
const DENIED_ABUSE_IPS: ReadonlySet<string> = new Set(["190.52.105.63", "161.120.184.145", "161.120.171.246", "142.86.5.115", "47.253.4.207", "47.253.152.120", "140.143.132.23", "180.153.197.207", "222.141.5.6", "222.141.5.10", "222.141.5.63", "222.141.5.74", "1.92.199.47", "222.141.5.32", "222.141.5.56", "222.141.5.54", "222.141.5.64", "222.141.5.25", "222.141.5.61"]);

// Owner-authorized temporary exact-IP denial (24-hour extension approved Dec 31) for the observed rotating Tencent
// crawler addresses. No ASN, prefix, country or provider-wide blocking.
// Automatically expires without another deployment (2027-01-01 6:25 PM ET).
const TEMPORARY_ABUSE_DENIAL_EXPIRES_AT = Date.parse("2027-01-01T23:25:00Z");
const TEMPORARY_ABUSE_IPS: ReadonlySet<string> = new Set([
  "161.120.182.163",
  "161.120.184.251",
  "43.172.194.134",
  "43.172.195.66",
  "43.172.194.214",
  "43.172.194.248",
  "43.172.195.232",
  "43.172.196.108",
  "43.172.196.143",
  "43.172.196.34",
  "43.172.197.164",
  "43.172.197.32",
  "43.172.197.41",
  "43.172.198.154",
  "43.172.198.181",
  "43.172.198.252",
  "43.172.198.82",
  "43.173.174.73",
  "43.173.175.6",
  "43.173.176.10",
  "43.173.176.191",
  "43.173.177.188",
  "43.173.177.205",
  "43.173.178.106",
  "43.173.178.183",
  "43.173.179.178",
  "43.173.180.122",
  "43.173.180.250",
  "43.173.181.152",
  "43.173.182.90",
]);

// Owner-authorized temporary country emergency rules. Disable a single switch to
// lift that country's rule without altering any existing exact-IP denials.
export const TEMPORARY_CN_BLOCK_ENABLED = true;
export const TEMPORARY_SG_BLOCK_ENABLED = true;

const TEMPORARY_DENIED_COUNTRIES: ReadonlyMap<string, boolean> = new Map([
  ["CN", TEMPORARY_CN_BLOCK_ENABLED],
  ["SG", TEMPORARY_SG_BLOCK_ENABLED],
]);

const SINGLE_IP_CUTOFF = Date.parse("2027-01-01T12:22:01.422Z");

export function checkCountryBlock(request: Request): Response | null {
  // This header is supplied by the Lovable/Cloudflare hosting edge in production.
  // Never use browser locale, a request body or a visitor-supplied forwarded IP.
  const edgeCountry = request.headers.get("cf-ipcountry")?.trim().toUpperCase() ?? "";
  const countryDenied = TEMPORARY_DENIED_COUNTRIES.get(edgeCountry) === true;
  const ip = request.headers.get("cf-connecting-ip");
  const temporarilyDenied = ip !== null && Date.now() < TEMPORARY_ABUSE_DENIAL_EXPIRES_AT && TEMPORARY_ABUSE_IPS.has(ip);
  const exactIpDenied = ip !== null && DENIED_ABUSE_IPS.has(ip);
  const cloudflareIpDenied = ip === "104.28.166.238" && Date.now() < SINGLE_IP_CUTOFF;
  if (!cloudflareIpDenied && !countryDenied && !exactIpDenied && !temporarilyDenied) return null;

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
/** One bounded write per denied request. Never store query strings or credentials. */
export async function auditIpDenial(request: Request, gate: "origin" | "geo" | "vpn") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1000);
  try {
    const ip = gate === "origin" ? request.headers.get("cf-connecting-ip") :
      (await import("./request-telemetry.server")).getRequestTelemetry(request).ipAddress;
    if (!ip) return;
    const rule = gate !== "origin" ? gate + "-denial" :
      DENIED_ABUSE_IPS.has(ip) ? "exact-ip" :
      (TEMPORARY_ABUSE_IPS.has(ip) && Date.now() < TEMPORARY_ABUSE_DENIAL_EXPIRES_AT) ||
      (ip === "104.28.166.238" && Date.now() < SINGLE_IP_CUTOFF)
        ? "temporary-ip" : "country-denial";
    const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
    const { error } = await getSupabaseAdmin().from("temporary_bot_block_events").insert({
      ip_address: ip,
      request_path: new URL(request.url).pathname.slice(0, 500),
      http_method: /^[A-Za-z0-9_.-]{1,32}$/.test(request.method) ? request.method : "OTHER",
      status_code: 403,
      rule_key: rule,
      edge_country: request.headers.get("cf-ipcountry")?.slice(0, 10) || null,
    }).abortSignal(controller.signal);
    if (error) console.error("[ip-audit] insert failed");
  } catch {
    console.error("[ip-audit] write unavailable");
  } finally {
    clearTimeout(timer);
  }
}
