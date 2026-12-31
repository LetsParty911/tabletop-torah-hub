// @vitest-environment node
// Combining alike events must never change what the newcomer card counts.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.client }));

import { classifySessions, type SessionEventRow } from "@/lib/human-sessions";
import { qualifyNewcomers, type NewcomerIdentity } from "@/lib/newcomer-qualification";
import {
  COMBINE_ON,
  eventCombiner,
  loadNewcomerData,
  NEVER_COMBINED,
  NEWCOMER_FUNCTION,
  readPayload,
} from "@/lib/newcomer-data.server";

type Row = SessionEventRow & { event_id: string };
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T16:30:00.000Z");
const WEEK = Date.parse("2026-12-24T23:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** A small seeded generator, so a failure can be repeated. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = [
  "page_view", "page_view", "heartbeat", "heartbeat", "heartbeat", "publication_impression",
  "publication_impression", "scroll_depth", "human_signal", "publication_click", "download",
  "download_served", "pdf_open", "filter_change", "recommendation_view", "my_table_open",
];

/** Visits that between them reach every rule, in the order the database returns them. */
function scenario(seed: number) {
  const r = random(seed);
  const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)]!;
  const rows: Row[] = [];
  let ids = 0;
  const id = () => `${Math.floor(r() * 1e9).toString(16).padStart(8, "0")}-${String(ids++).padStart(6, "0")}`;
  const uuid = () => `0000${Math.floor(r() * 0xffff).toString(16).padStart(4, "0")}-1111-4222-8333-444455556666`;
  const visitors = Array.from({ length: 6 + Math.floor(r() * 20) }, (_, i) => `v${i}`);
  const network = () =>
    pick([
      { as_organization: "Example Broadband", city: "Passaic", region: "New Jersey", country: "US" },
      { as_organization: "Example Broadband", city: "Antwerp", region: "Antwerp", country: "BE" },
      { as_organization: "Amazon.com, Inc.", city: "Ashburn", region: "Virginia", country: "US" },
      { as_organization: "Microsoft Corporation", city: "Des Moines", region: "Iowa", country: "US" },
      { as_organization: "Cloudflare, Inc.", city: "Newark", region: "New Jersey", country: "US" },
      { as_organization: null, city: null, region: null, country: null },
    ]);
  const profile = () => ({
    ...network(),
    device_type: pick(["mobile", "desktop", "desktop", null]),
    source_group: pick(["Direct", "Direct", "WhatsApp", "Email", null]),
    referrer_host: r() < 0.8 ? null : pick(["google.com", "shopfeed.example", "lovable.dev", "x.lovable.app"]),
    user_agent: r() < 0.05 ? "Mozilla/5.0 LovableApp/1" : "Mozilla/5.0",
    is_internal: r() < 0.04 ? true : r() < 0.5 ? false : null,
  });
  const add = (row: Omit<Row, "event_id">) => rows.push({ ...row, event_id: id() });

  const visits = 10 + Math.floor(r() * 40);
  for (let v = 0; v < visits; v += 1) {
    const session = r() < 0.02 ? "497fe6bd-d9d4-495c-a9a9-a0da36c012f0" : `s${seed}-${v}`;
    let who: string | null = r() < 0.05 ? null : pick(visitors);
    let p = profile();
    let at = WEEK - Math.floor(r() * 20) * DAY + Math.floor(r() * DAY);
    const kind = r();
    const size = kind < 0.1 ? 1 : 1 + Math.floor(r() * 30);
    for (let i = 0; i < size; i += 1) {
      at += pick([0, 1, 40, 900, 2_000, 9_000, 31_000]);
      // Details can change during a visit.
      if (r() < 0.08) p = profile();
      if (r() < 0.04) who = r() < 0.5 ? null : pick(visitors);
      const name = kind < 0.1 ? "page_view" : pick(NAMES);
      add({
        ...p, event_name: name, occurred_at: iso(at), visitor_id: who, session_id: session,
        path: pick(["/", "/", "/library", "/publication/1", null]),
        metadata: name === "publication_click"
          ? { action: pick(["open_pdf", "open_pdf", "details"]), action_id: uuid() }
          : { depth: 50 },
      });
    }
    if (r() < 0.08) {
      // A burst of Open PDF taps.
      for (let i = 0; i < 12; i += 1)
        add({
          ...p, event_name: "publication_click", occurred_at: iso(at + i * 50), visitor_id: who,
          session_id: `burst-${seed}-${v}`, path: "/", metadata: { action: "open_pdf", action_id: uuid() },
        });
    }
  }
  if (r() < 0.5) {
    // Many one-hit desktop visits in the same ten seconds, and a heartbeat flood.
    const at = WEEK - 3 * DAY;
    const bare = { device_type: "desktop", source_group: "Direct", referrer_host: null, user_agent: "x", is_internal: false,
      as_organization: "Example Broadband", city: "Passaic", region: "New Jersey", country: "US", metadata: null };
    for (let i = 0; i < 9; i += 1)
      add({ ...bare, event_name: "page_view", occurred_at: iso(at + i), visitor_id: `bot${i}`, session_id: `one-${seed}-${i}`, path: "/" });
    for (let i = 0; i < 12; i += 1)
      add({ ...bare, event_name: "heartbeat", occurred_at: iso(at + 20_000 + i * 1000), visitor_id: "beat", session_id: `beat-${seed}`, path: "/" });
  }
  // The known incident window of 18 September.
  add({ ...profile(), device_type: "desktop", source_group: "Direct", event_name: "page_view",
    occurred_at: "2026-09-18T00:45:00.000Z", visitor_id: "old", session_id: `incident-${seed}`, path: "/", metadata: null });

  rows.sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || (a.event_id < b.event_id ? -1 : 1));
  const cohorts: NewcomerIdentity[] = visitors.map((visitor_id) => {
    const back = Math.floor(r() * 3);
    return {
      visitor_id, first_seen_at: iso(WEEK - back * 7 * DAY + Math.floor(r() * DAY)),
      week_start_at: iso(WEEK - back * 7 * DAY), week_end_at: iso(WEEK - (back - 1) * 7 * DAY),
      first_source_group: "Direct", first_utm_source: null, first_device: "mobile", first_city: null, first_region: null,
    };
  });
  return { rows, cohorts };
}

