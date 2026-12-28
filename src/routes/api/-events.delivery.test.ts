import { beforeEach, describe, expect, it, vi } from "vitest";
import { storeEventRows } from "@/lib/analytics-store.server";

const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  upsert: vi.fn(),
  allow: true,
  internal: false,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => {
    mocks.handler = options.server.handlers.POST;
    return options;
  },
}));
vi.mock("@/lib/rate-limit.server", () => ({ checkRateLimit: async () => mocks.allow }));
vi.mock("@/lib/request-telemetry.server", () => ({
  isAdminPath: () => false,
  isAutomatedAgent: (ua: string) => /bot/i.test(ua),
  getRequestTelemetry: () => ({ userAgent: "Mozilla/5.0 Chrome", ipAddress: null }),
}));
vi.mock("@/lib/internal-marker.server", () => ({ isInternalRequest: async () => mocks.internal }));
vi.mock("@/lib/ip-geo.server", () => ({
  resolveApproximateGeo: async () => ({
    country: "BE",
    region: null,
    city: null,
    postalCode: null,
    geoSource: "country_only",
    provider: null,
    reliability: null,
    networkType: null,
  }),
}));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({ from: () => ({ upsert: mocks.upsert }) }),
}));
import "./events";

const post = (userAgent = "Mozilla/5.0 Chrome") =>
  mocks.handler!({
    request: new Request("https://torahforthetable.com/api/events", {
      method: "POST",
      headers: { "user-agent": userAgent, origin: "https://torahforthetable.com" },
      body: JSON.stringify({
        events: [
          {
            event_id: "e1",
            event_name: "session_start",
            visitor_id: "v",
            session_id: "s",
            path: "/",
            utm_source: "antwerp_bulletin",
            utm_medium: "email",
            utm_campaign: "antwerp_launch_5787",
            source_group: "Email",
          },
        ],
      }),
    }),
  });

beforeEach(() => {
  mocks.upsert.mockReset().mockResolvedValue({ error: null });
  mocks.allow = true;
  mocks.internal = false;
});

describe("what /api/events tells the browser", () => {
  it("204 once stored, with the campaign intact", async () => {
    expect((await post()).status).toBe(204);
    expect(mocks.upsert.mock.calls[0]![0][0]).toMatchObject({
      utm_source: "antwerp_bulletin",
      utm_medium: "email",
      utm_campaign: "antwerp_launch_5787",
      source_group: "Email",
    });
  });
  it("503 with Retry-After when the database keeps refusing", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "connection timed out" } });
    const response = await post();
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(mocks.upsert).toHaveBeenCalledTimes(3);
  });
  it("204 when a second attempt succeeds, reusing the same event id", async () => {
    mocks.upsert.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await post()).status).toBe(204);
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.upsert.mock.calls[1]![0][0].event_id).toBe("e1");
    expect(mocks.upsert.mock.calls[1]![1]).toEqual({
      onConflict: "event_id",
      ignoreDuplicates: true,
    });
  });
  it("429 with Retry-After when rate limited", async () => {
    mocks.allow = false;
    const response = await post();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("still answers 204, and stores nothing, for an owner device or a bot", async () => {
    mocks.internal = true;
    expect((await post()).status).toBe(204);
    mocks.internal = false;
    expect((await post("Googlebot/2.1")).status).toBe(204);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});

describe("storing with a missing column", () => {
  it("drops only the column the database names, without using up a retry", async () => {
    const write = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "Could not find the 'utm_content' column" } })
      .mockResolvedValue({ error: null });
    expect(
      await storeEventRows(write, [{ event_id: "a", utm_content: null, is_internal: false }], []),
    ).toEqual({ stored: true });
    expect(write.mock.calls[1]![0]).toEqual([{ event_id: "a", is_internal: false }]);
  });
  it("does not loop when the same complaint returns", async () => {
    const write = vi.fn().mockResolvedValue({ error: { message: "is_internal violates a rule" } });
    const result = await storeEventRows(write, [{ event_id: "a", is_internal: false }], [1]);
    expect(result).toEqual({ stored: false, reason: "is_internal violates a rule" });
    expect(write).toHaveBeenCalledTimes(3);
  });
});
