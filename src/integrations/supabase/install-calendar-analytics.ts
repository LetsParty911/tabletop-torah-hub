import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { verifyAdminAccessToken } from "@/lib/admin-auth.server";
import { withClassifierColumns } from "@/lib/human-sessions";
import {
  buildInstallCalendarReport,
  CALENDAR_RETURN_SOURCE,
  REPORT_START_ISO,
  type InstallCalendarRow,
} from "@/lib/install-calendar-report";

// P23: read-only. Raw rows are never changed; exclusions happen in the report.
const COLUMNS = withClassifierColumns("event_id, is_new_visitor, utm_source");
const PAGE = 1000;
const LIMIT = 200_000;

// Same query-builder shape as the song report reader.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readAll(query: () => any): Promise<InstallCalendarRow[]> {
  const rows: InstallCalendarRow[] = [];
  for (let from = 0; ; from += PAGE) {
    if (from >= LIMIT) throw new Error("The install and calendar report is too large to build");
    const { data, error } = await query()
      .order("occurred_at", { ascending: true })
      .order("event_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as InstallCalendarRow[]));
    if ((data ?? []).length < PAGE) return rows;
  }
}

export const adminInstallCalendarAnalytics = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string }) =>
    z.object({ accessToken: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    await verifyAdminAccessToken(data.accessToken);
    const admin = getSupabaseAdmin();
    const events = () =>
      admin.from("analytics_events").select(COLUMNS).gte("occurred_at", REPORT_START_ISO);

    const [own, googleTaps, returns] = await Promise.all([
      readAll(() =>
        events().in("event_name", ["cta_impression", "app_install", "calendar_reminder"]),
      ),
      readAll(() =>
        events()
          .eq("event_name", "outbound_click")
          .eq("metadata->>target_host", "calendar.google.com"),
      ),
      readAll(() =>
        events()
          .in("event_name", ["session_start", "page_view"])
          .ilike("utm_source", CALENDAR_RETURN_SOURCE),
      ),
    ]);
    const featureRows = [...own, ...googleTaps, ...returns];

    const sessionIds = [
      ...new Set(featureRows.map((row) => row.session_id).filter(Boolean)),
    ] as string[];
    const sessionRows: InstallCalendarRow[] = [];
    for (let i = 0; i < sessionIds.length; i += 100) {
      const chunk = sessionIds.slice(i, i + 100);
      sessionRows.push(
        ...(await readAll(() =>
          admin.from("analytics_events").select(COLUMNS).in("session_id", chunk),
        )),
      );
    }
    return buildInstallCalendarReport(featureRows, sessionRows, Date.now());
  });
