// Server-only blocked-city visitor gate.
//
// Flow: request -> resolve IP/geo (existing ip-geo system + cache) -> if the
// visitor matches one of BLOCKED_CITIES, log the attempt to
// public.blocked_visits (Lovable Cloud, separate from every analytics table)
// and return a static 403 "not available from your location" page. Everyone else continues through
// the normal pipeline. Blocked visitors never load the site, so no client
// analytics fire for them.
//
// To add or remove a blocked location, edit BLOCKED_CITIES only.

import { getRequestTelemetry, isAdminPath } from "./request-telemetry.server";
import type { ApproximateGeo } from "./ip-geo.server";

/**
 * TEMPORARY master switch for city blocking. Set to true to re-enable the
 * BLOCKED_CITIES rules below; false = every visitor passes through untouched.
 * The list itself is intentionally left unchanged.
 */
export const GEO_BLOCKING_ENABLED = true;

export const BLOCK_ACTION = "location-restricted page served";

export type BlockedCity = {
  /** Lower-case city name as reported by the geo provider. */
  city: string;
  /** Accepted region spellings/abbreviations, lower-case. */
  regions: string[];
  /** Lower-case country code. */
  country: string;
  /** Human-readable label used in block_reason. */
  label: string;
};

export const BLOCKED_CITIES: BlockedCity[] = [
  { city: "ashburn", regions: ["virginia", "va"], country: "us", label: "Ashburn, VA" },
  { city: "hackensack", regions: ["new jersey", "nj"], country: "us", label: "Hackensack, NJ" },
  { city: "cranford", regions: ["new jersey", "nj"], country: "us", label: "Cranford, NJ" },
  { city: "council bluffs", regions: ["iowa", "ia"], country: "us", label: "Council Bluffs, IA" },
  { city: "bayonne", regions: ["new jersey", "nj"], country: "us", label: "Bayonne, NJ" },
  { city: "carnegie", regions: ["oklahoma", "ok"], country: "us", label: "Carnegie, OK" },
  { city: "blackburn", regions: ["england"], country: "gb", label: "Blackburn, England" },
  { city: "the dalles", regions: ["oregon", "or"], country: "us", label: "The Dalles, OR" },
  { city: "fulton", regions: ["kentucky", "ky"], country: "us", label: "Fulton, KY" },
  { city: "langhorne", regions: ["pennsylvania", "pa"], country: "us", label: "Langhorne, PA" },
  { city: "flower mound", regions: ["texas", "tx"], country: "us", label: "Flower Mound, TX" },
];

/** Exact single-IP denials (owner-authorized). Checked before any geo lookup. */
export const BLOCKED_IPS: ReadonlySet<string> = new Set(["12.75.139.6"]);

export function isBlockedIp(ip: string | null | undefined): boolean {
  return !!ip && BLOCKED_IPS.has(ip.trim());
}

/** Paths an exact-blocked IP may still reach: admin pages and server functions (admin controls/login). */
export function shouldCheckBlockedIp(path: string): boolean {
  if (isAdminPath(path)) return false;
  if (path.startsWith("/_serverFn")) return false;
  if (path.startsWith("/assets/") || path.startsWith("/@") || path.startsWith("/node_modules/") || path.startsWith("/src/")) return false;
  return true;
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** Returns the matched blocked city rule, or null. Exact city + region + country only. */
export function matchBlockedCity(geo: {
  city: string | null;
  region: string | null;
  country: string | null;
}): BlockedCity | null {
  const city = norm(geo.city);
  const region = norm(geo.region);
  const country = norm(geo.country);
  return (
    BLOCKED_CITIES.find(
      (r) => r.city === city && r.country === country && r.regions.includes(region),
    ) ?? null
  );
}

export function blockReasonFor(rule: BlockedCity): string {
  return `${rule.label} geo rule`;
}

/** Only real page/document navigations and direct PDF routes are checked. */
export function shouldCheck(request: Request, path: string): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (isAdminPath(path)) return false;
  if (
    path.startsWith("/assets/") ||
    path.startsWith("/api/") ||
    path.startsWith("/_serverFn") ||
    path.startsWith("/@") ||
    path.startsWith("/node_modules/") ||
    path.startsWith("/src/")
  )
    return false;
  if (path.startsWith("/view/")) return true;
  if (/\.[a-z0-9]{2,5}$/i.test(path)) return false; // static files
  return (request.headers.get("accept") ?? "").includes("text/html");
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>TorahForTheTable.com — Not available from your location</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f7f2e7;color:#1b2a4a;font-family:Georgia,serif;text-align:center;padding:24px}h1{font-size:1.1rem;letter-spacing:.08em;color:#b08a3e;margin:0 0 16px}h2{font-size:2rem;margin:0 0 12px}p{font-family:system-ui,sans-serif;color:#4a5570;margin:0}</style></head><body><main><h1>TorahForTheTable.com</h1><h2>Not available from your location</h2><p>Access to this site is restricted from your current network location. The site is not under maintenance.</p></main></body></html>`;

export function blockedResponse(): Response {
  return new Response(PAGE, {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "X-Robots-Tag": "noindex",
      "X-TFTT-Gate": "geo-block",
    },
  });
}

