import { beforeEach, describe, expect, it, vi } from "vitest";
import { isPdfTimingRequest, withPdfTimings } from "./pdf-middleware-timing";

const mocks = vi.hoisted(() => ({
  country: vi.fn(),
  vpn: vi.fn(),
  geo: vi.fn(),
  maintenance: vi.fn(),
  legacy: vi.fn(),
  sender: vi.fn(),
  route: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ server: (fn: unknown) => fn }),
  createStart: (fn: () => unknown) => fn(),
}));
vi.mock("@/integrations/supabase/auth-attacher", () => ({ attachSupabaseAuth: vi.fn() }));
vi.mock("@/lib/country-block.server", () => ({ checkCountryBlock: mocks.country }));
vi.mock("@/lib/vpn-block.server", () => ({ checkVpnBlock: mocks.vpn }));
vi.mock("@/lib/geo-block.server", () => ({ checkGeoBlock: mocks.geo }));
vi.mock("@/lib/maintenance-traffic.server", () => ({ recordMaintenanceVisitFromMiddleware: mocks.maintenance }));
vi.mock("@/lib/legacy-public-redirects", () => ({ getLegacyPublicRedirect: mocks.legacy }));
vi.mock("@/lib/sender-net-redirects", () => ({ getSenderNetRedirectTarget: mocks.sender }));

import { startInstance } from "@/start";

type Result = { response: Response };
type Middleware = (ctx: { request: Request; next: () => Promise<Result> }) => Promise<Result>;
const middleware = (startInstance as unknown as { requestMiddleware: Middleware[] }).requestMiddleware;
const url = "https://torahforthetable.com/view/11111111-2222-3333-4444-555555555555/download";
function redirect() {
  return new Response(null, { status: 302, headers: {
    Location: "https://storage.example/pdfs/issue.pdf?download=Issue.pdf",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
    "Server-Timing": "pdf_lookup;dur=35.0, maintenance;dur=12.0",
  } });
}
async function run(request = new Request(url)) {
  const dispatch = async (i: number): Promise<Result> =>
    i === middleware.length
      ? { response: await mocks.route(request) }
      : middleware[i]({ request, next: () => dispatch(i + 1) });
  return (await dispatch(0)).response;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.country.mockReturnValue(null);
  mocks.vpn.mockResolvedValue(null);
  mocks.geo.mockResolvedValue(null);
  mocks.maintenance.mockResolvedValue(undefined);
  mocks.legacy.mockReturnValue(null);
  mocks.sender.mockReturnValue(undefined);
  mocks.route.mockImplementation(async () => redirect());
});

describe("PDF timing headers", () => {
  it("rounds durations, ignores invalid durations and preserves existing metadata", () => {
    const original = redirect();
    const res = withPdfTimings(original, [
      { metric: "vpn_gate", duration: 113 },
      { metric: "geo_gate", duration: 0 },
      { metric: "maintenance_traffic", duration: -1 },
      { metric: "app_total", duration: Infinity },
    ]);
    expect(res.headers.get("Server-Timing")).toBe("pdf_lookup;dur=35.0, maintenance;dur=12.0, vpn_gate;dur=125, geo_gate;dur=0");
    expect(res.status).toBe(302);
    for (const key of ["Location", "Cache-Control", "X-Robots-Tag"]) {
      expect(res.headers.get(key)).toBe(original.headers.get(key));
    }
    expect(original.headers.get("Server-Timing")).not.toContain("vpn_gate");
  });

  it("recognizes only GET requests to PDF delivery routes", () => {
    expect(isPdfTimingRequest(new Request(url))).toBe(true);
    expect(isPdfTimingRequest(new Request(url.replace("/download", "/pdf") + "?x=1"))).toBe(true);
    expect(isPdfTimingRequest(new Request(url, { method: "HEAD" }))).toBe(false);
    expect(isPdfTimingRequest(new Request("https://torahforthetable.com/"))).toBe(false);
    expect(isPdfTimingRequest(new Request("https://torahforthetable.com/view/invalid/download"))).toBe(false);
  });

  it("measures all middleware while preserving gate order and existing redirect headers", async () => {
    const res = await run();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(redirect().headers.get("Location"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const timing = res.headers.get("Server-Timing")!;
    for (const metric of ["pdf_lookup", "maintenance", "vpn_gate", "geo_gate", "maintenance_traffic", "app_total"]) {
      expect(timing).toMatch(new RegExp("(?:^|, )" + metric + ";dur=\\d+(?:\\.\\d+)?(?:,|$)"));
    }
    const order = [mocks.country, mocks.vpn, mocks.geo, mocks.route].map(fn => fn.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(mocks.maintenance).not.toHaveBeenCalled();
  });

  it.each(["country", "vpn", "geo"] as const)("never bypasses a %s denial or exposes timing on it", async gate => {
    mocks[gate].mockImplementation(() => new Response("Restricted", { status: 403, headers: { "Cache-Control": "no-store" } }));
    const res = await run();
    expect(res.status).toBe(403);
    expect(await res.text()).toBe("Restricted");
    expect(res.headers.get("Server-Timing")).toBeNull();
    expect(res.headers.get("Location")).toBeNull();
    expect(mocks.route).not.toHaveBeenCalled();
    expect(mocks.maintenance).not.toHaveBeenCalled();
    if (gate === "country") expect(mocks.vpn).not.toHaveBeenCalled();
    if (gate !== "geo") expect(mocks.geo).not.toHaveBeenCalled();
  });

  it("does not decorate maintenance or failed PDF responses", async () => {
    for (const status of [404, 503]) {
      mocks.route.mockResolvedValueOnce(new Response("Unavailable", { status, headers: { "Cache-Control": "no-store" } }));
      const res = await run();
      expect(res.status).toBe(status);
      expect(res.headers.get("Server-Timing")).toBeNull();
      expect(res.headers.get("Location")).toBeNull();
    }
  });

  it("leaves non-PDF redirects unchanged and skips ineligible telemetry", async () => {
    const unrelated = await run(new Request("https://torahforthetable.com/elsewhere"));
    expect(unrelated.headers.get("Server-Timing")).toBe(redirect().headers.get("Server-Timing"));
    expect(mocks.maintenance).not.toHaveBeenCalled();
  });

  it("retains best-effort maintenance telemetry for eligible HTML navigations", async () => {
    const page = new Request("https://torahforthetable.com/elsewhere", { headers: { Accept: "text/html" } });
    mocks.route.mockResolvedValueOnce(new Response("Maintenance", { status: 503, headers: { "X-TFTT-Gate": "maintenance" } }));
    mocks.maintenance.mockRejectedValueOnce(new Error("temporary logging failure"));
    expect((await run(page)).status).toBe(503);
    expect(mocks.maintenance).toHaveBeenCalledTimes(1);
  });
});
