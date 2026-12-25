import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { buildSongReport, type SongRow } from "@/lib/song-report";

async function requireAdmin(accessToken: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Analytics authorization is not configured");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
  });
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) throw new Error("Not authenticated");
  const email = (data.user.email ?? "").toLowerCase();
  const allowed = (process.env.ADMIN_EMAILS ?? "")
    .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (!email || !allowed.includes(email)) throw new Error("Forbidden");
}

export const adminSongAnalytics = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) => z.object({ accessToken: z.string().min(10) }).parse(input))
  .handler(async ({ data }) => {
    await requireAdmin(data.accessToken);
    const admin = getSupabaseAdmin();
    const rows: SongRow[] = [];
    for (let from = 0; ; from += 1000) {
      if (from >= 200000) throw new Error("Song analytics exceeds the supported report size");
      const page = await admin.from("analytics_events")
        .select("event_name, occurred_at, visitor_id, session_id, is_new_visitor, is_internal, as_organization, device_type, source_group, utm_source, utm_campaign, country, region, metadata")
        .like("event_name", "song_%")
        .order("occurred_at", { ascending: true })
        .order("event_id", { ascending: true })
        .range(from, from + 999);
      if (page.error) throw new Error(page.error.message);
      rows.push(...((page.data ?? []) as unknown as SongRow[]));
      if ((page.data ?? []).length < 1000) break;
    }
    return buildSongReport(rows, Date.now());
  });
