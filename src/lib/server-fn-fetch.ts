/**
 * Browser fetch for server functions.
 *
 * Chrome holds an identical GET behind one that has not answered yet (its HTTP
 * cache lock), so a retry beside a stalled request would not leave the phone for
 * about 20 more seconds. "no-store" skips the cache; these responses are already
 * sent as no-store, so nothing is lost. See issue #313.
 */
export const serverFnFetch: typeof fetch = (url, init) => fetch(url, { ...init, cache: "no-store" });