/** Combines in uneven pieces and with a repeated page, as paged reads can arrive. */
function combine(rows: Row[]) {
  const combiner = eventCombiner();
  for (let i = 0; i < rows.length; i += 37) combiner.add(rows.slice(i, i + 37));
  combiner.add(rows.slice(0, 20));
  return combiner.rows();
}

describe("the newcomer list reaches back exactly 25 days", () => {
  it("includes a first visit on the edge and not one just before it", async () => {
    const since = NOW - 25 * DAY;
    const row = (visitor_id: string, firstSeen: number): FakeRow => ({
      visitor_id, first_seen_at: iso(firstSeen), week_start_at: iso(WEEK - 7 * DAY), week_end_at: iso(WEEK),
      first_source_group: "Direct", first_utm_source: null, first_device: "mobile", first_city: null, first_region: null,
    });
    state.client = fakeAnalyticsDb({
      analytics_events: [],
      analytics_newcomer_cohorts_v1: [row("on-the-edge", since), row("too-old", since - 1)],
    }).client;
    const data = await loadNewcomerData(iso(since), NOW);
    expect(data.shown.map((shown) => shown.visitor_id)).toEqual(["on-the-edge"]);
  });
});

describe("combining alike events", () => {
  it("leaves every visit's judgement and every newcomer's counts unchanged", () => {
    const reached = new Set<string>();
    let before = 0;
    let after = 0;
    let bursts = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const { rows, cohorts } = scenario(seed);
      const combined = combine(rows);
      const raw = classifySessions(rows);
      const small = classifySessions(combined);
      expect(small.sessions, `seed ${seed}`).toEqual(raw.sessions);
      expect(small.confidence, `seed ${seed}`).toEqual(raw.confidence);
      expect(small.internalOrigins).toEqual(raw.internalOrigins);
      expect(small.ruleFlagged).toEqual(raw.ruleFlagged);
      expect(qualifyNewcomers(cohorts, combined), `seed ${seed}`).toEqual(qualifyNewcomers(cohorts, rows));
      for (const label of raw.confidence.values()) reached.add(label);
      bursts += raw.openPdfBursts.size;
      before += rows.length;
      after += combined.length;
    }
    // The fixtures must actually exercise the rules, and combining must happen.
    expect(reached.size).toBeGreaterThanOrEqual(5);
    expect(bursts).toBeGreaterThan(0);
    expect(after).toBeLessThan(before * 0.9);
    // 400 visits judged twice: well past the 5 s default on a busy runner.
  }, 30_000);

  it("never needs the metadata or each time of an event it combines", () => {
    const combinable = NAMES.filter((name) => !(NEVER_COMBINED as readonly string[]).includes(name));
    const rows = combinable.map((name, i) => {
      const row = { event_name: name, occurred_at: iso(NOW + i), visitor_id: "v", session_id: "s", path: "/" };
      return Object.defineProperty(row, "metadata", {
        get: () => {
          throw new Error(`a rule reads metadata of ${name}: add it to NEVER_COMBINED and the database function`);
        },
      }) as SessionEventRow;
    });
    expect(() => classifySessions(rows)).not.toThrow();
  });
});

/**
 * What the database function sends, mirrored here: the newcomers' visits, and
 * every visit that began in the same ten seconds as one of them.
 */
