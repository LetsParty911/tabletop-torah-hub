import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const adminListBlockedVisits = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    await verifyAdminAccessToken(data.accessToken);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("blocked_visits")
      .select("id, created_at, ip_address, city, region, country, path, referrer, user_agent, blocked, block_reason, action")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const { count, error: countError } = await supabaseAdmin
      .from("blocked_visits")
      .select("id", { count: "exact", head: true })
      .eq("blocked", true)
      .eq("block_reason", "temporary known bot")
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    // An unavailable count must not masquerade as zero rejected requests.
    return { rows: rows ?? [], temporaryBotBlocks24h: countError ? null : count };
  });
