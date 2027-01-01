import { createStart, createMiddleware } from "@tanstack/react-start";
import { getLegacyPublicRedirect, recoveredLinkKind } from "@/lib/legacy-public-redirects";
import { recoveryCookie } from "@/lib/link-recovery";
import { getSenderNetRedirectTarget } from "@/lib/sender-net-redirects";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { serverFnFetch } from "@/lib/server-fn-fetch";
import { applyDocumentSecurityHeaders } from "@/lib/security-headers";
import { junkPathDecision } from "@/lib/malformed-view-path";
import { beginPdfTiming, endPdfTiming, recordPdfTiming, withPdfTimings } from "@/lib/pdf-middleware-timing";

// First gate for every request reaching Start: exact abuse-IP denials and the
// owner-authorized temporary CN-only emergency rule. Also owns PDF timing headers.
const countryGate = createMiddleware().server(async ({ next, request }) => {
  const started = performance.now();
  const timings = beginPdfTiming(request);
  try {
    const { checkCountryBlock } = await import("@/lib/country-block.server");
    const denied = checkCountryBlock(request);
    if (denied?.status === 403) {
      try {
        const { auditIpDenial } = await import("@/lib/country-block.server");
        await auditIpDenial(request, "origin");
      } catch {
        console.error("[ip-audit] module unavailable");
      }
    }
    if (denied) return { response: denied } as never;
    const result = await next();
    // Only the outermost middleware writes headers. Inner response
    // replacements can be discarded by the deployed framework adapter.
    if (!timings) return result;
    recordPdfTiming(request, "app_total", performance.now() - started);
    const response = (result as { response?: Response }).response;
    if (!(response instanceof Response)) return result;
    const measured = withPdfTimings(response, timings);
    return measured === response ? result : { ...result, response: measured };
  } finally {
    endPdfTiming(request);
  }
});

/**
 * Cache-Control header policy for the HTML entry point and static assets.
 *
 * - HTML documents must always be revalidated so that new deploys are picked up
 *   immediately (hashed JS/CSS references in the shell change every build).
 * - Only fingerprinted code and original series covers are immutable.
 *   Mutable logos and publication artwork must be revalidated.
 *
 * HTML <meta http-equiv="Cache-Control"> is unreliable and ignored by most
 * browsers / CDNs, so we set real HTTP response headers here on the Worker.
 */
/**
 * Permanent domain consolidation: torahforthetable.org (and www) is not a
 * separate site — every path 308-redirects to the same path on the .com apex.
 */
const dotOrgRedirect = createMiddleware().server(async ({ next, request }) => {
  try {
    const url = new URL(request.url);
    if (/(^|\.)torahforthetable\.org$/i.test(url.hostname)) {
      const target = `https://torahforthetable.com${url.pathname}${url.search}`;
      return {
        response: new Response(null, {
          status: 308,
          headers: { Location: target, "Cache-Control": "public, max-age=3600" },
        }),
      } as never;
    }
  } catch {
    /* never break the request */
  }
  return next();
});

const cacheControl = createMiddleware().server(async ({ next, request }) => {
  const result = await next();
  const response = (result as { response?: Response }).response;
  if (!response || !(response instanceof Response)) return result;
  const path = new URL(request.url).pathname;
  const contentType = response.headers.get("content-type") || "";
  const isDocument = contentType.includes("text/html");
  const isLiveData = /^\/(?:_serverFn)(?:\/|$)/.test(path) || path === "/api/site-version";
  // /assets contains mutable public logos as well as fingerprinted Vite files.
  // Only genuinely versioned files are immutable; never blanket-cache /assets.
  const isImmutable = /^\/original-series-covers\/[^/]+\.[a-f0-9]{10}\.webp$/.test(path) ||
    /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|woff2?)$/.test(path);
  const isMutableAsset = /^\/(?:assets|publication-covers|original-series-covers)\//.test(path) ||
    path === "/sw.js" || path === "/manifest.webmanifest";
  if (!isDocument && !isLiveData && !isImmutable && !isMutableAsset) return result;
  const headers = new Headers(response.headers);
  if (isDocument || isLiveData) {
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("Pragma", "no-cache");
    headers.set("Expires", "0");
    if (isDocument) applyDocumentSecurityHeaders(headers, new URL(request.url).hostname);
  } else if (isImmutable && response.ok) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  } else {
    headers.set("Cache-Control", "no-cache, max-age=0, must-revalidate");
  }
  // Response headers may be immutable at the Worker boundary.
  return { ...result, response: new Response(response.body, {
    status: response.status, statusText: response.statusText, headers,
  }) };
});

/**
 * Blocked-city visitor gate (exact city + region + country rules in
 * BLOCKED_CITIES): resolve approximate IP location server-side (memoized,
 * single-flight, time-boxed, fail open), log the attempt to blocked_visits,
 * and serve a static 403 "not available from your location" page. All logic
 * lives in geo-block.server.ts; everyone else falls through to next().
 */