/** Returns a block Response for blocked-city traffic, or null to continue. Never throws. */
export async function checkGeoBlock(request: Request): Promise<Response | null> {
  // Disabled — allow every visitor through without any lookup or logging.
  if (!GEO_BLOCKING_ENABLED) return null;
  let path = "/";
  try {
    const url = new URL(request.url);
    path = url.pathname;

    // Exact-IP denial: precedes the geo lookup, so it applies even if lookups time out.
    const ipEarly = getRequestTelemetry(request).ipAddress;
    if (isBlockedIp(ipEarly) && shouldCheckBlockedIp(path)) {
      const { isInternalRequest } = await import("./internal-marker.server");
      if (!(await isInternalRequest(request))) {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          await supabaseAdmin.from("blocked_visits").insert({
            ip_address: ipEarly,
            path: (path + url.search).slice(0, 500),
            referrer: request.headers.get("referer")?.slice(0, 500) ?? null,
            user_agent: request.headers.get("user-agent") || null,
            blocked: true,
            block_reason: "exact IP rule",
            action: BLOCK_ACTION,
          });
        } catch (e) {
          console.error("[geo-block] ip log failed", e);
        }
        return blockedResponse();
      }
    }

    if (!shouldCheck(request, path)) return null;

    // The owner's admin-marked device (signed HttpOnly cookie) is never blocked.
    const { isInternalRequest } = await import("./internal-marker.server");
    if (await isInternalRequest(request)) return null;

    const t = getRequestTelemetry(request);

    // Temporary owner-authorized denylist: match BOTH the observed browser
    // signature and a privately stored, unexpired exact IP. Never deny a
    // request solely because of its city, network or Chrome version.
    const knownBotUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
    if (t.userAgent === knownBotUA && t.ipAddress && request.headers.get("cf-connecting-ip") === t.ipAddress) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 800);
      let denied = false;
      try {
        const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
        const { data, error } = await getSupabaseAdmin()
          .from("temporary_known_bot_denials").select("expires_at")
          .eq("ip_address", t.ipAddress).gt("expires_at", new Date().toISOString())
          .abortSignal(controller.signal).maybeSingle();
        denied = !error && !!data && Date.parse(data.expires_at) > Date.now();
      } catch {
        // Fail open for a transient lookup failure.
      } finally {
        clearTimeout(timeout);
      }
      if (denied) {
        // Use the existing admin-only security audit, never visitor analytics.
        // Bound the additional write and retain the 403 even if auditing fails.
        const auditController = new AbortController();
        const auditTimeout = setTimeout(() => auditController.abort(), 500);
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await supabaseAdmin.from("blocked_visits").insert({
            ip_address: t.ipAddress,
            country: t.country,
            path: path.slice(0, 500),
            user_agent: t.userAgent,
            blocked: true,
            block_reason: "temporary known bot",
            action: "HTTP 403",
          }).abortSignal(auditController.signal);
          if (error) console.error("[geo-block] temporary bot audit failed");
        } catch {
          console.error("[geo-block] temporary bot audit failed");
        } finally {
          clearTimeout(auditTimeout);
        }
        return new Response("Access temporarily restricted.", {
          status: 403,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-TFTT-Gate": "temporary-known-bot",
          },
        });
      }
    }
    const { memoizedLookup, withBudget, blockedCountries, NEGATIVE_MEMO_TTL_MS, BLOCK_MEMO_TTL_MS } = await import("./geo-block-memo");

    // Fast path 1: the hosting edge already knows the country. No blocked city
    // lies outside these countries, so skip every lookup for everyone else.
    const edgeCountry = (t.country ?? "").trim().toLowerCase();
    if (edgeCountry && !blockedCountries(BLOCKED_CITIES).has(edgeCountry)) return null;

    const memoKey = t.ipAddress || "";

    // Memoized per isolate, single-flight for concurrent navigations, and
    // time-boxed (fail open). The "blocking" provider chain and its own
    // persistent cache (geo_block_cache) are unchanged; analytics-only
    // providers are never consulted. A result without a city (provider
    // failure / country-only) is kept only briefly so it is retried soon.
    const lookup = async () => {
      const { resolveApproximateGeo } = await import("./ip-geo.server");
      return resolveApproximateGeo(t, "blocking");
    };
    // No IP (edge-only geo): nothing to key a memo on — time-boxed direct call.
    const geo: ApproximateGeo | null = memoKey
      ? await memoizedLookup<ApproximateGeo>(memoKey, lookup, undefined, (v) =>
          v && v.city ? BLOCK_MEMO_TTL_MS : NEGATIVE_MEMO_TTL_MS,
        )
      : await withBudget(lookup());
    if (!geo) return null;
    const rule = matchBlockedCity(geo);
    if (!rule) return null;

    // Log BEFORE returning the block. Each retry is its own row.
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("blocked_visits").insert({
        ip_address: t.ipAddress,
        city: geo.city,
        region: geo.region,
        country: geo.country,
        postal_code: geo.postalCode,
        geo_source: geo.geoSource,
        geo_provider: geo.provider,
        path: (path + url.search).slice(0, 500),
        referrer: request.headers.get("referer")?.slice(0, 500) ?? null,
        user_agent: t.userAgent || null,
        blocked: true,
        block_reason: blockReasonFor(rule),
        action: BLOCK_ACTION,
      });
    } catch (e) {
      console.error("[geo-block] log failed", e);
    }
    return blockedResponse();
  } catch (e) {
    console.error("[geo-block] check failed", e);
    return null;
  }
}
