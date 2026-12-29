import { createFileRoute } from "@tanstack/react-router";
import { readCorrelation, recordDirectDownloadRedirect, recordDownloadRouteFailure, resolveWaitUntil, runInBackground } from "@/lib/pdf-route-diagnostics.server";
import { buildDownloadServedRow, type DownloadCatalogRow } from "@/lib/download-served";
import { isTestSiteRequest } from "@/lib/test-traffic";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { recordPdfTiming } from "@/lib/pdf-middleware-timing";
import { buildDownloadFilename } from "@/lib/download-filename";
import { probeStoredFile, type StorageProbe } from "@/lib/pdf-object-check.server";

// File-delivery endpoint must never be indexed.
const NOINDEX = { "X-Robots-Tag": "noindex" } as const;

// The PDFs bucket is public. Let Supabase's Storage CDN deliver the bytes
// directly instead of proxying every PDF through the app Worker. The app route
// still validates that the publication is published and preserves the friendly
// download filename, but it no longer sits in the file-transfer data path.
function publicDownloadUrl(admin: any, path: string, filename: string): string {
  const { data } = admin.storage.from("pdfs").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("Unable to build public PDF URL");

  const url = new URL(data.publicUrl);
  // Supabase Storage supports ?download=<filename> on public object URLs.
  url.searchParams.set("download", filename);
  return url.toString();
}

// Canonical `download_served` event.
//
// Meaning: the application validated the publication and issued the redirect to
// the real file. It is NOT proof that the file finished transferring — the
// bytes travel from the storage CDN directly to the browser and nothing reports
// completion back to us.
//
// The client passes an action_id (plus its own visitor/session ids) on the
// download link so this row correlates with the user-initiated `download`
// event. Correlation is accepted only through the same validation as /pdf:
// UUID action id and a visitor id matching the first-party tftt_vid cookie.
async function recordDownloadServed(
  request: Request,
  publicationId: string,
  filename: string,
  catalog: DownloadCatalogRow,
  storage: StorageProbe,
): Promise<void> {
  try {
    const correlation = readCorrelation(request);
    // Only correlate genuine, tagged download actions from the real site.
    if (!correlation || isTestSiteRequest(request)) return;
    const { sid: sessionId, vid: visitorId } = correlation;

    const { isAutomatedAgent } = await import("@/lib/request-telemetry.server");
    if (isAutomatedAgent(request.headers.get("user-agent") ?? "")) return;

    const { isInternalRequest } = await import("@/lib/internal-marker.server");
    const isInternal = await isInternalRequest(request);
    // A marked admin browser can access the PDF without generating any
    // download-served analytics event or visitor-alert side effect.
    if (isInternal) return;

    const admin = getSupabaseAdmin();

    // Inherit the session's own context (source, campaign, referrer, device)
    // from its latest reader event, so this server row never looks like a
    // separate "Direct" / "unknown device" visit. Latest, not earliest: a
    // reader may open a campaign link during a visit that began without one.
    const context: Record<string, unknown> = {};
    try {
      const { data: prior } = await admin
        .from("analytics_events")
        .select(
          "landing_path, device_type, source_group, referrer_host, referrer_url, utm_source, utm_medium, utm_campaign",
        )
        .eq("session_id", sessionId)
        .eq("visitor_id", visitorId)
        .neq("event_name", "download_served")
        .neq("event_name", "pdf_route_result")
        .neq("event_name", "download_route_failed")
        .order("occurred_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (prior) {
        for (const [k, v] of Object.entries(prior)) if (v != null) context[k] = v;
      }
    } catch {
      /* context is best-effort */
    }
    if (!context["device_type"]) {
      const ua = (request.headers.get("user-agent") ?? "").toLowerCase();
      context["device_type"] = /ipad|tablet|(android(?!.*mobile))/.test(ua)
        ? "tablet"
        : /mobi|iphone|ipod|android/.test(ua)
          ? "mobile"
          : "desktop";
    }

    const row = buildDownloadServedRow(correlation, publicationId, catalog, filename, context, new Date(), storage);

    const { error } = await admin
      .from("analytics_events")
      .upsert([row], { onConflict: "event_id", ignoreDuplicates: true });
    let failure = error;
    if (failure?.message.includes("is_internal")) {
      const { is_internal: _drop, ...legacy } = row;
      failure = (await admin
        .from("analytics_events")
        .upsert([legacy], { onConflict: "event_id", ignoreDuplicates: true })).error;
    }
    // Preserve the draft's refused-write diagnostics for both the first write
    // and the legacy-column retry; the newer failure variable covers both.
    if (failure) console.error("[view/download] download_served refused", failure.message);
  } catch (err) {
    console.error("[view/download] download_served failed", err);
  }
}

// Cloudflare's waitUntil keeps tracking alive after the redirect without
// making the visitor wait. Never fall back to awaiting analytics here: a slow
// Supabase read/write must not delay or prevent delivery of a valid PDF.
async function queueDownloadTracking(request: Request, id: string, filename: string, catalog: DownloadCatalogRow, storage: StorageProbe): Promise<void> {
  // No correlated action means no visitor event: at most one is added to the
  // separate daily count of direct links, which holds no visitor details.
  if (!readCorrelation(request)) {
    try { await recordDirectDownloadRedirect(request, id, catalog); } catch { /* never affects delivery */ }
    return;
  }
  try {
    await runInBackground(recordDownloadServed(request, id, filename, catalog, storage), await resolveWaitUntil(request));
  } catch (err) {
    // Tracking is best-effort. Keep the download working if scheduling fails.
    console.error("[view/download] unable to schedule tracking", err);
  }
}

