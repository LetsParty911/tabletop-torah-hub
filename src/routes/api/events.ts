import { createFileRoute } from "@tanstack/react-router";
import { checkRateLimit } from "@/lib/rate-limit.server";
import { canonicalCalendarMetadata } from "@/lib/calendar-tracking";
import { sanitizeCtaImpression } from "@/lib/cta-impression-contract";
import { canonicalInstallMetadata } from "@/lib/pwa-install-controller";
import { storeEventRows } from "@/lib/analytics-store.server";
import { isShulPosterSource } from "@/lib/source-group";
import { isTestSiteRequest } from "@/lib/test-traffic";
import { isMalformedViewPath } from "@/lib/malformed-view-path";
import {
  classifyIntroVideoTraffic, isIntroVideoSchemaBehind, toIntroVideoRow, toLegacyIntroVideoRows, type IntroVideoRow,
} from "@/lib/intro-video";
import { isInfrastructureOrganization, isQaTestOrganization } from "@/lib/traffic-confidence";
import {
  getRequestTelemetry,
  isAdminPath,
  isAutomatedAgent,
} from "@/lib/request-telemetry.server";

// Canonical first-party event ingest for the Phase 1 stream.
//
// Writes to public.analytics_events in the external "torah-by-the-table"
// project (see supabase_analytics_events_migration.sql). Legacy
// page_views / search_events / download_events writes are unaffected.
//
// Captures the raw client IP address, User-Agent, Accept-Language and
// low-entropy UA client hints server-side for accepted events, plus ASN /
// network organization when the edge runtime exposes them. Device type is
// derived here from the UA header and only the coarse bucket is persisted.
// Geo is limited to country + region + city + postal_code for this table.
// None of these values are ever read from the JSON request body.

export const ALLOWED_EVENTS = new Set([
  "session_start",
  "page_view",
  "homepage_journey_start",
  "section_impression",
  "publication_impression",
  "publication_click",
  "weekly_collection_cta_click",
  "filter_change",
  "search",
  "pdf_open",
  "pdf_options_click",
  "pdf_preview_focus",
  "download",
  "print_click",
  "share_click",
  "signup",
  "signup_attempt",
  "signup_failure",
  "heartbeat",
  "human_signal",
  "scroll_depth",
  "outbound_click",
  "noahide_footer_click",
  "chooser_select",
  "recommendation_view",
  "recommendation_click",
  "bundle_download",
  "bundle_diagnostic",
  "my_table_add",
  "my_table_remove",
  "my_table_open",
  "my_table_pdf",
  "my_table_reorder",
  "view_mode_change",
  "intro_video",
  "error",
  "my_table_close",
  "contact_submit",
  "contact_failure",
  "app_install",
  "calendar_reminder",
  "cta_impression",
  "cta_click",
  "song_impression",
  "song_page_view",
  "song_select",
  "song_lyrics_open",
  "song_play_click",
  "song_play_start",
  "song_pause",
  "song_resume",
  "song_listen",
  "song_milestone",
  "song_download_click",
  "song_download_error",
  "song_error",
]);

function deviceTypeFrom(ua: string): string {
  const s = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(s)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|windows phone/.test(s)) return "mobile";
  return "desktop";
}

// 204 means "nothing more to do": stored, or deliberately not recorded. The
// two answers below ask the browser to keep the events and send them again.
const retryLater = (status: 429 | 503, seconds: number) =>
  new Response(null, { status, headers: { "Retry-After": String(seconds) } });

