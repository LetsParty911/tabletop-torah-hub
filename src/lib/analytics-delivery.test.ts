// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Delivery = typeof import("./analytics-delivery");

const sent: Array<Array<Record<string, unknown>>> = [];
let answer: () => Promise<Response>;

const event = (id: string, name = "session_start") => ({
  event_id: id,
  event_name: name,
  utm_source: "antwerp_bulletin",
  utm_medium: "whatsapp",
  utm_campaign: "antwerp_launch_5787",
});
const status =
  (code: number, headers: Record<string, string> = {}) =>
  () =>
    Promise.resolve(new Response(null, { status: code, headers }));
const outbox = () =>
  JSON.parse(localStorage.getItem("tftt:fp-outbox") ?? "[]") as Array<{
    event: Record<string, unknown>;
  }>;
const ids = () => sent.map((batch) => batch.map((e) => e["event_id"]));

/** A fresh module is what a new page load looks like. */
async function newPage(): Promise<Delivery> {
  vi.resetModules();
  return import("./analytics-delivery");
}

// Each "page load" adds its own listeners; a real page load would discard them.
const listeners: Array<[string, EventListenerOrEventListenerObject]> = [];
const realAdd = window.addEventListener.bind(window);

beforeEach(() => {
  vi.spyOn(window, "addEventListener").mockImplementation((type, listener) => {
    listeners.push([type, listener]);
    realAdd(type, listener);
  });
  vi.useFakeTimers();
  localStorage.clear();
  sent.length = 0;
  answer = status(204);
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).events);
      return answer();
    }),
  );
});
afterEach(() => {
  listeners.splice(0).forEach(([type, listener]) => window.removeEventListener(type, listener));
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("event delivery", () => {
  it("forgets an event once the server has confirmed it", async () => {
    const d = await newPage();
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ids()).toEqual([["a"]]);
    expect(outbox()).toEqual([]);
  });

  it("retries a failed save with the same event id and campaign, then stops", async () => {
    const d = await newPage();
    answer = status(503, { "Retry-After": "5" });
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(4_900);
    expect(sent).toHaveLength(1);
    answer = status(204);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(sent).toHaveLength(2);
    expect(outbox()).toEqual([]);
  });

  it("gives up for the page after three retries and keeps the event", async () => {
    const d = await newPage();
    answer = status(500);
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(sent).toHaveLength(4);
    expect(outbox().map((p) => p.event["event_id"])).toEqual(["a"]);
  });

  it("waits as long as a rate limit asks", async () => {
    const d = await newPage();
    answer = status(429, { "Retry-After": "60" });
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toHaveLength(2);
  });

  it("does not repeat an event the server refuses for good", async () => {
    const d = await newPage();
    answer = status(400);
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(sent).toHaveLength(1);
    expect(outbox()).toEqual([]);
  });

  it("sends an unconfirmed event again on the next page load, after the page has settled", async () => {
    const first = await newPage();
    answer = () => Promise.reject(new TypeError("offline"));
    first.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(100);
    vi.clearAllTimers(); // the page is gone
    sent.length = 0;
    answer = status(204);
    const second = await newPage();
    second.startDelivery();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(ids()).toEqual([["a"]]);
    expect(outbox()).toEqual([]);
  });

  it("sends what is waiting as soon as the connection returns, once", async () => {
    const d = await newPage();
    answer = () => Promise.reject(new TypeError("offline"));
    d.deliverEvents([event("click", "publication_click")]);
    await vi.advanceTimersByTimeAsync(100);
    answer = status(204);
    sent.length = 0;
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ids()).toEqual([["click"]]);
  });

  it("never retries or stores passive signals, and never stores typed text", async () => {
    const d = await newPage();
    answer = status(500);
    d.deliverEvents([event("h", "heartbeat"), event("s", "search")]);
    expect(outbox()).toEqual([]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ids()).toEqual([["h", "s"], ["s"], ["s"], ["s"]]);
  });

  it("limits what it keeps on the device", async () => {
    const d = await newPage();
    answer = () => new Promise<Response>(() => {});
    d.deliverEvents(Array.from({ length: 100 }, (_, i) => event("e" + i, "publication_click")));
    expect(outbox()).toHaveLength(40);
  });

  it("drops anything older than a day", async () => {
    localStorage.setItem(
      "tftt:fp-outbox",
      JSON.stringify([{ event: event("old"), tries: 1, at: Date.now() - 25 * 3_600_000 }]),
    );
    const d = await newPage();
    d.startDelivery();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(0);
  });

  it("still sends by beacon where a fetch cannot outlive the page", async () => {
    vi.stubGlobal("Request", class {});
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });
    const d = await newPage();
    d.deliverEvents([event("a")]);
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
    expect(outbox()).toHaveLength(1); // unconfirmed: the server will ignore the repeat
    Reflect.deleteProperty(navigator, "sendBeacon");
  });

  it("delivers even when the device blocks storage", async () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const d = await newPage();
    d.deliverEvents([event("a")]);
    await vi.advanceTimersByTimeAsync(100);
    expect(ids()).toEqual([["a"]]);
    spy.mockRestore();
  });
});