export const Route = createFileRoute("/view/$id/download")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const requestUrl = new URL(request.url);
        const routeTimings: string[] = [];
        let adminBypass = false;
        if (requestUrl.searchParams.get("admin") === "1") {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const authHeader = request.headers.get("authorization");
            const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
            if (token) {
              const { data } = await supabaseAdmin.auth.getUser(token);
              const email = (data.user?.email ?? "").toLowerCase();
              const admins = (process.env["ADMIN_EMAILS"] ?? "")
                .split(",")
                .map((v) => v.trim().toLowerCase())
                .filter(Boolean);
              adminBypass = !!email && admins.includes(email);
            }
          } catch {
            adminBypass = false;
          }
        }
        const id = params.id;
        const checkMaintenance = async (): Promise<Response | null> => {
          if (adminBypass) return null;
          const maintenanceStarted = performance.now();
          const { maintenanceGate } = await import("@/lib/maintenance.server");
          const closed = await maintenanceGate(requestUrl.pathname);
          const duration = performance.now() - maintenanceStarted;
          routeTimings.push(`maintenance;dur=${duration.toFixed(1)}`);
          recordPdfTiming(request, "maintenance", duration);
          return closed;
        };

        if (!/^[0-9a-f-]{36}$/i.test(id)) {
          const closed = await checkMaintenance();
          if (closed) return closed;
          return new Response("Bad request", { status: 400, headers: NOINDEX });
        }

        try {
          // Run independent reads concurrently, just as the PDF view route does.
          // No redirect or analytics write is allowed before BOTH checks succeed.
          // Never cache published status or file_path between requests: admin
          // replacements and unpublishes must take effect on the next request.
          const maintenancePromise = checkMaintenance();
          const lookupPromise = (async () => {
            const lookupStarted = performance.now();
            try {
              const admin = getSupabaseAdmin();
              const result = await admin.from("pdfs")
                .select("title, file_path, published, parsha_key, publication, jewish_year")
                .eq("id", id)
                .maybeSingle();
              return { admin, ...result };
            } finally {
              const duration = performance.now() - lookupStarted;
              routeTimings.push(`pdf_lookup;dur=${duration.toFixed(1)}`);
              recordPdfTiming(request, "pdf_lookup", duration);
            }
          })();
          const [maintenance, lookup] = await Promise.allSettled([maintenancePromise, lookupPromise]);
          if (maintenance.status === "rejected") {
            // Unexpected maintenance read errors must not expose a storage URL.
            const { maintenanceResponse } = await import("@/lib/maintenance");
            return maintenanceResponse();
          }
          if (maintenance.value) return maintenance.value;
          if (lookup.status === "rejected") throw lookup.reason;
          const { admin, data: row, error } = lookup.value;

          if (error) {
            await recordDownloadRouteFailure(request, id, 500);
            return new Response("Download temporarily unavailable", { status: 500, headers: { ...NOINDEX, "Server-Timing": routeTimings.join(", ") } });
          }
          if (!row || !row.published || !row.file_path) {
            await recordDownloadRouteFailure(request, id, 404, row ?? null);
            return new Response("Not found", { status: 404, headers: { ...NOINDEX, "Server-Timing": routeTimings.join(", ") } });
          }

          const entry = {
            path: row.file_path as string,
            filename: buildDownloadFilename(
              row.parsha_key,
              row.publication || row.title,
            ),
          };

          const deliveryUrl = publicDownloadUrl(admin, entry.path, entry.filename);

          // A file that is gone must not be recorded as a download served.
          const storage = await probeStoredFile(deliveryUrl);
          if (storage.state === "missing") {
            await recordDownloadRouteFailure(request, id, 404, row, storage);
            return new Response("Not found", { status: 404, headers: { ...NOINDEX, "Server-Timing": routeTimings.join(", ") } });
          }

          // A validated redirect must never wait for analytics queries or writes.
          // Cloudflare continues this task after the response is returned.
          await queueDownloadTracking(request, id, entry.filename, row, storage);
          if (adminBypass && request.headers.get("X-Admin-Link") === "1") {
            return Response.json({ url: deliveryUrl }, { headers: { ...NOINDEX, "Cache-Control": "no-store", "Server-Timing": routeTimings.join(", ") } });
          }
          return new Response(null, {
            status: 302,
            headers: {
              ...NOINDEX,
              Location: deliveryUrl,
              // Do not cache the redirect itself. Supabase can cache the actual
              // public object, while publication/path changes take effect here.
              "Cache-Control": "no-store",
              "Timing-Allow-Origin": "*",
              "Server-Timing": routeTimings.join(", "),
            },
          });
        } catch (err) {
          console.error("[view/download] failed", err);
          await recordDownloadRouteFailure(request, id, 500);
          return new Response("Download failed", { status: 500, headers: NOINDEX });
        }
      },
    },
  },
});
