// @vitest-environment node
// R5 mature engaged-reader alerts: maturation, burst/automation suppression,
// idempotency, retries, dead-letter, ambiguous sends, rate cap. Mock sinks only.
import { describe, expect, it } from "vitest";
import type { SessionEventRow } from "@/lib/human-sessions";
import { DEFAULT_SETTINGS, MAX_ATTEMPTS, LEASE_MS, type Settings } from "./core";
import {
  MATURE_AFTER_MS,
  MISSING_EVIDENCE_GIVE_UP_MS,
  RATE_CAP_PER_HOUR,
  RATE_WINDOW_MS,
  READ_FAILURE_GIVE_UP_MS,
  STALE_AFTER_MS,
  MemoryCandidates,
  MemoryOutbox2,
  MockPushover,
  classifyPushoverResponse,
  decide,
  dispatchMature,
  engagedSenders,
  matureBatch,
  type QueueRow,
} from "./mature";
import { classifySessions } from "@/lib/human-sessions";

const T0 = Date.parse("2026-12-28T17:00:00.000Z"); // 12:00 PM ET
const iso = (ms: number) => new Date(ms).toISOString();
const live: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  dryRun: false,
  categories: { ...DEFAULT_SETTINGS.categories, engaged_reader: true, campaign_engaged: true },
};

let n = 0;
const ev = (
  sid: string,
  at: number,
  extra: Partial<SessionEventRow> & Record<string, unknown> = {},
): SessionEventRow => ({
  event_name: "heartbeat",
  occurred_at: iso(at),
  path: "/",
  visitor_id: `v-${sid}`,
  session_id: sid,
  device_type: "mobile",
  source_group: "Direct",
  referrer_host: null,
  user_agent: "Mozilla/5.0",
  is_internal: false,
  as_organization: "Example Broadband",
  city: "Passaic",
  region: "New Jersey",
  country: "US",
  metadata: {},
  ...extra,
});
const uuid = (i: number) => `12345678-1234-4234-8234-${String(i + n++ * 1000).padStart(12, "0")}`;
const burst = (sid: string, count: number, span: number, place: Record<string, unknown>) =>
  Array.from({ length: count }, (_, i) =>
    ev(sid, T0 + Math.floor((i * span) / (count - 1)), {
      event_name: "publication_click",
      metadata: { action: "open_pdf", action_id: uuid(i) },
      ...place,
    }),
  );
const reader = (sid: string, place: Record<string, unknown> = {}) => [
  ev(sid, T0 - 20_000, { event_name: "page_view", ...place }),
  ev(sid, T0 - 15_000, { event_name: "human_signal", ...place }),
  ev(sid, T0, {
    event_name: "publication_click",
    metadata: { action: "open_pdf", action_id: uuid(0) },
    ...place,
  }),
  ev(sid, T0 + 30_000, { event_name: "heartbeat", ...place }),
];
const q = (sid: string, at = T0, extra: Partial<QueueRow> = {}): QueueRow => ({
  session_id: sid,
  trigger_event_name: "publication_click",
  is_internal: false,
  publication_title: "Shemos",
  city: "Passaic",
  region: "New Jersey",
  country: "US",
  device_type: "mobile",
  occurred_at: iso(at),
  created_at: iso(at),
  ...extra,
});
const loader = (events: SessionEventRow[]) => async (sids: string[]) =>
  events.filter((e) => sids.includes(e.session_id ?? ""));
const beijing = { city: "Beijing", region: "Beijing", country: "CN" };
const shanghai = { city: "Shanghai", region: "Shanghai", country: "CN" };
const miami = { city: "Miami", region: "Florida", country: "US" };
const israel = { city: null, region: null, country: "IL" };

