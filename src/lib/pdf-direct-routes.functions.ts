import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Admin-only read of the daily direct-link counts, with titles joined by exact publication id. */
export const adminPdfDirectRoutes = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; from: string; to: string }) =>
    z.object({ accessToken: z.string().min(10), from: ymd, to: ymd }).parse(input),
  )
  .handler(async ({ data }) => {
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    await verifyAdminAccessToken(data.accessToken);
    if (data.to < data.from) throw new Error("Invalid date range");
    if (Date.parse(data.to) - Date.parse(data.from) > 92 * 86400_000) throw new Error("Range too long (max 92 days)");
    const { summarizeDirectRoutes, UNKNOWN_PUBLICATION_ID } = await import("./pdf-direct-routes");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows: Array<{ day: string; publication_id: string; route: string; outcome: string; request_class: string; requests: number }> = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: page, error } = await supabaseAdmin
        .from("pdf_direct_route_daily")
        .select("day, publication_id, route, outcome, request_class, requests")
        .gte("day", data.from).lte("day", data.to)
        .order("day", { ascending: false }).order("publication_id").order("route").order("outcome").order("request_class")
        .range(offset, offset + 999);
      if (error) throw new Error("Direct link counts are unavailable");
      rows.push(...(page ?? []));
      if ((page ?? []).length < 1000) break;
    }
    const ids = [...new Set(rows.map((row) => row.publication_id).filter((id) => id !== UNKNOWN_PUBLICATION_ID))];
    const catalog: Array<{ id: string; title: string | null; parsha_key: string | null; jewish_year: number | null }> = [];
    let titlesUnavailable = false;
    try {
      const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
      const ext = getSupabaseAdmin();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: found, error } = await ext.from("pdfs").select("id, title, parsha_key, jewish_year").in("id", ids.slice(i, i + 100));
        if (error) throw new Error(error.message);
        catalog.push(...(found ?? []));
      }
    } catch {
      titlesUnavailable = true; // counts still shown; titles are never guessed
    }
    return { from: data.from, to: data.to, titlesUnavailable, summary: summarizeDirectRoutes(rows, catalog) };
  });
