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

async function readAll(page: (from: number, to: number) => PromiseLike<Page>): Promise<ClassifierEventRow[]> {
  const out: ClassifierEventRow[] = [];
  await readPages(page, (rows) => {
    for (const row of rows) out.push(row);
  });
  return out;
}

/** Reads page after page and hands each to `onRows`. Never stops part way quietly. */
async function readPages(
  page: (from: number, to: number) => PromiseLike<Page>,
  onRows: (rows: ClassifierEventRow[]) => void,
): Promise<void> {
  for (let from = 0; ; from += PAGE) {
    // Fail loudly: a partial load would quietly change who qualifies.
    if (from >= MAX_ROWS) throw tooLarge();
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as ClassifierEventRow[];
    onRows(rows);
    if (rows.length < PAGE) return;
  }
}

const events = (extraColumns = "") =>
  getSupabaseAdmin()
    .from("analytics_events")
    .select(withClassifierColumns(extraColumns ? `event_id,${extraColumns}` : "event_id"));

/**
 * Reads every event at or after `since` and hands the pages to `onPage`, so a
 * caller can summarise them without holding them all.
 *
 * The range is cut into day-long slices and a few slices are read at once. Pages
 * inside one slice arrive in time order, so a row that arrives during the load
 * can only repeat a row, never push one past a page that was already read; the
 * caller drops repeats by event id. The last slice has no upper bound. Any
 * failed page rejects the whole load.
 */
export async function eachEventSince(
  since: string,
  onPage: (rows: ClassifierEventRow[], slice: number) => void,
  now = Date.now(),
): Promise<void> {
  const bounds = [since];
  for (let at = Date.parse(since) + SLICE_MS; at < now; at += SLICE_MS) bounds.push(new Date(at).toISOString());

  let next = 0;
  let total = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (!failure && next < bounds.length) {
      const index = next++;
      const until = bounds[index + 1];
      try {
        await readPages(
          (from, to) => {
            const query = events().gte("occurred_at", bounds[index]!);
            return (until ? query.lt("occurred_at", until) : query)
              .order("occurred_at", { ascending: true })
              .order("event_id", { ascending: true })
              .range(from, to);
          },
          (rows) => {
            total += rows.length;
            if (total >= MAX_ROWS) throw tooLarge();
            // Another slice has already failed: stop asking for more.
            if (failure) throw failure;
            onPage(rows, index);
          },
        );
      } catch (error) {
        failure ??= error;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SLICE_CONCURRENCY, bounds.length) }, worker));
}

/** Every event at or after `since`, ordered by time and then event id, each one once. */
export async function loadEventsSince(since: string, now = Date.now()): Promise<ClassifierEventRow[]> {
  const slices: ClassifierEventRow[][] = [];
  await eachEventSince(since, (rows, slice) => {
    const kept = (slices[slice] ??= []);
    for (const row of rows) kept.push(row);
  }, now);

  const seen = new Set<string>();
  const out: ClassifierEventRow[] = [];
  for (const slice of slices)
    for (const row of slice ?? []) {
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
