import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  rows: [] as Record<string, unknown>[],
  internal: false,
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
  getRequestTelemetry: () => ({ userAgent: "Mozilla/5.0 (iPhone) Mobile", ipAddress: null }),
}));
vi.mock("@/lib/internal-marker.server", () => ({ isInternalRequest: async () => mocks.internal }));
vi.mock("@/lib/ip-geo.server", () => ({
  resolveApproximateGeo: async () => ({
    country: "US",
    region: "NJ",
    city: "Passaic",
    postalCode: null,
    geoSource: "edge",
    provider: null,
    reliability: null,
    networkType: null,
  }),
}));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      upsert: async (rows: Record<string, unknown>[]) => {
        mocks.rows.push(...rows);
        return { error: null };
      },
    }),
  }),
}));
import "./events";

const names = [
  "song_impression",
  "song_page_view",
  "song_select",
  "song_lyrics_open",
  "song_play_click",
  "song_play_start",
  "song_pause",
  "song_resume",
  "song_listen",
  "song_milestone",
  "song_download_click",
  "song_download_error",
  "song_error",
];
const events = names.map((name) => ({
  event_id: name,
  event_name: name,
  visitor_id: "v",
  session_id: "s",
  path: "/parsha-in-song",
  parsha: "Parshas Vayechi",
  jewish_year: 5787,
  metadata: { song_id: "x" },
}));
const post = (url: string) =>
  mocks.handler!({
    request: new Request(url, { method: "POST", body: JSON.stringify({ events }) }),
  });

describe("song events at ingestion", () => {
  beforeEach(() => {
    mocks.rows.length = 0;
    mocks.internal = false;
  });

  it("stores every song event with its place and device", async () => {
    await post("https://torahforthetable.com/api/events");
    expect(mocks.rows.map((row) => row["event_name"])).toEqual(names);
    expect(mocks.rows[0]).toMatchObject({
      device_type: "mobile",
      city: "Passaic",
      parsha: "Parshas Vayechi",
      jewish_year: 5787,
      metadata: { song_id: "x" },
    });
  });

  it("stores nothing from the owner's device or a preview copy", async () => {
    mocks.internal = true;
    await post("https://torahforthetable.com/api/events");
    mocks.internal = false;
    await post("https://some-branch.vercel.app/api/events");
    expect(mocks.rows).toEqual([]);
  });
});
