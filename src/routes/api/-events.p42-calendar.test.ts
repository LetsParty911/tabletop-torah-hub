import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  persisted: new Map<string, Record<string, unknown>>(),
  upsert: vi.fn(),
  catalog: [] as Array<{ id: string; parsha_key: string | null; jewish_year: number | null }>,
  catalogFails: false,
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
  resolveApproximateGeo: async () => ({ country: "US", region: null, city: null, postalCode: null, geoSource: "country_only", provider: null, reliability: null, networkType: null }),
}));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => table === "pdfs"
      ? { select: () => ({ in: async (_c: string, ids: string[]) => mocks.catalogFails
          ? { data: null, error: { message: "unavailable" } }
          : { data: mocks.catalog.filter((r) => ids.includes(r.id)), error: null } }) }
      : { upsert: mocks.upsert },
  }),
}));
import "./events";
import { P42_CALENDAR_WIRE } from "@/lib/p42-calendar-wire.fixture";

describe("P42 P3 replay (server half): calendar taps are stored", () => {
  it("stores every tap the button sends, with canonical metadata", async () => {
    mocks.persisted.clear();
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
      for (const row of rows) mocks.persisted.set(String(row["event_id"]), row);
      return { error: null };
    });
    const events = P42_CALENDAR_WIRE.map((w, i) => ({
      event_id: `cal-${i}`, event_name: "calendar_reminder", visitor_id: "v-1", session_id: "s-1",
      path: "/", occurred_at: "2027-01-01T18:00:00Z", metadata: w.metadata,
    }));
    const response = await mocks.handler!({ request: new Request("https://example.test/api/events", { method: "POST", body: JSON.stringify({ events }) }) });
    expect(response.status).toBe(204);
    expect(P42_CALENDAR_WIRE.map((_, i) => mocks.persisted.get(`cal-${i}`)?.["metadata"])).toEqual(P42_CALENDAR_WIRE.map((w) => w.stored));
  });
});
