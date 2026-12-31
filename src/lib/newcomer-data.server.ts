// What the newcomer card needs, in as little data as possible.
//
// Events that are alike in every column the visitor rules read are combined
// into one row with a count and a first and last time. No rule is applied here:
// human-sessions.ts judges the combined rows exactly as it judges single ones.
//
// The database can do the combining in one request (see
// docs/analytics-classification/2026-12-28-newcomer-card-data.sql). Without that
// function the app reads the events in pages and combines them as they arrive.
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { addDaysToDayKey, newYorkDayKey, startOfNewYorkDay } from "./admin-reports";
import { eachEventSince } from "./classifier-events.server";
import { CLASSIFIER_COLUMNS, type SessionEventRow } from "./human-sessions";
import { NEWCOMER_IDENTITY_COLUMNS, type NewcomerIdentity } from "./newcomer-qualification";

export const NEWCOMER_FUNCTION = "tftt_newcomer_card_v1";
const FUNCTION_VERSION = 1;
const DAY_MS = 86_400_000;
const WEEKS_SHOWN = 3;

/** Events the card counts one at a time, so they are never combined. */
export const NEVER_COMBINED = ["publication_click", "download"] as const;
/** Columns that must all be equal for two events to be combined. */
// ip_address stays out: the database card function groups on the columns
// below, and one visit keeps one address, so combining does not change it.
export const COMBINE_ON = CLASSIFIER_COLUMNS.filter(
  (column): column is Exclude<typeof column, "occurred_at" | "metadata" | "ip_address"> =>
    column !== "occurred_at" && column !== "metadata" && column !== "ip_address",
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

/** The start of the publishing week `at` falls in: Thursday 6pm in New York. */
export function publishingWeekStart(at: number): number {
  const today = newYorkDayKey(new Date(at));
  const sinceThursday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 3) % 7;
  const sixPm = (daysBack: number) =>
    Date.parse(startOfNewYorkDay(addDaysToDayKey(today, -daysBack))) + 18 * 3_600_000;
  const latest = sixPm(sinceThursday);
  return latest <= at ? latest : sixPm(sinceThursday + 7);
}

/**
 * The weeks the card shows, newest first, and their newcomers. The week now
 * running is always one of them, even before its first newcomer arrives.
 */
function weeksToShow(identities: NewcomerIdentity[], now: number) {
  const all = [...new Set(identities.map((row) => row.week_start_at))].sort().reverse();
  const current = publishingWeekStart(now);
  if (!all.some((key) => Date.parse(key) >= current)) all.unshift(new Date(current).toISOString());
  const weekKeys = all.slice(0, WEEKS_SHOWN);
  return { weekKeys, shown: identities.filter((row) => weekKeys.includes(row.week_start_at)) };
}

type Payload = {
  version?: number;
  identities: NewcomerIdentity[];
  profileColumns: string[];
  profiles: unknown[][];
  rowColumns: string[];
  rows: unknown[][];
};

/**
 * Rebuilds event rows from the function's answer. Returns null when the
 * installed function does not carry every column the current rules read, so a
 * newer rule is never applied to older data.
 */
export function readPayload(payload: Payload, now = Date.now()): NewcomerData | null {
  if (payload?.version !== FUNCTION_VERSION) return null;
  const carried = new Set([...payload.profileColumns, ...payload.rowColumns]);
  if (COMBINE_ON.some((column) => !carried.has(column))) return null;

  const profiles = payload.profiles.map((values) =>
    Object.fromEntries(payload.profileColumns.map((column, i) => [column, values[i]])),
  );
  const width = payload.rowColumns.length;
  // Each row: profile number, the row columns, first and last time, count, metadata.
  const events = payload.rows.map((values) => {
    const row: Record<string, unknown> = { ...profiles[values[0] as number] };
    for (let i = 0; i < width; i += 1) row[payload.rowColumns[i]!] = values[i + 1];
    row["occurred_at"] = new Date(values[width + 1] as number).toISOString();
    row["last_occurred_at"] = new Date(values[width + 2] as number).toISOString();
    row["event_count"] = values[width + 3];
    row["metadata"] = values[width + 4] ?? null;
    return row as SessionEventRow;
  });
  return { ...weeksToShow(payload.identities, now), events };
}

/** Only "the function is not there" may fall back; any other failure is shown. */
const isMissingFunction = (error: { code?: string; message?: string }) =>
  error.code === "PGRST202" || error.code === "42883";

async function fromFunction(since: string, now: number): Promise<NewcomerData | null> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.rpc(NEWCOMER_FUNCTION, { p_since: since });
  if (error) {
    if (isMissingFunction(error)) return null;
    throw new Error(error.message);
  }
  const result = readPayload(data as Payload, now);
  if (!result) console.warn(`[newcomers] ${NEWCOMER_FUNCTION} is out of date; reading in pages`);
  return result;
}

async function fromPages(since: string, now: number): Promise<NewcomerData> {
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
  const { shown, weekKeys } = weeksToShow([...identities.values()], now);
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

export async function loadNewcomerData(since: string, now = Date.now()): Promise<NewcomerData> {
  return (await fromFunction(since, now)) ?? fromPages(since, now);
}