function neededRows(rows: SessionEventRow[], shown: NewcomerIdentity[]) {
  const newcomers = new Set(shown.map((s) => s.visitor_id));
  const began = new Map<string, number>();
  const theirs = new Set<string>();
  for (const row of rows) {
    const visit = row.session_id!.trim();
    began.set(visit, Math.min(Date.parse(row.occurred_at), began.get(visit) ?? Infinity));
    if (newcomers.has(row.visitor_id?.trim() ?? "")) theirs.add(visit);
  }
  const slot = (visit: string) => Math.floor(began.get(visit)! / 10_000);
  const slots = new Set([...theirs].map(slot));
  return { rows: rows.filter((row) => slots.has(slot(row.session_id!.trim()))), theirs };
}

describe("sending only the visits that matter to newcomers", () => {
  it("judges their visits and counts them exactly as from all visits", () => {
    let left = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const { rows, cohorts } = scenario(seed);
      // Only some visitors are new, so many visits have no newcomer in them.
      const shown = cohorts.filter((_, i) => i % 4 === 0);
      const sent = neededRows(rows, shown);
      const all = classifySessions(rows).confidence;
      const some = classifySessions(sent.rows).confidence;
      for (const visit of sent.theirs) expect(some.get(visit), `seed ${seed} ${visit}`).toBe(all.get(visit));
      expect(qualifyNewcomers(shown, sent.rows), `seed ${seed}`).toEqual(qualifyNewcomers(shown, rows));
      left += rows.length - sent.rows.length;
    }
    expect(left).toBeGreaterThan(0);
  });

  it("keeps the other visits of the same ten seconds, which one rule compares", () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      event_name: "page_view", occurred_at: iso(NOW - (NOW % 10_000) + i), path: "/", visitor_id: `v${i}`,
      session_id: `s${i}`, device_type: "desktop", source_group: "Direct",
    })) as SessionEventRow[];
    const newcomer = [{ visitor_id: "v0" }] as NewcomerIdentity[];
    expect(classifySessions(neededRows(rows, newcomer).rows).confidence.get("s0")).toBe("suspected_automation");
    // Its own visit alone would be judged differently.
    expect(classifySessions(rows.slice(0, 1)).confidence.get("s0")).toBe("uncertain");
  });
});

