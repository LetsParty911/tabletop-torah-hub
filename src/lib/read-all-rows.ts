// Reads every row a report asks for, a page at a time.
//
// The database API returns at most 1000 rows per request, however large the
// .limit() or .range() is, so a single large request silently drops the rest.
// Reports read through here instead: they get every row or an error, never part
// of the answer.
//
// The caller must give the query a unique ordering (a time column plus an id),
// so that pages neither overlap nor skip.

export const PAGE_SIZE = 1000;
/** A safety ceiling on what one report may hold, not a display limit. */
export const DEFAULT_MAX_ROWS = 250_000;

type Page = { data: unknown; error: { message: string } | null };
export type PageQuery = (from: number, to: number) => PromiseLike<Page>;
export type ReadOptions = { maxRows?: number; tooLarge?: string };

/** Hands each page to `onRows`, for reports that summarise rows without keeping them. */
export async function eachPage<Row>(
  page: PageQuery,
  onRows: (rows: Row[]) => void,
  { maxRows = DEFAULT_MAX_ROWS, tooLarge }: ReadOptions = {},
): Promise<void> {
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Row[];
    if (from + rows.length > maxRows)
      throw new Error(tooLarge ?? "This report holds more records than it can read. Choose a shorter range.");
    onRows(rows);
    if (rows.length < PAGE_SIZE) return;
  }
}

export async function readAllRows<Row>(page: PageQuery, options: ReadOptions = {}): Promise<Row[]> {
  const out: Row[] = [];
  await eachPage<Row>(page, (rows) => {
    for (const row of rows) out.push(row);
  }, options);
  return out;
}

/**
 * Keeps one copy of each repeated text value across rows. Most columns of an
 * event repeat from row to row, so this makes a large report far smaller in
 * memory without changing any value. Event ids are unique and left alone.
 */
export function sharedStrings(): <Row>(row: Row) => Row {
  const kept = new Map<string, string>();
  return <Row>(row: Row): Row => {
    const record = row as Record<string, unknown>;
    for (const key in record) {
      const value = record[key];
      if (typeof value !== "string" || key === "event_id" || key === "occurred_at") continue;
      const first = kept.get(value);
      if (first === undefined) kept.set(value, value);
      else record[key] = first;
    }
    return row;
  };
}
