// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAnalyticsDb, type FakeRow } from "@/tests/fake-analytics-db";

const state = vi.hoisted(() => ({ client: null as null | { from: (table: string) => unknown } }));
vi.mock("@/integrations/supabase/ext.server", () => ({ getSupabaseAdmin: () => state.client }));

import { ingestEngaged, statusSummary } from "./dispatch.server";

const START = Date.parse("2026-12-28T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
let n = 0;
const event = (session: string, at: number, extra: Record<string, unknown> = {}): FakeRow => ({
  event_id: `e${String(n++).padStart(6, "0")}`, event_name: "heartbeat", occurred_at: iso(at), path: "/",
  visitor_id: `v-${session}`, session_id: session, device_type: "mobile", source_group: "Direct", referrer_host: null,
  user_agent: "Mozilla/5.0", is_internal: false, as_organization: "Example Broadband", city: "Passaic",
  region: "New Jersey", country: "US", metadata: {}, utm_source: null, utm_medium: null, ...extra,
});
const queued = (session: string, at: number): FakeRow => ({
  session_id: session, visitor_id: `v-${session}`, trigger_event_name: "download", is_internal: false,
  is_new_visitor: true, path: "/", publication_title: "Issue", device_type: "mobile", city: "Passaic",
  region: "New Jersey", country: "US", occurred_at: iso(at), created_at: iso(at),
});

let db: ReturnType<typeof fakeAnalyticsDb>;
function use(events: FakeRow[], queue: FakeRow[]) {
  db = fakeAnalyticsDb({
    analytics_events: events, engaged_visitor_alert_queue: queue, notification_outbox: [],
    notification_schedule_state: [{ key: "engaged_ingest_cursor", value: iso(START - 1000) }],
  });
  state.client = db.client;
}
const alerts = () => db.tables.notification_outbox!.map((row) => row.event_key);
/** A long visit that fills the first request on its own. */
const long = Array.from({ length: 1_200 }, (_, i) => event("long", START + i));

describe("engaged-reader alerts", () => {
  beforeEach(() => (n = 0));

  it("judges every visit in the batch, however many events came before it", async () => {
    use(
      [
        ...long,
        event("long", START + 2000, { event_name: "download" }),
        event("builder", START + 3000, { event_name: "download", as_organization: "Lovable Sandbox" }),
      ],
      [queued("long", START + 2000), queued("builder", START + 3000)],
    );
    await expect(ingestEngaged()).resolves.toEqual({ scanned: 2, queued: 1, excluded: 1 });
    expect(alerts()).toHaveLength(1);
    expect(String(alerts()[0])).toContain("long");
  });

  it("queues nothing and keeps its place when the visit events cannot all be read", async () => {
    use(long, [queued("long", START + 2000)]);
    db.fail = (query) => (query.table === "analytics_events" && query.from === 1000 ? { message: "statement timeout" } : null);
    await expect(ingestEngaged()).rejects.toThrow();
    expect(alerts()).toHaveLength(0);
    expect(db.upserts).toEqual([]);
  });

  it("counts every alert in the weekly status, past 1000", async () => {
    use([], []);
    db.tables.notification_outbox = Array.from({ length: 1_500 }, (_, i) => ({
      id: i, category: "engaged_reader", status: "sent", created_at: new Date().toISOString(),
    }));
    db.tables.notification_delivery_log = [];
    const summary = await statusSummary();
    expect(summary.counts).toEqual({ engaged_reader: { sent: 1_500 } });
  });
});