describe("maturation", () => {
  it("decides nothing before the window and decides once after it", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("reader")]);
    expect(
      await matureBatch(c, o, loader(reader("reader")), T0 + MATURE_AFTER_MS - 1),
    ).toMatchObject({ queued: 0, waiting: 0 });
    expect(o.rows.size).toBe(0);
    expect(await matureBatch(c, o, loader(reader("reader")), T0 + MATURE_AFTER_MS)).toMatchObject({
      queued: 1,
    });
    expect(
      await matureBatch(c, o, loader(reader("reader")), T0 + MATURE_AFTER_MS + 60_000),
    ).toMatchObject({ queued: 0 });
    expect(o.rows.size).toBe(1);
  });

  it("the Beijing and Shanghai bursts look human at the first click but are suppressed once mature", async () => {
    const b = burst("beijing", 25, 1773, beijing),
      s = burst("shanghai", 48, 2103, shanghai);
    // At the trigger (what the live direct webhook sees): only the first click exists.
    const early = classifySessions([b[0]!, s[0]!]).confidence;
    expect(early.get("beijing")).toBe("likely_human");
    expect(early.get("shanghai")).toBe("likely_human");
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("beijing", T0, beijing), q("shanghai", T0, shanghai)]);
    expect(await matureBatch(c, o, loader([...b, ...s]), T0 + MATURE_AFTER_MS)).toMatchObject({
      queued: 0,
      suppressed: 2,
    });
    expect(c.rows.get("beijing")).toMatchObject({ state: "suppressed", reason: "uncertain" });
    expect(c.rows.get("shanghai")).toMatchObject({ state: "suppressed", reason: "uncertain" });
  });

  it("waits past the measured ingestion lag: a burst whose clicks arrive late is still caught", async () => {
    // December 2026 read-only: event arrival lag p99 12 s, p99.9 62 s.
    expect(MATURE_AFTER_MS).toBeGreaterThanOrEqual(62_000 + 15_000);
    const s = burst("shanghai", 48, 2103, shanghai);
    const arrival = (e: SessionEventRow, i: number) =>
      Date.parse(e.occurred_at) + (i === 0 ? 0 : 62_000);
    const visible = (now: number) => async (sids: string[]) =>
      s.filter((e, i) => sids.includes(e.session_id ?? "") && arrival(e, i) <= now);
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("shanghai", T0, shanghai)]);
    // Every check the engine makes uses only what had arrived by then.
    for (let t = T0; t <= T0 + 5 * 60_000; t += 1_000) await matureBatch(c, o, visible(t), t);
    expect(o.rows.size).toBe(0);
    expect(c.rows.get("shanghai")).toMatchObject({ state: "suppressed", reason: "uncertain" });
  });

  it("is country-neutral: the same burst from the US or Israel is suppressed; readers in Beijing, Shanghai, Miami, Israel alert", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    const events = [
      ...burst("us-burst", 25, 1773, {}),
      ...burst("il-burst", 48, 2103, israel),
      ...reader("r-bj", beijing),
      ...reader("r-sh", shanghai),
      ...reader("r-mia", miami),
      ...reader("r-il", israel),
    ];
    c.ingest(["us-burst", "il-burst", "r-bj", "r-sh", "r-mia", "r-il"].map((sid) => q(sid)));
    expect(await matureBatch(c, o, loader(events), T0 + MATURE_AFTER_MS)).toMatchObject({
      queued: 4,
      suppressed: 2,
    });
    expect([...o.rows.values()].map((r) => r.event_key).sort()).toEqual([
      "engaged_reader:r-bj",
      "engaged_reader:r-il",
      "engaged_reader:r-mia",
      "engaged_reader:r-sh",
    ]);
  });

  it("suppresses team tests, the email scanner and the owner-excluded network", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    const events = [
      ...reader("qa", { as_organization: "Lovable Sandbox" }),
      ...reader("scanner", {
        referrer_host: "r.email1.shopfeed.com",
        as_organization: "Microsoft Corporation",
      }).filter((e) => e.event_name !== "human_signal"),
      ...reader("desmoines", {
        city: "Des Moines",
        region: "Iowa",
        country: "US",
        as_organization: "Microsoft Corporation",
      }),
    ];
    c.ingest([q("qa"), q("scanner"), q("desmoines")]);
    expect(await matureBatch(c, o, loader(events), T0 + MATURE_AFTER_MS)).toMatchObject({
      queued: 0,
      suppressed: 3,
    });
    expect(c.rows.get("qa")!.reason).toBe("internal_test");
    expect(c.rows.get("scanner")!.reason).toBe("uncertain");
    expect(c.rows.get("desmoines")!.reason).toBe("suspected_automation");
  });

  it("missing evidence fails closed: retried, then recorded as unresolved, never alerted", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("ghost")]);
    expect(await matureBatch(c, o, loader([]), T0 + MATURE_AFTER_MS)).toMatchObject({ waiting: 1 });
    let t = T0 + MATURE_AFTER_MS;
    while (c.rows.get("ghost")!.state === "waiting" && t < T0 + 2 * MISSING_EVIDENCE_GIVE_UP_MS) {
      t = c.rows.get("ghost")!.nextCheckAt;
      await matureBatch(c, o, loader([]), t);
    }
    expect(c.rows.get("ghost")).toMatchObject({ state: "unresolved", reason: "missing_evidence" });
    expect(o.rows.size).toBe(0);
  });

  it("late evidence that arrives during the retry is used", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("late")]);
    await matureBatch(c, o, loader([]), T0 + MATURE_AFTER_MS);
    await matureBatch(c, o, loader(reader("late")), c.rows.get("late")!.nextCheckAt);
    expect(c.rows.get("late")!.state).toBe("queued");
  });

  it("an evidence read failure decides nothing for the whole batch, retries with backoff, gives up after 24 h", async () => {
    const c = new MemoryCandidates(),
      o = new MemoryOutbox2();
    c.ingest([q("a"), q("b")]);
    const fail = async () => {
      throw new Error("statement timeout");
    };
    expect(await matureBatch(c, o, fail, T0 + MATURE_AFTER_MS)).toMatchObject({
      waiting: 2,
      queued: 0,
    });
    const first = c.rows.get("a")!.nextCheckAt - (T0 + MATURE_AFTER_MS);
    await matureBatch(c, o, fail, c.rows.get("a")!.nextCheckAt);
    const second = c.rows.get("a")!.nextCheckAt - (T0 + MATURE_AFTER_MS + first);
    expect(second).toBeGreaterThan(first);
    await matureBatch(c, o, fail, T0 + READ_FAILURE_GIVE_UP_MS);
    expect(c.rows.get("a")).toMatchObject({ state: "unresolved", reason: "evidence_unreadable" });
    expect(o.rows.size).toBe(0);
  });

  it("a reader first decided more than 6 hours late is recorded, not sent", () => {
    const c = new MemoryCandidates();
    c.ingest([q("old")]);
    const d = decide(
      c.rows.get("old")!,
      reader("old"),
      "high_confidence_human",
      T0 + STALE_AFTER_MS + 1,
    );
    expect(d).toEqual({ action: "suppress", reason: "stale" });
  });
});

