import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { FEATURED_SONG } from "@/lib/featured-song";
import { isInternalRequest } from "@/lib/internal-marker.server";
import { isAutomatedAgent } from "@/lib/request-telemetry.server";
import { isTestSiteRequest } from "@/lib/test-traffic";

/** One `song_download_served` row per download action, never for test or automated traffic. */
export async function recordSongDownloadServed(
  request: Request,
  { action, sid, vid }: { action: string; sid: string; vid: string },
): Promise<void> {
  try {
    if (isTestSiteRequest(request) || isAutomatedAgent(request.headers.get("user-agent") ?? "")) return;
    if (await isInternalRequest(request)) return;
    const admin = getSupabaseAdmin();
    // Take device, source and place from the session that asked.
    let context: Record<string, unknown> = {};
    const { data: prior } = await admin
      .from("analytics_events")
      .select("landing_path, device_type, source_group, referrer_host, utm_source, utm_medium, utm_campaign, country, region, city")
      .eq("session_id", sid)
      .eq("visitor_id", vid)
      .order("occurred_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (prior) context = Object.fromEntries(Object.entries(prior).filter(([, v]) => v != null));
    const { error } = await admin.from("analytics_events").upsert(
      [{
        ...context,
        event_id: "song-download-served-" + action,
        event_name: "song_download_served",
        occurred_at: new Date().toISOString(),
        visitor_id: vid,
        session_id: sid,
        path: "/api/song-download",
        parsha: FEATURED_SONG.parsha,
        jewish_year: FEATURED_SONG.year,
        metadata: { action_id: action, song_id: FEATURED_SONG.id, song_title: FEATURED_SONG.title },
      }],
      { onConflict: "event_id", ignoreDuplicates: true },
    );
    if (error) console.error("[song-download] record refused", error.message);
  } catch (error) {
    console.error("[song-download] record failed", error);
  }
}