export const Route = createFileRoute("/api/events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!(await checkRateLimit(request, "events", "TRACKING_RATE_LIMITER"))) {
            console.warn("[api/events] rate limited; batch not stored");
            return retryLater(429, 60);
          }

          // Drop obvious automated traffic before anything is persisted.
          if (isAutomatedAgent(request.headers.get("user-agent") ?? "")) {
            return new Response(null, { status: 204 });
          }

          // Never record admin activity, even if the payload claims otherwise.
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

          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          const incoming = Array.isArray(body["events"]) ? (body["events"] as unknown[]) : [];
          if (!incoming.length) return new Response(null, { status: 204 });

          // Internal/test device: verified from a signed HttpOnly cookie only.
          // Anything in the JSON body is ignored, so a public visitor cannot
          // mark their own traffic internal.
          const { isInternalRequest } = await import("@/lib/internal-marker.server");
          const isInternal = await isInternalRequest(request);
          // Branch previews and local builds share the production database.
          const isTestSite = isTestSiteRequest(request);
          // The owner's marked browser is excluded at ingest, including from
          // raw events and visitor-alert triggers. Never trust a payload flag.
          // Only its introduction-video activity is kept, in the video table
          // alone and labelled "owner", so it can never reach reader reports.
          if ((isInternal || isTestSite) && !incoming.some((raw) => (raw as { event_name?: unknown } | null)?.event_name === "intro_video")) {
            return new Response(null, { status: 204 });
          }

          // Approximate, network-derived location only, alongside the raw
          // client IP, User-Agent and request header telemetry.
          const t = getRequestTelemetry(request);
          const deviceType = deviceTypeFrom(t.userAgent);
          // One resolution per request (cached per IP for 7 days) — never per event.
          const { resolveApproximateGeo } = await import("@/lib/ip-geo.server");
          const geo = await resolveApproximateGeo(t);

          const rows: Array<Record<string, unknown>> = [];
          // Introduction-video activity is kept in its own table, never in the
          // canonical analytics rows, and carries no referral or campaign data.
          const videoRows: IntroVideoRow[] = [];
          const networkOrganization = geo.asOrganization ?? t.asOrganization;
          const videoTrafficClass = classifyIntroVideoTraffic({
            ownerDevice: isInternal,
            qaNetwork: isQaTestOrganization(networkOrganization),
            infrastructureNetwork: isInfrastructureOrganization(networkOrganization),
            networkKnown: Boolean(networkOrganization?.trim()),
            siteHost: request.headers.get("origin") || referer || request.headers.get("host") || request.url,
          });

          for (const raw of incoming.slice(0, 50)) {
            if (!raw || typeof raw !== "object") continue;
            const e = raw as Record<string, unknown>;

            const str = (k: string, max = 300): string | null => {
              const v = e[k];
              return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
            };

            const eventName = str("event_name", 60);
            const eventId = str("event_id", 100);
            const visitorId = str("visitor_id", 100);
            const sessionId = str("session_id", 100);
            if (!eventName || !ALLOWED_EVENTS.has(eventName)) {
              console.warn("[api/events] unknown event not stored:", eventName ?? "(none)");
              continue;
            }
            if (!eventId || !visitorId || !sessionId) {
              console.warn("[api/events] event without ids not stored:", eventName);
              continue;
            }

            const rawPath = str("path", 400) ?? "/";
            const path = (rawPath.split("?")[0] ?? "/").slice(0, 300);
            if (isAdminPath(path)) continue;
            // P36b: broken /view/ addresses come only from sitemap crawlers; never store them
            // (no row = no count and no first-visit alert).
            if (isMalformedViewPath(path)) continue;

            const occurredAt = str("occurred_at", 40);
            const occurred =
              occurredAt && !Number.isNaN(Date.parse(occurredAt))
                ? new Date(occurredAt).toISOString()
                : new Date().toISOString();

            if (eventName === "intro_video") {
              const videoRow = toIntroVideoRow(e, occurred, deviceType, videoTrafficClass);
              if (videoRow) videoRows.push(videoRow);
              continue;
            }
            // Nothing else from the owner's browser or a test copy is ever stored.
            if (isInternal || isTestSite) continue;

            const jy = Number(e["jewish_year"]);

            let metadata: Record<string, unknown> = {};
            if (
              e["metadata"] &&
              typeof e["metadata"] === "object" &&
              !Array.isArray(e["metadata"])
            ) {
              // Keep the payload small and predictable.
              metadata = Object.fromEntries(
                Object.entries(e["metadata"] as Record<string, unknown>)
                  .slice(0, 20)
                  .map(([k, v]) => [k.slice(0, 40), typeof v === "string" ? v.slice(0, 300) : v]),
              );
            }

            if (eventName === "app_install") {
              const sanitized = canonicalInstallMetadata(metadata);
              if (!sanitized) continue;
              metadata = sanitized;
            }

            if (eventName === "calendar_reminder") {
              const sanitized = canonicalCalendarMetadata(metadata);
              if (!sanitized) continue;
              metadata = sanitized;
            }

            // P23: feature + placement only; anything else is dropped, never stored.
            if (eventName === "cta_impression") {
              const sanitized = sanitizeCtaImpression(metadata);
              if (!sanitized) continue;
              metadata = sanitized;
            }

            if (eventName === "download" && (typeof metadata.correlation_state !== "string" || !["untagged", "cookie_match", "cookie_unavailable"].includes(metadata.correlation_state)))
              delete metadata.correlation_state;

            rows.push({
              event_id: eventId,
              event_name: eventName,
              occurred_at: occurred,
              visitor_id: visitorId,
              session_id: sessionId,
              is_new_visitor: e["is_new_visitor"] === true,
              path,
              landing_path: (str("landing_path", 400) ?? "").split("?")[0] || null,
              source_path: (str("source_path", 400) ?? "").split("?")[0] || null,
              publication_id: str("publication_id", 100),
              publication_title: str("publication_title", 300),
              publication_series: str("publication_series", 300),
              publisher: str("publisher", 200),
              parsha: str("parsha", 120),
              jewish_year: Number.isFinite(jy) && jy > 0 ? Math.trunc(jy) : null,
              device_type: deviceType,
              referrer_host: str("referrer_host", 200),
              referrer_url: str("referrer_url", 800),
              utm_source: str("utm_source", 120),
              utm_medium: str("utm_medium", 120),
              utm_campaign: str("utm_campaign", 200),
              utm_content: str("utm_content", 200),
              is_internal: isInternal,
              source_group: isShulPosterSource({
                utm_source: str("utm_source", 120),
                utm_medium: str("utm_medium", 120),
              })
                ? "Shul Poster"
                : (str("source_group", 40) ?? "Direct"),
              country: geo.country,
              region: geo.region,
              city: geo.city,
              postal_code: geo.postalCode,
              geo_source: geo.geoSource,
              geo_provider: geo.provider,
              geo_reliability: geo.reliability,
              network_type: geo.networkType,
              ip_address: t.ipAddress,
              user_agent: t.userAgent,
              accept_language: t.acceptLanguage,
              sec_ch_ua: t.secChUa,
              sec_ch_platform: t.secChPlatform,
              sec_ch_mobile: t.secChMobile,
              asn: geo.asn ?? t.asn,
              as_organization: geo.asOrganization ?? t.asOrganization,
              metadata,
            });
          }

          if (videoRows.length) {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const table = supabaseAdmin.from("intro_video_events");
            const options = { onConflict: "event_id", ignoreDuplicates: true };
            let { error: videoError } = await table.upsert(videoRows as never, options);
            // Before the audit columns are added to the database, keep what the
            // table can hold today instead of losing the activity.
            if (videoError && isIntroVideoSchemaBehind(videoError.message)) {
              const legacyRows = toLegacyIntroVideoRows(videoRows);
              videoError = legacyRows.length ? (await table.upsert(legacyRows as never, options)).error : null;
            }
            if (videoError) console.error("[api/events] video insert failed", videoError.message);
          }

          if (!rows.length) return new Response(null, { status: 204 });

          const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
          const supabase = getSupabaseAdmin();

          // P33: a publication event without its edition year (or parsha) gets
          // it from the catalogue row for that publication_id. Values the
          // browser sent are kept; failures store the rows unchanged.
          let stored = rows;
          try {
            const ctx = await import("@/lib/event-publication-context.server");
            const ids = ctx.idsNeedingContext(rows);
            if (ids.length) {
              const catalog = await ctx.resolveCatalogContext(ids, ctx.pdfsCatalogReader(supabase));
              stored = ctx.fillPublicationContext(rows, catalog);
            }
          } catch { /* Never lose events over the fallback. */ }

          // event_id is unique, so a resent event collapses onto one row.
          const result = await storeEventRows(
            (payload) =>
              supabase
                .from("analytics_events")
                .upsert(payload, { onConflict: "event_id", ignoreDuplicates: true }),
            stored,
          );
          if (!result.stored) {
            console.error("[api/events] insert failed", stored.length, "event(s):", result.reason);
            return retryLater(503, 5);
          }

          return new Response(null, { status: 204 });
        } catch (err) {
          console.error("[api/events] handler failed", err);
          return retryLater(503, 5);
        }
      },
    },
  },
});
