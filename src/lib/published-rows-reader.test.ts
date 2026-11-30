import { afterEach, describe, expect, it, vi } from "vitest";
import { createPublishedRowsReader } from "./published-rows-reader";

afterEach(() => vi.useRealTimers());
const create = () => createPublishedRowsReader<string>(["full", "legacy"], e => e === "quota");

describe("request-isolated published catalogue", () => {
  it("keeps an overlapping visitor independent when the first request aborts", async () => {
    const reader = create();
    let abort!: (reason: Error) => void;
    const first = reader.read(() => new Promise((_resolve, reject) => { abort = reject; }));
    const rejected = expect(first).rejects.toThrow("aborted");
    const second = reader.read(async () => ({ data: ["current"], error: null }));
    abort(new Error("aborted"));
    await rejected;
    await expect(second).resolves.toEqual(["current"]);
    await expect(reader.read(async () => ({ data: ["new"], error: null }))).resolves.toEqual(["new"]);
  });
  it("distinguishes legitimate empty data from a failed query, and recovers after backoff", async () => {
    vi.useFakeTimers();
    const reader = create();
    const select = vi.fn(async () => ({ data: null, error: "quota" }));
    await expect(reader.read(select)).rejects.toThrow("temporarily unavailable");
    await expect(reader.read(select)).rejects.toThrow("temporarily unavailable");
    expect(select).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_001);
    await expect(reader.read(async () => ({ data: [], error: null }))).resolves.toEqual([]);
    await expect(reader.read(async () => ({ data: ["updated"], error: null }))).resolves.toEqual(["updated"]);
  });
  it("retains legacy column fallback and does not cache successful rows", async () => {
    const reader = create();
    const select = vi.fn(async (columns: string) => columns === "full"
      ? { data: null, error: "missing column" }
      : { data: ["legacy"], error: null });
    await expect(reader.read(select)).resolves.toEqual(["legacy"]);
    expect(select).toHaveBeenCalledTimes(2);
    await expect(reader.read(async () => ({ data: ["fresh"], error: null }))).resolves.toEqual(["fresh"]);
  });
  it("does not back off unrelated requests on a returned abort", async () => {
    const reader = create();
    await expect(reader.read(async () => ({ data: null, error: { message: "AbortError" } }))).rejects.toThrow();
    await expect(reader.read(async () => ({ data: ["available"], error: null }))).resolves.toEqual(["available"]);
  });
  it("backs off exhausted schema fallbacks without returning an empty array", async () => {
    vi.useFakeTimers();
    const reader = create();
    const select = vi.fn(async () => ({ data: null, error: "unavailable" }));
    await expect(reader.read(select)).rejects.toThrow();
    await expect(reader.read(select)).rejects.toThrow();
    expect(select).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_001);
    await expect(reader.read(async () => ({ data: ["recovered"], error: null }))).resolves.toEqual(["recovered"]);
  });
});
