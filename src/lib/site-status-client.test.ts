// @vitest-environment jsdom
import { vi, beforeEach, describe, expect, it } from "vitest";
import { forgetSiteStatusForTests, knownSiteStatus, readSiteStatus, rememberSiteStatus, settleSiteStatus } from "./site-status-client";
import { __resetMaintenanceCacheForTests, readMaintenanceStatus } from "./maintenance.server";
import { CatalogueFailure, failureKind } from "./weekly-reliability";
import { serverFnFetch } from "./server-fn-fetch";
import { reloadsDataOnResume } from "./site-freshness";
import { forgetWeekForTests, readOverride, readWeek, recallWeek, rememberWeek, shabbosOf, WeeklyLoadError, withClientRetry } from "./weekly-client-recovery";

beforeEach(() => forgetSiteStatusForTests());

describe("site status kept across failed re-checks (issue #313)", () => {
  it("has no answer until the server gives one", () => {
    expect(knownSiteStatus()).toBeNull();
    rememberSiteStatus(undefined);
    rememberSiteStatus("false");
    expect(knownSiteStatus()).toBeNull();
  });

  it("keeps the latest real answer, open or closed", () => {
    rememberSiteStatus(false);
    expect(knownSiteStatus()).toBe(false);
    rememberSiteStatus(true);
    expect(knownSiteStatus()).toBe(true);
  });

  it("rejects responses that are not a status", () => {
    for (const bad of [undefined, null, "<html>sign in to Wi-Fi</html>", {}, { enabled: "no" }, new Response("x")]) {
      expect(() => readSiteStatus(bad)).toThrow(/Malformed/);
    }
    expect(readSiteStatus({ enabled: false })).toEqual({ enabled: false, verified: true });
  });
});

describe("malformed weekly list responses", () => {
  it("rejects anything that is not a list", () => {
    for (const bad of [undefined, null, "<html></html>", {}, { resources: null, isFallback: false }, { resources: [] }]) {
      expect(() => readWeek(bad)).toThrow(/malformed/);
    }
    const good = { resources: [], isFallback: false };
    expect(readWeek(good)).toBe(good);
  });

  it("retries a malformed response and accepts the good one that follows", async () => {
    const replies: unknown[] = ["<html></html>", { resources: [], isFallback: false }];
    await expect(withClientRetry(async () => readWeek(replies.shift()), { delays: [0], sleep: async () => {} }))
      .resolves.toEqual({ resources: [], isFallback: false });
  });
});

describe("data reload when the phone wakes", () => {
  it("runs on the homepage only", () => {
    expect(reloadsDataOnResume("/")).toBe(true);
    for (const path of ["/archive", "/publications", "/publication/x", "/parsha/vayechi", "/originals"]) {
      expect(reloadsDataOnResume(path)).toBe(false);
    }
  });
});

describe("a guessed maintenance answer", () => {
  beforeEach(() => __resetMaintenanceCacheForTests());
  const down = async () => { throw new Error("down"); };

  it("is marked unverified only when the server never read the setting", async () => {
    expect(await readMaintenanceStatus(down, 0)).toEqual({ enabled: true, verified: false });
    expect(await readMaintenanceStatus(async () => false, 0)).toEqual({ enabled: false, verified: true });
    expect(await readMaintenanceStatus(down, 60_000)).toEqual({ enabled: false, verified: true });
  });

  it("does not override what the tab already knows", () => {
    rememberSiteStatus(false);
    expect(settleSiteStatus({ enabled: true, verified: false })).toEqual({ enabled: false });
    expect(settleSiteStatus({ enabled: true, verified: true })).toEqual({ enabled: true });
    expect(knownSiteStatus()).toBe(true);
  });

  it("still closes a tab that has no answer", () => {
    expect(settleSiteStatus({ enabled: true, verified: false })).toEqual({ enabled: true });
    expect(knownSiteStatus()).toBeNull();
  });
});

describe("failure details that reach the browser", () => {
  it("keeps the server's failure kind after only the message survives", () => {
    for (const kind of ["quota", "authorization", "schema", "cooldown", "timeout", "transient"] as const) {
      expect(failureKind(new Error(new CatalogueFailure(kind).message))).toBe(kind);
    }
    expect(failureKind(new Error(new WeeklyLoadError("quota", 1).message))).toBe("quota");
  });
});

