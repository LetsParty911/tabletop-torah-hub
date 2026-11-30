/** Only settled values/scalar deadlines may cross Worker request boundaries. */
export function createPublishedRowsReader<T>(
  selections: readonly string[],
  quotaRestricted: (error: unknown) => boolean,
) {
  let backoffUntil = 0;
  const unavailable = () => new Error("Published collections are temporarily unavailable");
  const clear = () => { backoffUntil = 0; };

  async function read(select: (columns: string) => Promise<{ data: T[] | null; error: unknown }>): Promise<T[]> {
    if (backoffUntil > Date.now()) throw unavailable();
    // Each invocation owns its I/O. Never publish an in-flight promise in isolate state.
    for (const columns of selections) {
      const { data, error } = await select(columns);
      if (!error && data !== null) {
        clear();
        return data;
      }
      // A request-local abort must not open a circuit for unrelated visitors.
      if (error && /abort|cancelled|canceled|different request/i.test(String((error as { message?: string }).message ?? error))) {
        throw unavailable();
      }
      if (quotaRestricted(error)) {
        backoffUntil = Date.now() + 15_000;
        throw unavailable();
      }
    }
    backoffUntil = Date.now() + 10_000;
    throw unavailable();
  }
  return { read, clear };
}