describe("idempotency", () => {
  it("re-ingesting and re-running never creates a second alert; campaign variant replaces the generic one", async () => {
    const o = new MemoryOutbox2();
    const events = [
      ...reader("r1"),
      ...reader("shul", {}).map((e) =>
        e.event_name === "page_view" ? { ...e, utm_source: "shul", utm_medium: "poster" } : e,
      ),
    ];
    for (let run = 0; run < 3; run++) {
      const c = new MemoryCandidates(); // a crash that lost every candidate
      c.ingest([q("r1"), q("shul")]);
      c.ingest([q("r1"), q("shul")]);
      await matureBatch(c, o, loader(events), T0 + MATURE_AFTER_MS + run);
    }
    expect([...o.rows.values()].map((r) => r.event_key).sort()).toEqual([
      "campaign_engaged:shul_poster:shul",
      "engaged_reader:r1",
    ]);
  });

  it("rows with the same created_at are never skipped across pages", () => {
    const c = new MemoryCandidates();
    c.ingest([q("a", T0), q("b", T0)].slice(0, 1));
    c.ingest([q("a", T0), q("b", T0), q("c", T0 + 1)]);
    expect([...c.rows.keys()].sort()).toEqual(["a", "b", "c"]);
  });

  it("two dispatchers running at once send each alert once", async () => {
    const o = new MemoryOutbox2(),
      sink = new MockPushover();
    for (let i = 0; i < 10; i++) o.enqueue(`engaged_reader:s${i}`, "engaged_reader", "t", "m", T0);
    await Promise.all([
      dispatchMature(o, live, sink.send, () => T0, 6),
      dispatchMature(o, live, sink.send, () => T0, 6),
    ]);
    expect(sink.calls).toHaveLength(10);
    expect([...o.rows.values()].every((r) => r.status === "sent")).toBe(true);
  });
});

