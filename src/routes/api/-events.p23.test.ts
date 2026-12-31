import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  persisted: new Map<string, Record<string, unknown>>(),
  upsert: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => {
    mocks.handler = options.server.handlers.POST;
    return options;
  },
}));
vi.mock("@/lib/rate-limit.server", () => ({ checkRateLimit: async () => true }));
vi.mock("@/lib/request-telemetry.server", () => ({
  isAdminPath: () => false,
  isAutomatedAgent: () => false,
  getRequestTelemetry: () => ({ userAgent: "Mozilla/5.0 Chrome", ipAddress: null }),
}));
vi.mock("@/lib/internal-marker.server", () => ({ isInternalRequest: async () => false }));
vi.mock("@/lib/ip-geo.server", () => ({
  resolveApproximateGeo: async () => ({
    country: "US",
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

const base = {
  visitor_id: "v-1",
  session_id: "s-1",
  path: "/",
  occurred_at: "2026-12-31T15:00:00Z",
  source_group: "Direct",
};
async function post(events: Array<Record<string, unknown>>) {
  mocks.persisted.clear();
  mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
    for (const row of rows) mocks.persisted.set(String(row["event_id"]), row);
    return { error: null };
  });
  const handler = mocks.handler;
  if (!handler) throw new Error("Missing POST handler");
  const response = await handler({
    request: new Request("https://example.test/api/events", {
      method: "POST",
      body: JSON.stringify({ events }),
    }),
  });
  expect(response.status).toBe(204);
  return mocks.persisted;
}

describe("P23 ingest of install and calendar records", () => {
  it("stores a valid impression with feature and placement only", async () => {
    const stored = await post([
      {
        ...base,
        event_id: "imp-1",
        event_name: "cta_impression",
        metadata: {
          feature: "install_app",
          placement: "header",
          email: "x@y.z",
          note: "free text",
        },
      },
    ]);
    const meta = stored.get("imp-1")?.["metadata"] as Record<string, unknown>;
    expect(meta).toMatchObject({
      feature: "install_app",
      placement: "header",
      tracking_version: 1,
    });
    expect(meta).not.toHaveProperty("email");
    expect(meta).not.toHaveProperty("note");
  });
  it("drops an impression with an unknown feature or placement", async () => {
    const stored = await post([
      {
        ...base,
        event_id: "imp-2",
        event_name: "cta_impression",
        metadata: { feature: "install_app", placement: "pdf_return" },
      },
      { ...base, event_id: "imp-3", event_name: "cta_impression", metadata: {} },
    ]);
    expect(stored.size).toBe(0);
  });
  it("keeps the existing install and calendar contracts and share tracking", async () => {
    const stored = await post([
      {
        ...base,
        event_id: "ins-1",
        event_name: "app_install",
        metadata: { action: "opened_from_app", variant: "white_navy_a" },
      },
      {
        ...base,
        event_id: "cal-1",
        event_name: "calendar_reminder",
        metadata: { action: "provider_click", placement: "pdf_return", provider: "ics" },
      },
      {
        ...base,
        event_id: "share-1",
        event_name: "share_click",
        metadata: { channel: "whatsapp" },
      },
    ]);
    expect(stored.get("ins-1")?.["metadata"]).toMatchObject({ action: "opened_from_app" });
    expect(stored.get("cal-1")?.["metadata"]).toMatchObject({
      action: "request",
      placement: "pdf_return",
      provider: "ics",
    });
    expect(stored.get("share-1")?.["event_name"]).toBe("share_click");
  });
});
