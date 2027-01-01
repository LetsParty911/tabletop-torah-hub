import { createFileRoute } from "@tanstack/react-router";
import { checkRateLimit } from "@/lib/rate-limit.server";
import { isTestSiteRequest } from "@/lib/test-traffic";
import { isMalformedViewPath } from "@/lib/malformed-view-path";
import { getRequestTelemetry, isAutomatedAgent } from "@/lib/request-telemetry.server";

// Legacy raw page_views ingest.
//
// `analytics_events` (POST /api/events) is the authoritative source for headline
// audience metrics. This route only keeps the historical raw feed alive, so it
// applies the same exclusions as the canonical ingest: obvious automation,
// admin routes, Lovable editor/preview traffic and any device an administrator
// marked internal with the signed, server-issued cookie are never recorded.
// A client-supplied internal flag is never trusted.

// Coarse device bucket derived from the user agent. The raw UA string is
// never stored — only "mobile" | "tablet" | "desktop".
function deviceTypeFrom(ua: string): string {
  const s = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(s)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|windows phone/.test(s)) return "mobile";
  return "desktop";
}

function isAdminPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/") || path.startsWith("/admin-analytics");
}

// Same convention the canonical report uses to recognise editor/preview traffic.
function isEditorPreviewTraffic(referrerHost: string, userAgent: string): boolean {
  const host = referrerHost.trim().toLowerCase();
  const ua = userAgent.toLowerCase();
  return (
    host === "lovable.dev" ||
    host.endsWith(".lovable.dev") ||
    host === "lovable.app" ||
    host.endsWith(".lovable.app") ||
    ua.includes("lovableapp/")
  );
}

export const Route = createFileRoute("/api/track-view")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!(await checkRateLimit(request, "track-view", "TRACKING_RATE_LIMITER"))) {
            return new Response(null, { status: 204 });
          }

          const telemetry = getRequestTelemetry(request);

          // Drop obvious automated traffic before anything is persisted,
          // exactly as /api/events does.
          if (isAutomatedAgent(telemetry.userAgent) || isTestSiteRequest(request)) {
            return new Response(null, { status: 204 });
          }

          // Internal/test device: verified only from the signed HttpOnly cookie.
          const { isInternalRequest } = await import("@/lib/internal-marker.server");
          if (await isInternalRequest(request)) {
            return new Response(null, { status: 204 });
          }

          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

          const rawPath = typeof body["path"] === "string" ? (body["path"] as string) : "";
          // Pathname only — never a query string.
          const path = (rawPath.split("?")[0] ?? "").slice(0, 300) || "/";
          if (isAdminPath(path)) {
            return new Response(null, { status: 204 });
          }
          // P36b: broken /view/ addresses come only from sitemap crawlers.
          if (isMalformedViewPath(path)) {
            return new Response(null, { status: 204 });
          }

          // Never record admin activity, even if the payload lies.
          const referer = request.headers.get("referer") ?? "";
          if (referer) {
            try {
              if (isAdminPath(new URL(referer).pathname)) {
                return new Response(null, { status: 204 });
              }
            } catch {
              /* ignore malformed referer */
            }
          }

          const str = (k: string, max = 300): string | null => {
            const v = body[k];
            return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
          };

          const sessionId = str("session_id", 80);
          const visitorId = str("visitor_id", 80);
          if (!sessionId || !visitorId) return new Response(null, { status: 204 });

          const referrerHost = str("referrer_host", 200);
          if (isEditorPreviewTraffic(referrerHost ?? "", telemetry.userAgent)) {
            return new Response(null, { status: 204 });
          }

          const cf = (request as unknown as { cf?: Record<string, unknown> }).cf ?? {};
          const cfTimezone =
            typeof cf["timezone"] === "string" && cf["timezone"].trim()
              ? cf["timezone"].trim()
              : null;

          const { resolveApproximateGeo } = await import("@/lib/ip-geo.server");
          const geo = await resolveApproximateGeo(telemetry);

          const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
          const supabase = getSupabaseAdmin();

          const row: Record<string, unknown> = {
            path,
            referrer: str("referrer", 800),
            referrer_host: referrerHost,
            utm_source: str("utm_source", 120),
            utm_medium: str("utm_medium", 120),
            utm_campaign: str("utm_campaign", 200),
            session_id: sessionId,
            visitor_id: visitorId,
            is_new_visitor: body["is_new_visitor"] === true,
            device_type: deviceTypeFrom(telemetry.userAgent),
            city: geo.city,
            region: geo.region,
            country: geo.country,
            postal_code: geo.postalCode,
            geo_source: geo.geoSource,
            timezone: cfTimezone,
          };

          const { error } = await supabase.from("page_views").insert(row);
          if (error && /geo_source|postal_code/.test(error.message)) {
            // Columns may not exist yet — never lose the page view.
            const { geo_source: _g, postal_code: _p, ...legacy } = row;
            await supabase.from("page_views").insert(legacy);
          }

          return new Response(null, { status: 204 });
        } catch (err) {
          console.error("[track-view] insert failed", err);
          return new Response(null, { status: 204 });
        }
      },
    },
  },
});
