import { attributePdfAccessRows, type PdfAccessRow } from "./pdf-access";

/** Only used after admin authorization. Fetch related evidence in batches,
 * without a time cutoff: delayed redirects/retries must not move reporting day.
 * Never writes records, runs on public requests, or replaces raw event fields. */
export async function withGlobalPdfAttribution<T extends PdfAccessRow>(rows: T[], admin: any): Promise<T[]> {
  const relevant = rows.filter(r => r.event_name === "download" || r.event_name === "download_served");
  if (!relevant.length) return rows;
  const sessions = [...new Set(relevant.map(r => r.session_id?.trim()).filter((s): s is string => Boolean(s)))];
  const actions = [...new Set(relevant.map(r => r.metadata?.["action_id"]).filter((id): id is string => typeof id === "string" && Boolean(id.trim())).map(id => id.trim()))];
  const context: PdfAccessRow[] = [...relevant];
  const columns = "event_id,event_name,occurred_at,visitor_id,session_id,publication_id,metadata";
  async function read(field: string, values: string[]) {
    for (let index = 0; index < values.length; index += 75) {
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await admin.from("analytics_events").select(columns)
          .in("event_name", ["download", "download_served"])
          .in(field, values.slice(index, index + 75))
          .order("occurred_at", { ascending: true }).order("event_id", { ascending: true })
          .range(offset, offset + 999);
        if (error) throw new Error(`PDF attribution context unavailable: ${error.message}`);
        const page = (data ?? []) as PdfAccessRow[];
        context.push(...page);
        if (page.length < 1000) break;
      }
    }
  }
  // Exact IDs also find redirects delayed into another session. Session history
  // supplies legacy clicks without IDs, including both sides of a boundary.
  await Promise.all([read("session_id", sessions), read("metadata->>action_id", actions)]);
  return attributePdfAccessRows(rows, context);
}