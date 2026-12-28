// Writing a batch of canonical events, with a short bounded retry.
//
// The write is an upsert on the unique event_id that ignores duplicates, so
// trying again can never count an event twice.

export type EventRowPayload = Record<string, unknown>;
type Write = (rows: EventRowPayload[]) => PromiseLike<{ error: { message: string } | null }>;

/** Columns a database may not have yet; drop only the one the error names. */
const OPTIONAL_COLUMNS = [
  "geo_source",
  "geo_provider",
  "geo_reliability",
  "network_type",
  "utm_content",
  "is_internal",
];

const RETRY_DELAYS_MS = [200, 600];

export async function storeEventRows(
  write: Write,
  rows: EventRowPayload[],
  delays: readonly number[] = RETRY_DELAYS_MS,
): Promise<{ stored: boolean; reason?: string }> {
  let payload = rows;
  let retries = 0;
  for (;;) {
    let reason: string;
    try {
      const { error } = await write(payload);
      if (!error) return { stored: true };
      reason = error.message;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    // Never lose the event over a column that does not exist yet.
    const missing = OPTIONAL_COLUMNS.find(
      (c) => reason.includes(c) && payload.some((row) => c in row),
    );
    if (missing) {
      payload = payload.map(({ [missing]: _drop, ...rest }) => rest);
      continue;
    }
    const delay = delays[retries++];
    if (delay === undefined) return { stored: false, reason };
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}
