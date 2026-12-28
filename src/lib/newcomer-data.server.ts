// What the newcomer card needs, in as little data as possible.
//
// Events that are alike in every column the visitor rules read are combined
// into one row with a count and a first and last time. No rule is applied here:
// human-sessions.ts judges the combined rows exactly as it judges single ones.
//
// The events are read in pages and combined as they arrive, so the app never
// holds the individual events of the whole range at once.
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { eachEventSince } from "./classifier-events.server";
import { CLASSIFIER_COLUMNS, type SessionEventRow } from "./human-sessions";
import { NEWCOMER_IDENTITY_COLUMNS, type NewcomerIdentity } from "./newcomer-qualification";

const DAY_MS = 86_400_000;
const WEEKS_SHOWN = 3;

/** Events the card counts one at a time, so they are never combined. */
export const NEVER_COMBINED = ["publication_click", "download"] as const;
/** Columns that must all be equal for two events to be combined. */
export const COMBINE_ON = CLASSIFIER_COLUMNS.filter(
  (column): column is Exclude<typeof column, "occurred_at" | "metadata"> =>
    column !== "occurred_at" && column !== "metadata",
);

type EventRow = SessionEventRow & { event_id?: string | null };
type Group = { row: EventRow; first: number; firstId: string; last: number; count: number };

export function eventCombiner() {
  const groups = new Map<string, Group>();
  const seen = new Set<string>();
  const alone = new Set<string>(NEVER_COMBINED);
  let single = 0;

  return {
    add(rows: EventRow[]): void {
      for (const row of rows) {
        // The classifier ignores events that belong to no visit.
        if (!row.session_id?.trim()) continue;
        const id = row.event_id ?? "";
        if (id) {
          if (seen.has(id)) continue;
          seen.add(id);
        }
        const at = Date.parse(row.occurred_at);
        const keepAlone = alone.has(row.event_name ?? "");
        const key = keepAlone ? `#${single++}` : JSON.stringify(COMBINE_ON.map((column) => row[column] ?? null));
        const group = groups.get(key);
        if (!group) {
          groups.set(key, {
            row: keepAlone ? row : { ...row, metadata: null },
            first: at, firstId: id, last: at, count: 1,
          });
          continue;
        }
        group.count += 1;
        if (at > group.last) group.last = at;
        if (at < group.first || (at === group.first && id < group.firstId)) {
          group.first = at;
          group.firstId = id;
        }
      }
    },
    /** The combined rows, ordered by their first event, as single events would be. */
    rows(): SessionEventRow[] {
      return [...groups.values()]
        .sort((a, b) => a.first - b.first || (a.firstId < b.firstId ? -1 : a.firstId > b.firstId ? 1 : 0))
        .map(({ row, first, last, count }) => ({
          ...row,
          occurred_at: new Date(first).toISOString(),
          last_occurred_at: new Date(last).toISOString(),
          event_count: count,
        }));
    },
  };
}

export type NewcomerData = { shown: NewcomerIdentity[]; weekKeys: string[]; events: SessionEventRow[] };

const newestWeeks = (identities: NewcomerIdentity[]) =>
  [...new Set(identities.map((row) => row.week_start_at))].sort().reverse().slice(0, WEEKS_SHOWN);

export async function loadNewcomerData(since: string, now = Date.now()): Promise<NewcomerData> {
  const admin = getSupabaseAdmin();
  // Newest first, so a visitor who arrives during the load can only repeat a
  // row, never hide one.
  const identities = new Map<string, NewcomerIdentity>();
  for (let offset = 0; ; offset += 1000) {
    if (offset >= 12000) throw new Error("Newcomer list exceeds the supported report size");
    const { data: page, error } = await admin.from("analytics_newcomer_cohorts_v1")
      .select(NEWCOMER_IDENTITY_COLUMNS).gte("first_seen_at", since)
      .order("first_seen_at", { ascending: false }).order("visitor_id", { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error(error.message);
    for (const row of (page ?? []) as unknown as NewcomerIdentity[]) identities.set(row.visitor_id, row);
    if (!page || page.length < 1000) break;
  }
  // Only the newest weeks are shown, so only they are judged.
  const weekKeys = newestWeeks([...identities.values()]);
  const shown = [...identities.values()].filter((row) => weekKeys.includes(row.week_start_at));
  const combiner = eventCombiner();
  if (shown.length) {
    // A visit is judged as a whole, so reading starts a day before the earliest
    // shown newcomer was first seen (no recorded visit has spanned more).
    const earliest = shown.reduce((min, row) => Math.min(min, Date.parse(row.first_seen_at)), Infinity);
    const from = new Date(Math.max(Date.parse(since), earliest - DAY_MS)).toISOString();
    await eachEventSince(from, combiner.add, now);
  }
  return { shown, weekKeys, events: combiner.rows() };
}