describe("the database function", () => {
  const sql = readFileSync("docs/analytics-classification/2026-12-31-newcomer-card-network-evidence.sql", "utf8");
  const listed = (key: string) =>
    [...sql.match(new RegExp(`'${key}', jsonb_build_array\\(([^)]*)\\)`))![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);

  it("carries every column the rules read", () => {
    expect([...listed("profileColumns"), ...listed("rowColumns")].sort()).toEqual([...COMBINE_ON].sort());
  });

  it("keeps the same events uncombined as the app", () => {
    const lists = [...sql.matchAll(/coalesce\(event_name, ''\) (?:NOT )?IN \(([^)]*)\)/g)];
    expect(lists).toHaveLength(2);
    for (const list of lists) expect([...list[1]!.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual([...NEVER_COMBINED]);
  });

  it("keeps the newcomers' visits and those that began in the same ten seconds", () => {
    expect(sql).toContain("floor(extract(epoch FROM min(occurred_at)) / 10) AS slot");
    expect(sql).toContain("WHERE slot IN (SELECT slot FROM visits WHERE has_newcomer)");
    expect(sql.match(/^ {4}FROM relevant$/gm)).toHaveLength(2);
  });

  it("is measured by the EXPLAIN file exactly as written", () => {
    const body = sql.split("AS $function$\n")[1]!.split("\n$function$;")[0]!;
    const statements = body.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
    const explain = readFileSync("docs/analytics-classification/2026-12-31-newcomer-card-network-evidence.explain.sql", "utf8");
    expect(explain).toContain(`AS\n${statements.replaceAll("p_since", () => "$1")};`);
    expect(explain).toContain("SET LOCAL transaction_read_only = on;");
  });

  it("is callable only by the server, and can be removed", () => {
    expect(sql).toContain(`FUNCTION public.${NEWCOMER_FUNCTION}(`);
    expect(sql).toContain("FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("SECURITY INVOKER");
    const undo = readFileSync("docs/analytics-classification/2026-12-28-newcomer-card-data.rollback.sql", "utf8");
    expect(undo).toContain(`DROP FUNCTION IF EXISTS public.${NEWCOMER_FUNCTION}(timestamptz)`);
  });
});

const identity = (visitor: string, firstSeen = WEEK + 3_600_000): FakeRow => ({
  visitor_id: visitor, first_seen_at: iso(firstSeen), week_start_at: iso(WEEK), week_end_at: iso(WEEK + 7 * DAY),
  first_source_group: "Direct", first_utm_source: null, first_device: "mobile", first_city: null, first_region: null,
});
const event = (n: number, extra: Record<string, unknown> = {}): FakeRow => ({
  event_id: `e${n}`, event_name: "heartbeat", occurred_at: iso(WEEK + 3_700_000 + n * 1000), path: "/", visitor_id: "a",
  session_id: "visit", device_type: "mobile", source_group: "Direct", referrer_host: null, user_agent: "Mozilla/5.0",
  is_internal: false, as_organization: "Example Broadband", city: "Passaic", region: "New Jersey", country: "US",
  metadata: {}, ...extra,
});
const payload = () => ({
  version: 1,
  identities: [identity("a")],
  profileColumns: ["device_type", "source_group", "referrer_host", "user_agent", "is_internal", "as_organization", "city", "region", "country", "ip_address", "asn"],
  profiles: [["mobile", "Direct", null, "Mozilla/5.0", false, "Example Broadband", "Passaic", "New Jersey", "US", null, null]],
  rowColumns: ["event_name", "path", "visitor_id", "session_id"],
  rows: [[0, "human_signal", "/", "a", "visit", NOW - 5000, NOW - 1000, 3, null]],
});

describe("loading the card's data", () => {
  let db: ReturnType<typeof fakeAnalyticsDb>;
  const since = iso(NOW - 25 * DAY);
  beforeEach(() => {
    db = fakeAnalyticsDb({ analytics_newcomer_cohorts_v1: [identity("a")], analytics_events: [event(1), event(2), event(3)] });
    state.client = db.client;
  });

  it("uses the database function in one request when it is installed", async () => {
    db.rpc = () => ({ data: payload(), error: null });
    const data = await loadNewcomerData(since, NOW);
    expect(db.queries).toHaveLength(0);
    expect(db.rpcCalls).toEqual([{ name: NEWCOMER_FUNCTION, args: { p_since: since } }]);
    expect(data.weekKeys).toEqual([iso(WEEK)]);
    expect(data.events).toEqual([
      {
        device_type: "mobile", source_group: "Direct", referrer_host: null, user_agent: "Mozilla/5.0", is_internal: false,
        as_organization: "Example Broadband", city: "Passaic", region: "New Jersey", country: "US", ip_address: null, asn: null,
        event_name: "human_signal", path: "/", visitor_id: "a", session_id: "visit",
        occurred_at: iso(NOW - 5000), last_occurred_at: iso(NOW - 1000), event_count: 3, metadata: null,
      },
    ]);
  });

  it("reads in pages when there is no function, combining as it goes", async () => {
    const data = await loadNewcomerData(since, NOW);
    expect(db.rpcCalls).toHaveLength(1);
    expect(data.shown.map((row) => row.visitor_id)).toEqual(["a"]);
    expect(data.events).toHaveLength(1);
    expect(data.events[0]).toMatchObject({ event_count: 3, occurred_at: iso(WEEK + 3_701_000), last_occurred_at: iso(WEEK + 3_703_000) });
  });

  it.each([
    ["an older version", { version: 2 }],
    ["a missing column", { profileColumns: ["device_type"] }],
  ])("ignores a function answering with %s", async (_, change) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    db.rpc = () => ({ data: { ...payload(), ...change }, error: null });
    const data = await loadNewcomerData(since, NOW);
    expect(data.events[0]!.event_count).toBe(3);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("shows any other function error instead of quietly reading another way", async () => {
    db.rpc = () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
    await expect(loadNewcomerData(since, NOW)).rejects.toThrow("statement timeout");
    expect(db.queries).toHaveLength(0);
  });

  it("rejects an answer it cannot read", () => {
    expect(readPayload({ ...payload(), version: 0 })).toBeNull();
    expect(readPayload(payload())).not.toBeNull();
  });
});

it("retains address and ASN changes through newcomer compaction", () => {
  const base = { session_id: "rot", visitor_id: "v", device_type: "desktop", source_group: "Direct", asn: 132203 };
  const rows: Row[] = [
    {...base, event_id: "1", event_name: "session_start", occurred_at: iso(NOW), ip_address: "192.0.2.1"},
    {...base, event_id: "2", event_name: "page_view", occurred_at: iso(NOW+10), ip_address: "192.0.2.2"},
    {...base, event_id: "3", event_name: "human_signal", occurred_at: iso(NOW+215), ip_address: "192.0.2.2"},
    {...base, event_id: "4", event_name: "human_signal", occurred_at: iso(NOW+216), ip_address: "192.0.2.1"},
  ];
  expect(classifySessions(combine(rows)).confidence.get("rot")).toBe("suspected_automation");
  expect(classifySessions(combine(rows)).sessions).toEqual(classifySessions(rows).sessions);
});
