// The one loader for reports that need raw events only to apply the shared
// visitor classification (newcomer card, WhatsApp link report, engaged-reader
// alerts). Read-only.
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { withClassifierColumns, type SessionEventRow } from "./human-sessions";

export type ClassifierEventRow = SessionEventRow & { event_id: string };

const PAGE = 1000;
const MAX_ROWS = 250_000;
const SESSION_BATCH = 100;
// loadEventsSince reads day-long slices, this many at a time.
const SLICE_MS = 86_400_000;
const SLICE_CONCURRENCY = 3;

type Page = { data: unknown[] | null; error: { message: string } | null };

const tooLarge = () => new Error("Visitor classification exceeds the supported report size");

async function readAll(
  page: (from: number, to: number) => PromiseLike<Page>,
  onPage?: (rows: number) => void,
): Promise<ClassifierEventRow[]> {
  const out: ClassifierEventRow[] = [];
  for (let from = 0; ; from += PAGE) {
    // Fail loudly: a partial load would quietly change who qualifies.
    if (from >= MAX_ROWS) throw tooLarge();
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as ClassifierEventRow[];
    onPage?.(rows.length);
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const events = (extraColumns = "") =>
  getSupabaseAdmin()
    .from("analytics_events")
    .select(withClassifierColumns(extraColumns ? `event_id,${extraColumns}` : "event_id"));

/**
 * Every event at or after `since`, ordered by time and then event id.
 *
 * The range is cut into day-long slices and a few slices are read at once. Pages
 * inside one slice are read in turn, so a row that arrives during the load can
 * only repeat a row (dropped here by event id), never push one past a page that
 * was already read. The last slice has no upper bound. Any failed page rejects
 * the whole load: there is no partial result.
 */
export async function loadEventsSince(since: string, now = Date.now()): Promise<ClassifierEventRow[]> {
  const bounds = [since];
  for (let at = Date.parse(since) + SLICE_MS; at < now; at += SLICE_MS) bounds.push(new Date(at).toISOString());

  const slices = new Array<ClassifierEventRow[]>(bounds.length);
  let next = 0;
  let total = 0;
  let failure: unknown = null;
  const count = (rows: number) => {
    total += rows;
    if (total >= MAX_ROWS) throw tooLarge();
    // Another slice has already failed: stop asking for more.
    if (failure) throw failure;
  };
  const worker = async () => {
    while (!failure && next < bounds.length) {
      const index = next++;
      const until = bounds[index + 1];
      try {
        slices[index] = await readAll((from, to) => {
          const query = events().gte("occurred_at", bounds[index]!);
          return (until ? query.lt("occurred_at", until) : query)
            .order("occurred_at", { ascending: true })
            .order("event_id", { ascending: true })
            .range(from, to);
        }, count);
      } catch (error) {
        failure ??= error;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SLICE_CONCURRENCY, bounds.length) }, worker));

  const seen = new Set<string>();
  const out: ClassifierEventRow[] = [];
  for (const slice of slices)
    for (const row of slice) {
      if (row.event_id) {
        if (seen.has(row.event_id)) continue;
        seen.add(row.event_id);
      }
      out.push(row);
    }
  return out;
}

/** Every event of the given sessions, so each visit is judged as a whole. */
export async function loadSessionEvents(sessionIds: string[], extraColumns = ""): Promise<ClassifierEventRow[]> {
  const out: ClassifierEventRow[] = [];
  for (let i = 0; i < sessionIds.length; i += SESSION_BATCH) {
    const batch = sessionIds.slice(i, i + SESSION_BATCH);
    const rows = await readAll((from, to) =>
      events(extraColumns)
        .in("session_id", batch)
        .order("occurred_at", { ascending: true })
        .order("event_id", { ascending: true })
        .range(from, to),
    );
    for (const row of rows) out.push(row);
  }
  return out;
}