describe("delivery, retries and dead-letter", () => {
  const one = () => {
    const o = new MemoryOutbox2();
    o.enqueue("engaged_reader:x", "engaged_reader", "t", "m", T0);
    return { o, r: () => [...o.rows.values()][0]! };
  };

  it("a provider 503 retries with growing backoff and is sent once when it recovers", async () => {
    const { o, r } = one();
    const sink = new MockPushover([
      { kind: "retryable", error: "http_503" },
      { kind: "retryable", error: "http_503" },
    ]);
    await dispatchMature(o, live, sink.send, () => T0);
    const gap1 = r().next_attempt_at - T0;
    expect(r()).toMatchObject({ status: "failed", attempts: 1 });
    await dispatchMature(o, live, sink.send, () => T0 + gap1 - 1); // not yet due
    expect(sink.calls).toHaveLength(1);
    await dispatchMature(o, live, sink.send, () => T0 + gap1);
    expect(r().next_attempt_at - (T0 + gap1)).toBeGreaterThan(gap1);
    await dispatchMature(o, live, sink.send, () => r().next_attempt_at);
    expect(r()).toMatchObject({ status: "sent", attempts: 3, provider_request_id: "mock-3" });
    await dispatchMature(o, live, sink.send, () => T0 + 10 * RATE_WINDOW_MS);
    expect(sink.calls).toHaveLength(3);
  });

  it(`after ${MAX_ATTEMPTS} retryable failures the alert is dead-lettered`, async () => {
    const { o, r } = one();
    const sink = new MockPushover(
      Array.from({ length: 9 }, () => ({ kind: "retryable" as const, error: "http_500" })),
    );
    for (let i = 0; i < 9; i++)
      await dispatchMature(o, live, sink.send, () => Math.max(T0, r().next_attempt_at));
    expect(r()).toMatchObject({ status: "dead", attempts: MAX_ATTEMPTS });
    expect(sink.calls).toHaveLength(MAX_ATTEMPTS);
  });

  it("a permanent rejection is dead-lettered at once", async () => {
    const { o, r } = one();
    await dispatchMature(
      o,
      live,
      new MockPushover([{ kind: "rejected", error: "http_400" }]).send,
      () => T0,
    );
    expect(r()).toMatchObject({ status: "dead", last_error: "http_400" });
  });

  it("a timeout after the request left is 'unknown' and is never resent", async () => {
    const { o, r } = one();
    const sink = new MockPushover([{ kind: "ambiguous", error: "timeout" }]);
    await dispatchMature(o, live, sink.send, () => T0);
    await dispatchMature(o, live, sink.send, () => T0 + 10 * RATE_WINDOW_MS);
    expect(r().status).toBe("unknown");
    expect(sink.calls).toHaveLength(1);
  });

  it("a crash after the provider call (lease expires) does not resend", async () => {
    const { o, r } = one();
    const sink = new MockPushover();
    const [row] = o.claim(1, T0);
    o.markAttempt(row!.id, T0);
    await sink.send(row!.title, row!.message); // crash: no finish
    await dispatchMature(o, live, sink.send, () => T0 + LEASE_MS + 1);
    expect(r().status).toBe("unknown");
    expect(sink.calls).toHaveLength(1);
  });

  it("a crash before the provider call is retried and sent once", async () => {
    const { o, r } = one();
    const sink = new MockPushover();
    o.claim(1, T0); // crash before markAttempt
    await dispatchMature(o, live, sink.send, () => T0 + LEASE_MS + 1);
    expect(r().status).toBe("sent");
    expect(sink.calls).toHaveLength(1);
  });

  it("a lease that expires at the attempt limit is dead-lettered, not stuck in sending", () => {
    const { o, r } = one();
    r().attempts = MAX_ATTEMPTS - 1;
    o.claim(1, T0);
    o.claim(1, T0 + LEASE_MS + 1);
    expect(r().status).toBe("dead");
  });

  it("classifies Pushover responses", () => {
    expect(classifyPushoverResponse(200, { status: 1, request: "abc" })).toEqual({
      kind: "accepted",
      requestId: "abc",
    });
    expect(classifyPushoverResponse(200, {}).kind).toBe("ambiguous");
    expect(classifyPushoverResponse(429, {}).kind).toBe("retryable");
    expect(classifyPushoverResponse(502, {}).kind).toBe("retryable");
    expect(classifyPushoverResponse(400, { status: 0 }).kind).toBe("rejected");
  });
});

