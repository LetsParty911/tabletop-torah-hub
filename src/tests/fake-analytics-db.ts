/**
 * In-memory stand-in for the analytics database, for report tests only. Like
 * PostgREST it returns only the selected columns, at most 1000 rows a request,
 * and reports a column it lacks with error 42703. Never talks to a network.
 */
export type FakeRow = Record<string, unknown>;
export type FakeError = { code?: string; message: string };
export type FakeQuery = {
  table: string;
  columns: string[] | null;
  filters: Array<[string, string, unknown]>;
  orders: Array<[string, boolean]>;
  from: number;
  to: number | null;
};

export function fakeAnalyticsDb(tables: Record<string, FakeRow[]>) {
  const db = {
    tables,
    queries: [] as FakeQuery[],
    upserts: [] as Array<{ table: string; row: unknown }>,
    missingColumns: new Set<string>(),
    /** Return an error to make this request fail. */
    fail: null as null | ((query: FakeQuery, index: number) => FakeError | null),
    delayMs: 0,
    inFlight: 0,
    maxInFlight: 0,
    rpcCalls: [] as Array<{ name: string; args: unknown }>,
    /** Answers a database function call; by default no function is installed. */
    rpc: null as null | ((name: string, args: unknown) => { data: unknown; error: FakeError | null }),
    client: {
      from: (table: string) => builder(table),
      rpc: async (name: string, args: unknown) => {
        db.rpcCalls.push({ name, args });
        return db.rpc?.(name, args) ?? { data: null, error: { code: "PGRST202", message: `function ${name} not found` } };
      },
    },
  };

  const cache = new Map<string, { source: FakeRow[]; size: number; rows: FakeRow[] }>();
  const value = (row: FakeRow, field: string): unknown => {
    const [column, key] = field.split("->>");
    return key ? (row[column!] as FakeRow | undefined)?.[key] : row[column!];
  };
  // Sorting large fixtures parses the same timestamps many times over.
  const parsed = new Map<string, number | string>();
  const time = (v: unknown): number | string => {
    if (typeof v !== "string") return v as number;
    let out = parsed.get(v);
    if (out === undefined) parsed.set(v, (out = /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : v));
    return out;
  };
  const compare = (a: unknown, b: unknown) => {
    const [x, y] = [time(a), time(b)];
    return x === y ? 0 : (x as never) < (y as never) ? -1 : 1;
  };

  const select = (source: FakeRow[], query: FakeQuery): FakeRow[] => {
    const rows = source.filter((row) =>
      query.filters.every(([op, field, want]) => {
        const have = value(row, field);
        if (op === "eq") return have === want;
        if (op === "neq") return have !== want;
        if (op === "is") return (have ?? null) === want;
        if (op === "like") {
          const pattern = String(want).split("%").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
          return typeof have === "string" && new RegExp(`^${pattern}$`).test(have);
        }
        if (op === "in") return (want as unknown[]).includes(have);
        if (have === null || have === undefined) return false;
        const c = compare(have, want);
        return op === "gte" ? c >= 0 : op === "gt" ? c > 0 : op === "lte" ? c <= 0 : c < 0;
      }),
    );
    return rows.sort((a, b) => {
      for (const [field, ascending] of query.orders) {
        const c = compare(a[field], b[field]);
        if (c) return ascending ? c : -c;
      }
      return 0;
    });
  };

  function builder(table: string) {
    const query: FakeQuery = { table, columns: null, filters: [], orders: [], from: 0, to: null };
    let head = false;
    let counting = false;
    let single = false;

    async function run() {
      const index = db.queries.push(query) - 1;
      db.inFlight += 1;
      db.maxInFlight = Math.max(db.maxInFlight, db.inFlight);
      try {
        if (db.delayMs) await new Promise((r) => setTimeout(r, db.delayMs));
        const injected = db.fail?.(query, index);
        if (injected) return { data: null, error: injected, count: null };
        const missing = query.columns?.find((c) => db.missingColumns.has(c));
        if (missing)
          return { data: null, count: null, error: { code: "42703", message: `column ${table}.${missing} does not exist` } };
        // Paging through a large fixture asks for the same sorted result again and again.
        const source = db.tables[table] ?? [];
        const key = JSON.stringify([table, query.filters, query.orders]);
        let hit = cache.get(key);
        if (!hit || hit.source !== source || hit.size !== source.length)
          cache.set(key, (hit = { source, size: source.length, rows: select(source, query) }));
        const rows = hit.rows;
        const count = rows.length;
        const end = Math.min(query.to === null ? Infinity : query.to + 1, query.from + 1000);
        const data = rows.slice(query.from, end).map((row) =>
          query.columns ? Object.fromEntries(query.columns.map((c) => [c, row[c] ?? null])) : { ...row },
        );
        return { data: head ? null : single ? (data[0] ?? null) : data, error: null, count: counting ? count : null };
      } finally {
        db.inFlight -= 1;
      }
    }

    const api = {
      select(columns = "*", options?: { count?: string; head?: boolean }) {
        query.columns = columns.trim() === "*" ? null : columns.split(",").map((c) => c.trim());
        head = Boolean(options?.head);
        counting = Boolean(options?.count);
        return api;
      },
      order(field: string, options?: { ascending?: boolean }) {
        query.orders.push([field, options?.ascending !== false]);
        return api;
      },
      range(from: number, to: number) {
        query.from = from;
        query.to = to;
        return api;
      },
      limit(n: number) {
        query.to = query.from + n - 1;
        return api;
      },
      maybeSingle() {
        single = true;
        return api;
      },
      not() {
        return api;
      },
      ilike() {
        return api;
      },
      or() {
        return api;
      },
      insert(row: FakeRow) {
        (db.tables[table] ??= []).push(row);
        return Promise.resolve({ data: null, error: null });
      },
      upsert(row: unknown) {
        db.upserts.push({ table, row });
        return Promise.resolve({ data: null, error: null });
      },
      then<T>(resolve: (value: Awaited<ReturnType<typeof run>>) => T, reject?: (reason: unknown) => T) {
        return run().then(resolve, reject);
      },
    } as Record<string, any>;
    for (const op of ["eq", "neq", "is", "in", "gt", "gte", "lt", "lte", "like"])
      api[op] = (field: string, want: unknown) => {
        query.filters.push([op, field, want]);
        return api;
      };
    return api;
  }
  return db;
}
