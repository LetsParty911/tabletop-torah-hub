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
import { clearCatalogContextCache } from "@/lib/event-publication-context.server";

const S87 = "11111111-1111-4111-8111-111111111111";
const S88 = "22222222-2222-4222-8222-222222222222";
const base = { visitor_id: "v-1", session_id: "s-1", path: "/archive", occurred_at: "2026-12-31T15:00:00Z", source_group: "Direct" };

async function post(events: Array<Record<string, unknown>>) {
  mocks.persisted.clear();
  clearCatalogContextCache();
  mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
    for (const row of rows) mocks.persisted.set(String(row["event_id"]), row);
    return { error: null };
  });
  const response = await mocks.handler!({ request: new Request("https://example.test/api/events", { method: "POST", body: JSON.stringify({ events }) }) });
  expect(response.status).toBe(204);
  return mocks.persisted;
}

describe("P33 ingest: edition year on publication events", () => {
  it("stores each Shemos click under its own year when the browser omitted it", async () => {
    mocks.catalogFails = false;
    mocks.catalog = [{ id: S87, parsha_key: "Shemos", jewish_year: 5787 }, { id: S88, parsha_key: "Shemos", jewish_year: 5788 }];
    const stored = await post([
      { ...base, event_id: "c87", event_name: "publication_click", publication_id: S87, parsha: "Shemos" },
      { ...base, event_id: "c88", event_name: "share_click", publication_id: S88, parsha: "Shemos", metadata: { share_method: "whatsapp" } },
      { ...base, event_id: "keep", event_name: "download", publication_id: S87, parsha: "Shemos", jewish_year: 5787 },
      { ...base, event_id: "page", event_name: "page_view" },
    ]);
    expect(stored.get("c87")?.["jewish_year"]).toBe(5787);
    expect(stored.get("c88")?.["jewish_year"]).toBe(5788);
    expect(stored.get("c88")?.["metadata"]).toEqual({ share_method: "whatsapp", context_source: "catalog", context_filled: "jewish_year" });
    expect(stored.get("keep")?.["metadata"]).toEqual({});
    expect(stored.get("page")?.["jewish_year"]).toBeNull();
  });

  it("still stores every event, unchanged, when the catalogue cannot be read", async () => {
    mocks.catalogFails = true;
    const stored = await post([{ ...base, event_id: "x", event_name: "publication_click", publication_id: S87, parsha: "Shemos" }]);
    expect(stored.get("x")?.["jewish_year"]).toBeNull();
    expect(stored.get("x")?.["metadata"]).toEqual({});
  });
});
