// Qualification for the newcomer card, using the shared visitor classification.
// Who is new, and in which week, still comes from the database cohort view;
// whether a visit counts is decided here, the same way as everywhere else.
import { classifySessions, type SessionEventRow } from "./human-sessions";
import { isOpenPdfClick } from "./open-pdf-clicks";

export type NewcomerIdentity = {
  visitor_id: string;
  first_seen_at: string;
  week_start_at: string;
  week_end_at: string;
  first_source_group: string | null;
  first_utm_source: string | null;
  first_device: string | null;
  first_city: string | null;
  first_region: string | null;
};

/** The view columns that do not depend on any classification. */
export const NEWCOMER_IDENTITY_COLUMNS =
  "visitor_id, first_seen_at, week_start_at, week_end_at, first_source_group, first_utm_source, first_device, first_city, first_region";

export type QualifiedNewcomer = NewcomerIdentity & {
  qualified_in_first_week: boolean;
  qualified_first_week_sessions: number;
  qualified_later_week_sessions: number;
  publication_clicks: number;
  open_pdf_clicks: number;
  download_requests: number;
};

export function qualifyNewcomers(cohorts: NewcomerIdentity[], events: SessionEventRow[]): QualifiedNewcomer[] {
  const { humanIds } = classifySessions(events);

  // Per visitor: the events of their qualified sessions only.
  const byVisitor = new Map<string, Array<{ row: SessionEventRow; sessionId: string; at: number }>>();
  for (const row of events) {
    const sessionId = row.session_id?.trim();
    const visitorId = row.visitor_id?.trim();
    if (!sessionId || !visitorId || !humanIds.has(sessionId)) continue;
    const list = byVisitor.get(visitorId) ?? [];
    list.push({ row, sessionId, at: Date.parse(row.occurred_at) });
    byVisitor.set(visitorId, list);
  }

  return cohorts.map((cohort) => {
    const firstSeen = Date.parse(cohort.first_seen_at);
    const weekEnd = Date.parse(cohort.week_end_at);
    const list = byVisitor.get(cohort.visitor_id) ?? [];
    const starts = new Map<string, number>();
    for (const { sessionId, at } of list) starts.set(sessionId, Math.min(at, starts.get(sessionId) ?? at));
    const startTimes = [...starts.values()];
    const firstWeek = startTimes.filter((at) => at >= firstSeen && at < weekEnd).length;
    const actions = list.filter(
      ({ row, at }) => row.is_internal !== true && at >= firstSeen && at < weekEnd,
    );
    return {
      ...cohort,
      qualified_in_first_week: firstWeek > 0,
      qualified_first_week_sessions: firstWeek,
      qualified_later_week_sessions: startTimes.filter((at) => at >= weekEnd).length,
      publication_clicks: actions.filter(({ row }) => row.event_name === "publication_click").length,
      open_pdf_clicks: actions.filter(({ row }) =>
        isOpenPdfClick({ event_name: row.event_name, metadata: (row.metadata ?? null) as Record<string, unknown> | null }),
      ).length,
      download_requests: actions.filter(({ row }) => row.event_name === "download").length,
    };
  });
}