describe("the list kept for a failed reload", () => {
  const hour = 60 * 60 * 1000;
  const now = Date.parse("2026-12-27T17:00:00Z");
  const week = { parshaKey: "Vayechi", readingDate: "2027-01-02", renderedAt: 1 };
  beforeEach(() => forgetWeekForTests());

  it("survives a long sleep within the same week", () => {
    rememberWeek(week, now);
    expect(recallWeek("Vayechi", now + 30 * hour)).toBe(week);
    expect(recallWeek("Shemos", now + hour)).toBeNull();
  });

  it("is not offered for an unknown week once its Shabbos has passed", () => {
    rememberWeek(week, now);
    expect(recallWeek(null, now + hour)).toBe(week);
    expect(recallWeek(null, Date.parse("2027-01-03T17:00:00Z"))).toBeNull();
  });

  it("is not replaced by older data the router shows again", () => {
    const newer = { ...week, renderedAt: 2 };
    rememberWeek(week, now);
    rememberWeek(newer, now + 1);
    rememberWeek(week, now + 2);
    expect(recallWeek("Vayechi", now + 3)).toBe(newer);
  });

  it("rejects an override reply that says nothing", () => {
    for (const bad of [undefined, null, "<html></html>", {}]) expect(() => readOverride(bad)).toThrow(/malformed/);
    expect(readOverride({ override: null, isActive: false })).toEqual({ override: null, isActive: false });
  });
});

describe("a request that never answers", () => {
  it("is abandoned and retried", async () => {
    let calls = 0;
    const read = () => (++calls === 1 ? new Promise<string>(() => {}) : Promise.resolve("list"));
    await expect(withClientRetry(read, { delays: [0], timeoutMs: 5, sleep: async () => {} })).resolves.toBe("list");
    expect(calls).toBe(2);
  });

  it("is reported as a timeout when every attempt hangs", async () => {
    const read = () => new Promise<string>(() => {});
    await expect(withClientRetry(read, { delays: [0], timeoutMs: 5, sleep: async () => {} }))
      .rejects.toMatchObject({ failure: "timeout", attempts: 2 });
  });
});

describe("a lost request", () => {
  const never = () => new Promise<string>(() => {});

  it("is joined by a second one, and the first answer wins", async () => {
    let calls = 0;
    const read = () => (++calls === 1 ? never() : Promise.resolve("list"));
    await expect(withClientRetry(read, { delays: [], hedgeMs: 5, timeoutMs: 500 })).resolves.toBe("list");
    expect(calls).toBe(2);
  });

  it("never becomes more than two requests", async () => {
    let calls = 0;
    const read = () => { calls++; return never(); };
    await expect(withClientRetry(read, { delays: [], hedgeMs: 5, timeoutMs: 30 })).rejects.toMatchObject({ failure: "timeout" });
    expect(calls).toBe(2);
  });

  it("can still answer after the second one fails", async () => {
    let calls = 0;
    const read = () => (++calls === 1
      ? new Promise<string>((done) => setTimeout(() => done("late"), 40))
      : Promise.reject(new TypeError("Failed to fetch")));
    await expect(withClientRetry(read, { delays: [], hedgeMs: 5, timeoutMs: 500 })).resolves.toBe("late");
  });

  it("does not start a second request when the first answers in time", async () => {
    let calls = 0;
    await withClientRetry(async () => ++calls, { delays: [], hedgeMs: 20, timeoutMs: 500 });
    await new Promise((done) => setTimeout(done, 40));
    expect(calls).toBe(1);
  });
});

describe("a week saved without a calendar date", () => {
  const loaded = Date.parse("2026-12-30T17:00:00Z");
  beforeEach(() => forgetWeekForTests());

  it("belongs to the Shabbos that was coming when it loaded", () => {
    const week = { parshaKey: "Vayechi", readingDate: null, renderedAt: loaded };
    expect(shabbosOf(week)).toBe("2027-01-02");
    rememberWeek(week, loaded);
    expect(recallWeek(null, loaded + 60_000)).toBe(week);
    expect(recallWeek(null, Date.parse("2027-01-04T17:00:00Z"))).toBeNull();
  });
});

describe("an override the server could not check", () => {
  it("is not read as switched off", () => {
    expect(() => readOverride({ override: null, isActive: false, unknown: true })).toThrow(/unknown/);
  });
});

describe("server function requests", () => {
  it("skip the browser cache so a second request can pass a stalled one", async () => {
    const spy = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", spy);
    await serverFnFetch("/_serverFn/x", { method: "GET", headers: { a: "b" } });
    expect(spy).toHaveBeenCalledWith("/_serverFn/x", { method: "GET", headers: { a: "b" }, cache: "no-store" });
    vi.unstubAllGlobals();
  });
});
