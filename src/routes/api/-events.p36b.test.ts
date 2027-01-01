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
  getSupabaseAdmin: () => ({
    from: (table: string) =>
      table === "pdfs"
        ? {
            select: () => ({
              in: async (_c: string, ids: string[]) =>
                mocks.catalogFails
                  ? { data: null, error: { message: "unavailable" } }
                  : { data: mocks.catalog.filter((r) => ids.includes(r.id)), error: null },
            }),
          }
        : { upsert: mocks.upsert },
  }),
}));
import "./events";
import { clearCatalogContextCache } from "@/lib/event-publication-context.server";

const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";
const base = {
  visitor_id: "v-1",
  session_id: "s-1",
  occurred_at: "2027-01-01T18:00:00Z",
  source_group: "Direct",
};

async function post(events: Array<Record<string, unknown>>) {
  mocks.persisted.clear();
  clearCatalogContextCache();
  mocks.catalog = [];
  mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
    for (const row of rows) mocks.persisted.set(String(row["event_id"]), row);
    return { error: null };
  });
  const response = await mocks.handler!({
    request: new Request("https://example.test/api/events", {
      method: "POST",
      body: JSON.stringify({ events }),
    }),
  });
  expect(response.status).toBe(204);
  return mocks.persisted;
}

describe("P36b ingest: broken /view/ addresses are never stored", () => {
  it("drops the sitemap-crawler glue and keeps real pages", async () => {
    const stored = await post([
      {
        ...base,
        event_id: "glued",
        event_name: "page_view",
        path: `/view/${ID}2026-09-03weekly0.6`,
      },
      {
        ...base,
        event_id: "glued-start",
        event_name: "session_start",
        path: `/view/${ID}2026-09-03weekly0.6?x=1`,
      },
      { ...base, event_id: "short", event_name: "page_view", path: "/view/not-an-id" },
      { ...base, event_id: "real", event_name: "page_view", path: `/view/${ID}` },
      { ...base, event_id: "real-pdf", event_name: "page_view", path: `/view/${ID}/pdf` },
      { ...base, event_id: "home", event_name: "page_view", path: "/" },
    ]);
    expect([...stored.keys()].sort()).toEqual(["home", "real", "real-pdf"]);
  });

  it("step 2b: drops sitemap glue on any path, keeps real parsha pages", async () => {
    const stored = await post([
      {
        ...base,
        event_id: "parsha-glued",
        event_name: "page_view",
        path: "/parsha/matos-masei/57862026-07-09weekly0.8",
      },
      {
        ...base,
        event_id: "archive-glued",
        event_name: "session_start",
        path: "/archive2026-12-01daily1.0",
      },
      { ...base, event_id: "parsha", event_name: "page_view", path: "/parsha/matos-masei/5786" },
    ]);
    expect([...stored.keys()]).toEqual(["parsha"]);
  });

  it("P36c: drops the no-date sitemap glue too, keeps the real pages", async () => {
    const stored = await post([
      { ...base, event_id: "home-glued", event_name: "page_view", path: "/weekly1.0" },
      { ...base, event_id: "about-glued", event_name: "session_start", path: "/aboutweekly0.5" },
      { ...base, event_id: "about", event_name: "page_view", path: "/about" },
      { ...base, event_id: "home", event_name: "page_view", path: "/" },
    ]);
    expect([...stored.keys()].sort()).toEqual(["about", "home"]);
  });
});
