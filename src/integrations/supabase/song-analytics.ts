import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { verifyAdminAccessToken } from "@/lib/admin-auth.server";
import { buildSongReport, SONG_PAGE_PATH, type SongRow } from "@/lib/song-report";

const COLUMNS =
  "event_name, occurred_at, path, visitor_id, session_id, is_new_visitor, is_internal, as_organization, " +
  "device_type, source_group, utm_source, referrer_host, user_agent, country, region, city, parsha, jewish_year, metadata";
// Only what telling readers from automated traffic needs.
const SESSION_COLUMNS =
  "event_name, occurred_at, path, visitor_id, session_id, is_new_visitor, is_internal, as_organization, " +
  "device_type, source_group, referrer_host, user_agent";
const PAGE = 1000;
const LIMIT = 200_000;

/** Reads every matching row, a page at a time, in a stable order. */
async function readAll(query: () => any): Promise<SongRow[]> {
  const rows: SongRow[] = [];
  for (let from = 0; ; from += PAGE) {
    if (from >= LIMIT) throw new Error("The song report is too large to build");
    const { data, error } = await query()
      .order("occurred_at", { ascending: true })
      .order("event_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as SongRow[]));
    if ((data ?? []).length < PAGE) return rows;
  }
}

export const adminSongAnalytics = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await verifyAdminAccessToken(data.accessToken);
    const admin = getSupabaseAdmin();
    const events = () => admin.from("analytics_events");

    const [songEvents, pageViews] = await Promise.all([
      readAll(() => events().select(COLUMNS).like("event_name", "song_%")),
      readAll(() =>
        events().select(COLUMNS).eq("event_name", "page_view").eq("path", SONG_PAGE_PATH),
      ),
    ]);
    const songRows = [...songEvents, ...pageViews];

    const sessionIds = [
      ...new Set(songRows.map((row) => row.session_id).filter(Boolean)),
    ] as string[];
    const sessionRows: SongRow[] = [];
    for (let i = 0; i < sessionIds.length; i += 100) {
      const chunk = sessionIds.slice(i, i + 100);
      sessionRows.push(
        ...(await readAll(() => events().select(SESSION_COLUMNS).in("session_id", chunk))),
      );
    }

    return buildSongReport(songRows, sessionRows, Date.now());
  });
