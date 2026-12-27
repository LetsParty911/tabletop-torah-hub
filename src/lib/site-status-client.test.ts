// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { forgetSiteStatusForTests, knownSiteStatus, readSiteStatus, rememberSiteStatus, settleSiteStatus } from "./site-status-client";
import { __resetMaintenanceCacheForTests, readMaintenanceStatus } from "./maintenance.server";
import { CatalogueFailure, failureKind } from "./weekly-reliability";
import { reloadsDataOnResume } from "./site-freshness";
import { forgetWeekForTests, readOverride, readWeek, recallWeek, rememberWeek, WeeklyLoadError, withClientRetry } from "./weekly-client-recovery";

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