const geoBlock = createMiddleware().server(async ({ next, request }) => {
  const started = performance.now();
  const { checkGeoBlock } = await import("@/lib/geo-block.server");
  const blocked = await checkGeoBlock(request);
  const duration = performance.now() - started;
  if (blocked?.status === 403 && blocked.headers.get("X-TFTT-Gate") !== "temporary-known-bot") {
    try {
      const { auditIpDenial } = await import("@/lib/country-block.server");
      await auditIpDenial(request, "geo");
    } catch {
      console.error("[ip-audit] module unavailable");
    }
  }
  if (blocked) return { response: blocked } as never;
  recordPdfTiming(request, "geo_gate", duration);
  return next();
});

/**
 * Optional anonymous-network monitor / gate. Defaults to monitor-only.
 * Runs ahead of location restrictions, with admin and marked-device exemptions.
 */
const vpnGate = createMiddleware().server(async ({ next, request }) => {
  const started = performance.now();
  const { checkVpnBlock } = await import("@/lib/vpn-block.server");
  const denied = await checkVpnBlock(request);
  const duration = performance.now() - started;
  if (denied?.status === 403) {
    try {
      const { auditIpDenial } = await import("@/lib/country-block.server");
      await auditIpDenial(request, "vpn");
    } catch {
      console.error("[ip-audit] module unavailable");
    }
  }
  if (denied) return { response: denied } as never;
  recordPdfTiming(request, "vpn_gate", duration);
  return next();
});

/**
 * Maintenance traffic: after the response exists, log a sanitized row when a
 * real public HTML navigation was served while persistent maintenance is ON.
 * Runs after geoBlock, so blocked-city requests stay only in blocked_visits.
 * Best-effort and fail-open; see maintenance-traffic.server.ts.
 */
const maintenanceTraffic = createMiddleware().server(async ({ next, request }) => {
  const result = await next();
  const started = performance.now();
  try {
    const response = (result as { response?: Response }).response;
    // Successful redirects cannot qualify as maintenance HTML; avoid loading telemetry.
    if (response?.status === 302 && response.headers.has("Location")) {
      recordPdfTiming(request, "maintenance_traffic", performance.now() - started);
      return result;
    }
    const { recordMaintenanceVisitFromMiddleware } = await import("@/lib/maintenance-traffic.server");
    await recordMaintenanceVisitFromMiddleware(request, response);
  } catch {
    /* never break the request */
  }
  recordPdfTiming(request, "maintenance_traffic", performance.now() - started);
  return result;
});

// Recover explicitly known public URLs before rendering or analytics.
// Existing Sender.net bundle links retain their own middleware and targets.
const legacyPublicLinks = createMiddleware().server(async ({ next, request }) => {
  const redirect = getLegacyPublicRedirect(request.url, request.method);
  if (!redirect) return next();
  const headers = new Headers({
    Location: redirect.location,
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  });
  const recovered = recoveredLinkKind(request.url);
  if (recovered) headers.set("Set-Cookie", recoveryCookie(recovered, new URL(request.url).protocol === "https:"));
  return { response: new Response(null, { status: redirect.status, headers }) } as never;
});

// Sender.net email links redirect before rendering; only the tagged homepage
// load is attributed, with no analytics event for the short path itself.
const senderNetShortLinks = createMiddleware().server(async ({ next, request }) => {
  const url = new URL(request.url);
  const target = request.method === "GET"
    ? getSenderNetRedirectTarget(url.pathname)
    : undefined;
  if (target) {
    return {
      response: new Response(null, {
        status: 302,
        headers: {
          Location: target,
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex",
        },
      }),
    } as never;
  }
  return next();
});

// P36 step 2b: sitemap-crawler junk and broken /view/ ids are answered here,
// before the app loads, so they never render a page, send analytics or raise a
// visit alert. Valid addresses (real readers and real crawlers) pass untouched.
export const junkPathGate = createMiddleware().server(async ({ next, request }) => {
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  let decision;
  try {
    decision = junkPathDecision(new URL(request.url).pathname);
  } catch {
    return next();
  }
  if (decision.action === "allow") return next();
  if (decision.action === "redirect") {
    return {
      response: new Response(null, {
        status: 302,
        headers: {
          Location: decision.location,
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex",
        },
      }),
    } as never;
  }
  return {
    response: new Response(request.method === "HEAD" ? null : "Not found", {
      status: decision.status,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "X-Robots-Tag": "noindex",
      },
    }),
  } as never;
});

const ownerAlerts = createMiddleware().server(async ({ next, request }) => {
  if (request.method !== "POST" || !request.headers.has("x-tftt-ticket") ||
      new URL(request.url).pathname !== "/contact") return next();
  const { drainAlerts } = await import("@/lib/owner-alerts.server");
  return { response: await drainAlerts(request.headers.get("x-tftt-ticket") ?? "") } as never;
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  serverFns: { fetch: serverFnFetch },
  requestMiddleware: [countryGate, dotOrgRedirect, legacyPublicLinks, senderNetShortLinks, junkPathGate, vpnGate, geoBlock, maintenanceTraffic, ownerAlerts, cacheControl],
}));
