// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { forgetSiteStatusForTests, knownSiteStatus, readSiteStatus, rememberSiteStatus } from "./site-status-client";
import { reloadsDataOnResume } from "./site-freshness";
import { readWeek, withClientRetry } from "./weekly-client-recovery";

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
    expect(readSiteStatus({ enabled: false })).toEqual({ enabled: false });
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
