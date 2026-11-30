import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkGeoBlock } from "./geo-block.server";

const mocks = vi.hoisted(() => ({
  internal: vi.fn(),
  lookup: vi.fn(),
  insert: vi.fn(),
  dedicatedInsert: vi.fn(),
  eq: vi.fn(),
  gt: vi.fn(),
  resolveGeo: vi.fn(),
}));

vi.mock("./internal-marker.server", () => ({ isInternalRequest: mocks.internal }));
vi.mock("./ip-geo.server", () => ({ resolveApproximateGeo: mocks.resolveGeo }));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === "temporary_bot_block_events") return { insert: (row: unknown) => ({ abortSignal: () => mocks.dedicatedInsert(row) }) };
      if (table !== "temporary_known_bot_denials") throw new Error("unexpected table");
      return { select: () => ({ eq: (column: string, value: string) => {
        mocks.eq(column, value);
        return { gt: (key: string, timestamp: string) => {
          mocks.gt(key, timestamp);
          return { abortSignal: () => ({ maybeSingle: mocks.lookup }) };
        } };
      } }) };
    },
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== "blocked_visits") throw new Error("unexpected audit table");
      return { insert: (row: unknown) => ({ abortSignal: () => mocks.insert(row) }) };
    },
  },
}));

const signature = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
const ip = "203.0.113.42";
const future = () => new Date(Date.now() + 60_000).toISOString();
function request(ua = signature, path = "/view/test-publication/pdf?secret=test", ipHeader: "cf-connecting-ip" | "x-real-ip" | "x-forwarded-for" = "cf-connecting-ip") {
  return new Request("https://example.test" + path, {
    headers: {
      accept: "text/html",
      "cf-ipcountry": "CA",
      "user-agent": ua,
      [ipHeader]: ip,
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.internal.mockResolvedValue(false);
  mocks.lookup.mockResolvedValue({ data: { expires_at: future() }, error: null });
  mocks.insert.mockResolvedValue({ error: null });
  mocks.dedicatedInsert.mockResolvedValue({ error: null });
  mocks.resolveGeo.mockResolvedValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe("temporary bot rejection audit", () => {
  it("records a matching unexpired denial once and returns an uncached 403", async () => {
    const response = await checkGeoBlock(request());
    expect(response?.status).toBe(403);
    expect(response?.headers.get("X-TFTT-Gate")).toBe("temporary-known-bot");
    expect(response?.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.eq).toHaveBeenCalledWith("ip_address", ip);
    expect(mocks.gt).toHaveBeenCalledWith("expires_at", expect.any(String));
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.dedicatedInsert).toHaveBeenCalledTimes(1);
    expect(mocks.dedicatedInsert).toHaveBeenCalledWith(expect.objectContaining({ ip_address: ip, request_path: "/view/test-publication/pdf", status_code: 403, rule_key: "temporary-known-bot" }));
    expect(mocks.insert).toHaveBeenCalledWith({
      ip_address: ip, country: "CA", path: "/view/test-publication/pdf",
      user_agent: signature, blocked: true, block_reason: "temporary known bot",
      action: "HTTP 403",
    });
    expect(mocks.resolveGeo).not.toHaveBeenCalled();
  });
  it("keeps rejecting even when the audit database reports an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.insert.mockResolvedValue({ error: { message: "test error" } });
    expect((await checkGeoBlock(request()))?.status).toBe(403);
  });
  it("keeps rejecting when the audit write throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.insert.mockRejectedValue(new Error("test error"));
    expect((await checkGeoBlock(request()))?.status).toBe(403);
  });
  it("does not reject or audit an unlisted address", async () => {
    mocks.lookup.mockResolvedValue({ data: null, error: null });
    expect(await checkGeoBlock(request())).toBeNull();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("does not reject or audit an expired denial", async () => {
    mocks.lookup.mockResolvedValue({ data: { expires_at: "2000-01-01T00:00:00Z" }, error: null });
    expect(await checkGeoBlock(request())).toBeNull();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("preserves fail-open behavior on a denial-list lookup failure", async () => {
    mocks.lookup.mockRejectedValue(new Error("test lookup unavailable"));
    expect(await checkGeoBlock(request())).toBeNull();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("supports the configured x-real-ip edge fallback with an exact signature and listed address", async () => {
    expect((await checkGeoBlock(request(signature, "/", "x-real-ip")))?.status).toBe(403);
    expect(mocks.eq).toHaveBeenCalledWith("ip_address", ip);
    expect(mocks.dedicatedInsert).toHaveBeenCalledTimes(1);
  });
  it("does not look up a different browser signature or arbitrary forwarded-for IP", async () => {
    expect(await checkGeoBlock(request("Mozilla/5.0 legitimate-browser"))).toBeNull();
    expect(await checkGeoBlock(request(signature, "/", "x-forwarded-for"))).toBeNull();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("preserves admin and owner-marked device bypasses", async () => {
    expect(await checkGeoBlock(request(signature, "/admin"))).toBeNull();
    mocks.internal.mockResolvedValue(true);
    expect(await checkGeoBlock(request())).toBeNull();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
