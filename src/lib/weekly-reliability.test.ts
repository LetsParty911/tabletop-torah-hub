import { describe, expect, it, vi } from "vitest";
import { CatalogueFailure, canRetry, canFallback, failureKind, retryRead, optionalRead, retryDelay, retryPublicQuery } from "./weekly-reliability";

describe("bounded catalogue recovery", () => {
  it.each([401, 403, 402, 400, 404])("never retries HTTP %s", async status => {
    const attempt = vi.fn(async () => { throw new CatalogueFailure(failureKind({}, status)); });
    await expect(retryRead(attempt, vi.fn())).rejects.toThrow("Published catalogue temporarily unavailable");
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(canRetry(failureKind({}, status))).toBe(false);
    expect(canFallback(failureKind({}, status))).toBe(false);
  });
  it.each([0, 408, 429, 500, 502, 503, 504])("retries HTTP %s", status => {
    expect(canRetry(failureKind({}, status))).toBe(true);
  });
  it("does not treat missing columns as a network outage", () => {
    expect(failureKind({code: "42703"}, 400)).toBe("schema");
    expect(canFallback("schema")).toBe(false);
  });
  it("retries with jitter and records recovery", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce("ok");
    const report = vi.fn();
    expect(await retryRead(fn, report)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenNthCalledWith(1, "retry", "transient", 1);
    expect(report).toHaveBeenNthCalledWith(2, "recovered", "transient", 2);
    expect(retryDelay(2, () => 1)).toBe(400);
    expect(retryDelay(2, () => 0)).toBe(200);
  });
  it("aborts a hanging operation and caps attempts", async () => {
    const signals: AbortSignal[] = [];
    const report = vi.fn();
    const fn = vi.fn((signal: AbortSignal) => { signals.push(signal); return new Promise<never>(() => {}); });
    await expect(retryRead(fn, report, { timeoutMs: 20, attempts: 2, budgetMs: 1000 })).rejects.toMatchObject({kind: "timeout"});
    expect(fn).toHaveBeenCalledTimes(2);
    expect(signals.every(s => s.aborted)).toBe(true);
    expect(report).toHaveBeenLastCalledWith("failure", "timeout", 2);
  });
  it("does not let optional services block collection availability", async () => {
    expect(await optionalRead(new Promise(() => {}), "safe", 10)).toBe("safe");
    expect(await optionalRead(Promise.reject(Error("unavailable")), "safe", 10)).toBe("safe");
  });
});

describe("public archive and reader PostgREST queries", () => {
  const query = (results: unknown[]) => {
    const signals: AbortSignal[] = [];
    const sdkRetry = vi.fn();
    const build = vi.fn(() => ({
      retry(enabled: boolean) { sdkRetry(enabled); return this; },
      abortSignal(signal: AbortSignal) { signals.push(signal); return this; },
      then(resolve: (value: unknown) => void) { resolve(results.shift()); },
    }));
    return { build, signals, sdkRetry };
  };
  it("retries a transient response with a fresh cancellable query", async () => {
    const q = query([{ error: { message: "bad gateway" }, status: 502 }, { data: [{ id: "published" }], error: null, status: 200 }]);
    expect(await retryPublicQuery(q.build, vi.fn())).toEqual([{ id: "published" }]);
    expect(q.build).toHaveBeenCalledTimes(2);
    expect(q.signals).toHaveLength(2);
    expect(q.sdkRetry).toHaveBeenCalledWith(false);
  });
  it.each([401, 403, 402, 400])("does not retry or report empty results on status %s", async status => {
    const q = query([{ error: { message: "denied" }, status }]);
    await expect(retryPublicQuery(q.build, vi.fn())).rejects.toBeInstanceOf(CatalogueFailure);
    expect(q.build).toHaveBeenCalledTimes(1);
  });
  it("preserves legitimate empty results and null single-row reads", async () => {
    expect(await retryPublicQuery(query([{data: [], error: null}]).build, vi.fn())).toEqual([]);
    expect(await retryPublicQuery(query([{data: null, error: null}]).build, vi.fn())).toBeNull();
  });
});
