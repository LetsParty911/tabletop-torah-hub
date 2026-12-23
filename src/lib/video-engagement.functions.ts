import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { applySessionEvidence, buildVideoEngagementReport, videoTrafficClass, type VideoEventRow } from "./video-engagement";

const input = z.object({ accessToken: z.string().min(10), start: z.string().datetime(), end: z.string().datetime() })
  .refine((v) => Date.parse(v.end) > Date.parse(v.start) && Date.parse(v.end) - Date.parse(v.start) <= 367 * 86_400_000, "Invalid date range");

const BASE_COLUMNS = "event_id, occurred_at, visitor_id, session_id, action, placement, device_type, watched_seconds";
const AUDIT_COLUMNS = `${BASE_COLUMNS}, play_id, traffic_class, error_code`;

export const adminVideoEngagement = createServerFn({ method: "POST" })
  .inputValidator((x: unknown) => input.parse(x))
  .handler(async ({ data }) => {
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    await verifyAdminAccessToken(data.accessToken);
    const PAGE = 1000, MAX = 30_000;
    const rows: VideoEventRow[] = [];
    let truncated = false;
    // False until the audit columns exist in the database: every stored record
    // then reads as Unknown / Legacy.
    let classificationStored = true;

    // Authoritative store: Lovable Cloud. Read first so its record wins.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (let offset = 0; ; offset += PAGE) {
      if (offset >= MAX) { truncated = true; break; }
      const read = (columns: string) => supabaseAdmin.from("intro_video_events")
        .select(columns as "*")
        .gte("occurred_at", data.start).lt("occurred_at", data.end)
        .order("occurred_at", { ascending: true }).order("event_id", { ascending: true })
        .range(offset, offset + PAGE - 1);
      let { data: page, error } = await read(classificationStored ? AUDIT_COLUMNS : BASE_COLUMNS);
      if (error && classificationStored && /play_id|traffic_class|error_code/.test(error.message)) {
        classificationStored = false;
        ({ data: page, error } = await read(BASE_COLUMNS));
      }
      if (error) throw new Error(error.message);
      rows.push(...((page ?? []) as unknown as VideoEventRow[]));
      if ((page ?? []).length < PAGE) break;
    }

    // Records made before the dedicated table existed sit in general analytics.
    // They are read here only; their referral fields are never selected. The
    // same store supplies exact session evidence (owner-device marker, builder
    // test network) for records that carry no class of their own.
    let earlierRecords = 0, earlierError: string | null = null, evidenceError: string | null = null;
    let classified = rows;
    try {
      const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
      const ext = getSupabaseAdmin();
      const evidence = new Map<string, { isInternal: boolean | null; asOrganization: string | null }>();
      try {
        const { data: legacy, error } = await ext.from("analytics_events")
          .select("event_id, occurred_at, visitor_id, session_id, device_type, metadata, is_internal, as_organization")
          .eq("event_name", "intro_video").gte("occurred_at", data.start).lt("occurred_at", data.end)
          .order("occurred_at", { ascending: true }).limit(1000);
        if (error) throw new Error(error.message);
        for (const r of (legacy ?? []) as Array<Record<string, unknown>>) {
          const meta = (r["metadata"] ?? {}) as Record<string, unknown>;
          const sessionId = (r["session_id"] as string | null) ?? null;
          rows.push({
            event_id: String(r["event_id"]), occurred_at: String(r["occurred_at"]),
            visitor_id: (r["visitor_id"] as string | null) ?? null, session_id: sessionId,
            action: typeof meta["action"] === "string" ? meta["action"] : null,
            placement: typeof meta["placement"] === "string" ? meta["placement"] : null,
            device_type: (r["device_type"] as string | null) ?? null, watched_seconds: null,
            play_id: null, traffic_class: null, error_code: null,
          });
          if (sessionId) evidence.set(sessionId, { isInternal: r["is_internal"] === true, asOrganization: (r["as_organization"] as string | null) ?? null });
          earlierRecords += 1;
        }
      } catch (e) {
        earlierError = e instanceof Error ? e.message : "unavailable";
      }

      try {
        const pending = [...new Set(rows.filter((r) => videoTrafficClass(r) === "unknown" && r.session_id && !evidence.has(r.session_id))
          .map((r) => r.session_id as string))].slice(0, 4000);
        const CHUNK = 100;
        for (let i = 0; i < pending.length; i += CHUNK * 4) {
          const batches = [0, 1, 2, 3].map((n) => pending.slice(i + n * CHUNK, i + (n + 1) * CHUNK)).filter((b) => b.length);
          const results = await Promise.all(batches.map((ids) => ext.from("analytics_events")
            .select("session_id, is_internal, as_organization").eq("event_name", "session_start").in("session_id", ids).limit(1000)));
          for (const { data: found, error } of results) {
            if (error) throw new Error(error.message);
            for (const r of (found ?? []) as Array<Record<string, unknown>>) {
              evidence.set(String(r["session_id"]), { isInternal: r["is_internal"] === true, asOrganization: (r["as_organization"] as string | null) ?? null });
            }
          }
        }
      } catch (e) {
        evidenceError = e instanceof Error ? e.message : "unavailable";
      }
      classified = applySessionEvidence(rows, evidence);
    } catch (e) {
      earlierError = earlierError ?? (e instanceof Error ? e.message : "unavailable");
      classified = rows;
    }

    return { report: buildVideoEngagementReport(classified), truncated, earlierRecords, earlierError, evidenceError, classificationStored };
  });
