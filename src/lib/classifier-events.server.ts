// The one loader for reports that need raw events only to apply the shared
// visitor classification (newcomer card, WhatsApp link report). Read-only.
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { withClassifierColumns, type SessionEventRow } from "./human-sessions";

export type ClassifierEventRow = SessionEventRow & { event_id: string };

const PAGE = 1000;
const MAX_ROWS = 250_000;
const SESSION_BATCH = 100;

type Page = { data: unknown[] | null; error: { message: string } | null };

async function readAll(page: (from: number, to: number) => PromiseLike<Page>): Promise<ClassifierEventRow[]> {
  const out: ClassifierEventRow[] = [];
  for (let from = 0; ; from += PAGE) {
    // Fail loudly: a partial load would quietly change who qualifies.
    if (from >= MAX_ROWS) throw new Error("Visitor classification exceeds the supported report size");
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as ClassifierEventRow[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const events = () =>
  getSupabaseAdmin().from("analytics_events").select(withClassifierColumns("event_id"));

/** Every event at or after `since`. */
export function loadEventsSince(since: string): Promise<ClassifierEventRow[]> {
  return readAll((from, to) =>
    events()
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: true })
      .order("event_id", { ascending: true })
      .range(from, to),
  );
}

/** Every event of the given sessions, so each visit is judged as a whole. */
export async function loadSessionEvents(sessionIds: string[]): Promise<ClassifierEventRow[]> {
  const out: ClassifierEventRow[] = [];
  for (let i = 0; i < sessionIds.length; i += SESSION_BATCH) {
    const batch = sessionIds.slice(i, i + SESSION_BATCH);
    const rows = await readAll((from, to) =>
      events()
        .in("session_id", batch)
        .order("occurred_at", { ascending: true })
        .order("event_id", { ascending: true })
        .range(from, to),
    );
    for (const row of rows) out.push(row);
  }
  return out;
}
