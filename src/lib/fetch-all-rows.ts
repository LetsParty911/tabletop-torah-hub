/**
 * PostgREST returns at most 1000 rows per request, so a catalogue-wide read
 * must page. The query needs a unique tie-breaker in its order, or rows can
 * repeat or go missing between pages.
 */
export const ROWS_PER_REQUEST = 1000;

type RowsResult<T> = { data: T[] | null; error: { message: string } | null };

export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<RowsResult<T>>,
): Promise<RowsResult<T>> {
  const rows: T[] = [];
  for (let from = 0; ; from += ROWS_PER_REQUEST) {
    const { data, error } = await page(from, from + ROWS_PER_REQUEST - 1);
    // A failed page fails the whole read: a partial catalogue is not a result.
    if (error || !data) return { data: null, error: error ?? { message: "No rows returned" } };
    rows.push(...data);
    if (data.length < ROWS_PER_REQUEST) return { data: rows, error: null };
  }
}
