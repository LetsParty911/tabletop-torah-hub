import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { summarizeVideoEngagement, type VideoEventRow } from "./video-engagement";

const input = z.object({ accessToken: z.string().min(10), start: z.string().datetime(), end: z.string().datetime() })
  .refine((v) => Date.parse(v.end) > Date.parse(v.start) && Date.parse(v.end) - Date.parse(v.start) <= 367 * 86_400_000, "Invalid date range");

export const adminVideoEngagement = createServerFn({ method: "POST" })
  .inputValidator((x: unknown) => input.parse(x))
  .handler(async ({ data }) => {
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    await verifyAdminAccessToken(data.accessToken);
    const PAGE = 1000, MAX = 30_000;
    const rows: VideoEventRow[] = [];
    let truncated = false;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (let offset = 0; ; offset += PAGE) {
      if (offset >= MAX) { truncated = true; break; }
      const { data: page, error } = await supabaseAdmin.from("intro_video_events")
        .select("event_id, occurred_at, visitor_id, session_id, action, placement, device_type, watched_seconds")
        .gte("occurred_at", data.start).lt("occurred_at", data.end)
        .order("occurred_at", { ascending: true }).order("event_id", { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (error) throw new Error(error.message);
      rows.push(...((page ?? []) as VideoEventRow[]));
      if ((page ?? []).length < PAGE) break;
    }

    // Records made before the dedicated table existed sit in general analytics.
    // They are read here only; their referral fields are never selected.
    let earlierRecords = 0, earlierError: string | null = null;
    try {
      const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
      const { data: legacy, error } = await getSupabaseAdmin().from("analytics_events")
        .select("event_id, occurred_at, visitor_id, session_id, device_type, metadata")
        .eq("event_name", "intro_video").gte("occurred_at", data.start).lt("occurred_at", data.end)
        .order("occurred_at", { ascending: true }).limit(1000);
      if (error) throw new Error(error.message);
      for (const r of (legacy ?? []) as Array<Record<string, unknown>>) {
        const meta = (r["metadata"] ?? {}) as Record<string, unknown>;
        rows.push({
          event_id: String(r["event_id"]), occurred_at: String(r["occurred_at"]),
          visitor_id: (r["visitor_id"] as string | null) ?? null, session_id: (r["session_id"] as string | null) ?? null,
          action: typeof meta["action"] === "string" ? meta["action"] : null,
          placement: typeof meta["placement"] === "string" ? meta["placement"] : null,
          device_type: (r["device_type"] as string | null) ?? null, watched_seconds: null,
        });
        earlierRecords += 1;
      }
    } catch (e) {
      earlierError = e instanceof Error ? e.message : "unavailable";
    }

    return { summary: summarizeVideoEngagement(rows), truncated, earlierRecords, earlierError };
  });