describe("rate cap, quiet hours, defaults", () => {
  it(`sends at most ${RATE_CAP_PER_HOUR} per hour per category, holds the rest and sends them later`, async () => {
    const o = new MemoryOutbox2(),
      sink = new MockPushover();
    for (let i = 0; i < RATE_CAP_PER_HOUR + 5; i++)
      o.enqueue(`engaged_reader:s${i}`, "engaged_reader", "t", "m", T0);
    const t1 = await dispatchMature(o, live, sink.send, () => T0, 50);
    expect(t1).toMatchObject({ sent: RATE_CAP_PER_HOUR, held: 5 });
    await dispatchMature(o, live, sink.send, () => T0 + RATE_WINDOW_MS / 2, 50);
    expect(sink.calls).toHaveLength(RATE_CAP_PER_HOUR);
    await dispatchMature(o, live, sink.send, () => T0 + RATE_WINDOW_MS + 2, 50);
    expect(sink.calls).toHaveLength(RATE_CAP_PER_HOUR + 5);
    expect([...o.rows.values()].every((r) => r.status === "sent" && r.attempts === 1)).toBe(true);
  });

  it("defaults never call the provider; quiet hours hold without burning an attempt", async () => {
    const o = new MemoryOutbox2(),
      sink = new MockPushover();
    o.enqueue("engaged_reader:a", "engaged_reader", "t", "m", T0);
    await dispatchMature(o, DEFAULT_SETTINGS, sink.send, () => T0);
    expect([...o.rows.values()][0]!.status).toBe("skipped");
    const o2 = new MemoryOutbox2();
    o2.enqueue("engaged_reader:a", "engaged_reader", "t", "m", T0);
    await dispatchMature(o2, { ...live, quietStart: 11, quietEnd: 13 }, sink.send, () => T0);
    expect([...o2.rows.values()][0]).toMatchObject({ status: "pending", attempts: 0 });
    expect(sink.calls).toHaveLength(0);
  });

  it("engaged alerts have exactly one live sender", () => {
    expect(engagedSenders({ directWebhookEnabled: true, matureOutboxLive: false }).ok).toBe(true);
    expect(engagedSenders({ directWebhookEnabled: false, matureOutboxLive: true }).ok).toBe(true);
    expect(engagedSenders({ directWebhookEnabled: true, matureOutboxLive: true }).ok).toBe(false);
    expect(engagedSenders({ directWebhookEnabled: false, matureOutboxLive: false }).ok).toBe(false);
  });
});
