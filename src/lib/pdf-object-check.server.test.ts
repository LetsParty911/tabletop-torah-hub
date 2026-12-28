import { afterEach, describe, expect, it, vi } from "vitest";
import { probeStoredFile, resetStoredFileCheckForTests } from "./pdf-object-check.server";

const url = "https://storage.example/pdfs/a.pdf";
const answer = (status: number) => vi.fn().mockResolvedValue(new Response(null, { status }));

afterEach(() => {
  resetStoredFileCheckForTests();
  vi.unstubAllGlobals();
});

describe("stored PDF check", () => {
  it("reports a live 200 as present", async () => {
    const fetcher = answer(200);
    vi.stubGlobal("fetch", fetcher);
    expect(await probeStoredFile(url)).toEqual({ state: "present_live", reason: "ok" });
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: "HEAD" });
  });

  it.each([400, 404, 410])("treats %i as a missing file and asks again next time", async (status) => {
    const fetcher = answer(status);
    vi.stubGlobal("fetch", fetcher);
    expect(await probeStoredFile(url)).toEqual({ state: "missing", reason: "not_found" });
    expect(await probeStoredFile(url)).toEqual({ state: "missing", reason: "not_found" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, "auth_refused"], [403, "auth_refused"], [405, "method_not_allowed"], [429, "rate_limited"],
    [500, "server_error"], [503, "server_error"], [418, "other_status"],
  ])("reports %i as unknown (%s), never missing, and does not remember it", async (status, reason) => {
    const fetcher = answer(status as number);
    vi.stubGlobal("fetch", fetcher);
    expect(await probeStoredFile(url)).toEqual({ state: "unknown", reason });
    expect(await probeStoredFile(url)).toEqual({ state: "unknown", reason });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("reports a failed request as unknown without keeping its message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connect ECONNREFUSED " + url)));
    expect(await probeStoredFile(url)).toEqual({ state: "unknown", reason: "network_error" });
  });

  it("gives up after 1500 ms and reports a timeout", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_ok, fail) => {
      init.signal!.addEventListener("abort", () => fail(init.signal!.reason));
    })));
    const started = Date.now();
    expect(await probeStoredFile(url)).toEqual({ state: "unknown", reason: "timeout" });
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(1_400);
    expect(waited).toBeLessThan(3_000);
  });

  it("answers from memory for five minutes, without a new request", async () => {
    const fetcher = answer(200);
    vi.stubGlobal("fetch", fetcher);
    expect((await probeStoredFile(url, 1_000)).state).toBe("present_live");
    expect(await probeStoredFile(url, 1_000 + 299_999)).toEqual({ state: "present_cached", reason: "cache_hit" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await probeStoredFile(url, 1_000 + 300_000)).state).toBe("present_live");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
