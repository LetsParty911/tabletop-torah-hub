import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetWeekForTests,
  LAST_LOADED_MAX_AGE_MS,
  recallWeek,
  rememberWeek,
  WeeklyLoadError,
  withClientRetry,
} from "./weekly-client-recovery";

const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
const quick = { delays: [500, 1500], sleep: async () => {} };

describe("withClientRetry", () => {
  it("recovers from a single dropped request", async () => {
    const read = vi.fn().mockImplementationOnce(dropped).mockResolvedValueOnce("list");
    await expect(withClientRetry(read, quick)).resolves.toBe("list");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("stops after three attempts and reports the failure honestly", async () => {
    const read = vi.fn(dropped);
    const error = await withClientRetry(read, quick).catch((e) => e);
    expect(read).toHaveBeenCalledTimes(3);
    expect(error).toBeInstanceOf(WeeklyLoadError);
    expect(error).toMatchObject({ failure: "transient", attempts: 3 });
  });

  it("recognizes Safari's wording for a dropped request", async () => {
    const error = await withClientRetry(
      () => Promise.reject(new TypeError("Load failed")),
      quick,
    ).catch((e) => e);
    expect(error.failure).toBe("transient");
  });

  it("does not retry an authorization failure", async () => {
    const read = vi.fn(() => Promise.reject({ status: 403 }));
    await expect(withClientRetry(read, quick)).rejects.toMatchObject({
      failure: "authorization",
      attempts: 1,
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not start another attempt after the time budget", async () => {
    let clock = 0;
    const read = vi.fn(async () => {
      clock += 9000;
      throw new TypeError("Failed to fetch");
    });
    await expect(withClientRetry(read, { ...quick, now: () => clock })).rejects.toMatchObject({
      attempts: 1,
    });
  });

  it("does not add retries during server rendering", async () => {
    const read = vi.fn(dropped);
    await expect(withClientRetry(read)).rejects.toBeInstanceOf(WeeklyLoadError);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("remembered week", () => {
  const week = { parshaKey: "Vayechi", renderedAt: 1, resources: ["a"] };
  beforeEach(() => {
    vi.stubGlobal("window", {});
    forgetWeekForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns the list for the same reading", () => {
    rememberWeek(week, 1000);
    expect(recallWeek("Vayechi", 2000)).toBe(week);
  });

  it("never stands in for a different reading", () => {
    rememberWeek(week, 1000);
    expect(recallWeek("Shemos", 2000)).toBeNull();
  });

  it("allows the list when the current reading could not be determined", () => {
    rememberWeek(week, 1000);
    expect(recallWeek(null, 2000)).toBe(week);
  });

  it("expires, and re-rendering the same list does not extend its life", () => {
    rememberWeek(week, 1000);
    rememberWeek(week, 1000 + LAST_LOADED_MAX_AGE_MS);
    expect(recallWeek("Vayechi", 1001 + LAST_LOADED_MAX_AGE_MS)).toBeNull();
  });

  it("is never kept on the server, where it would be shared between visitors", () => {
    vi.unstubAllGlobals();
    rememberWeek(week, 1000);
    expect(recallWeek("Vayechi", 2000)).toBeNull();
  });
});
