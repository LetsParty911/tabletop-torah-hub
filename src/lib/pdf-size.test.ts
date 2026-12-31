import { describe, expect, it, beforeEach } from "vitest";
import { clearPdfSizeCache, formatPdfSize, publicPdfSize, withPdfSize } from "./pdf-size";

describe("pdf size on cards", () => {
  beforeEach(() => clearPdfSizeCache());
  it("formats KB and MB", () => {
    expect(formatPdfSize(389_120)).toBe("380 KB");
    expect(formatPdfSize(500)).toBe("1 KB");
    expect(formatPdfSize(2_621_440)).toBe("2.5 MB");
    expect(formatPdfSize(15 * 1024 * 1024)).toBe("15 MB");
    expect(formatPdfSize(null)).toBeNull();
    expect(formatPdfSize(0)).toBeNull();
  });
  it("joins with the page count and never invents a size", () => {
    expect(withPdfSize("2 pages", 389_120)).toBe("2 pages · 380 KB");
    expect(withPdfSize("2 pages", null)).toBe("2 pages");
    expect(withPdfSize(null, null)).toBeNull();
  });
  it("reads Content-Length once and caches it", async () => {
    let calls = 0;
    const f = (async () => { calls++; return new Response(null, { status: 200, headers: { "content-length": "4096" } }); }) as unknown as typeof fetch;
    expect(await publicPdfSize("https://x/a.pdf", 400, f)).toBe(4096);
    expect(await publicPdfSize("https://x/a.pdf", 400, f)).toBe(4096);
    expect(calls).toBe(1);
  });
  it("gives up quietly on a slow or failed answer", async () => {
    const slow = (() => new Promise(() => {})) as unknown as typeof fetch;
    expect(await publicPdfSize("https://x/slow.pdf", 20, slow)).toBeNull();
    const bad = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect(await publicPdfSize("https://x/bad.pdf", 400, bad)).toBeNull();
    const missing = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
    expect(await publicPdfSize("https://x/missing.pdf", 400, missing)).toBeNull();
  });
});
